import { getActiveWebhooksForEvent, logWebhookDelivery } from "./db/queries";

const WEBHOOK_EVENT_TYPES = [
  "lead.created",
  "lead.updated",
  "lead.assigned",
  "message.received",
  "message.sent",
  "lead.qualified",
  "lead.escalated",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export function isValidEventType(type: string): type is WebhookEventType {
  return WEBHOOK_EVENT_TYPES.includes(type as WebhookEventType);
}

export { WEBHOOK_EVENT_TYPES };

async function computeHmac(secret: string, payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function fireWebhook(
  brokerageId: string,
  eventType: WebhookEventType,
  payload: Record<string, unknown>
) {
  const webhooks = await getActiveWebhooksForEvent(brokerageId, eventType);
  if (webhooks.length === 0) return;

  const body = JSON.stringify({
    event: eventType,
    timestamp: new Date().toISOString(),
    data: payload,
  });

  const results = await Promise.allSettled(
    webhooks.map(async (wh) => {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Webhook-Event": eventType,
      };

      if (wh.secret) {
        const signature = await computeHmac(wh.secret, body);
        headers["X-Webhook-Signature"] = `sha256=${signature}`;
      }

      let statusCode: number | undefined;
      let responseText: string | undefined;

      try {
        const res = await fetch(wh.url, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(10000),
        });
        statusCode = res.status;
        responseText = await res.text().catch(() => undefined);
      } catch (err) {
        statusCode = 0;
        responseText = err instanceof Error ? err.message : "Unknown error";
      }

      await logWebhookDelivery({
        webhookId: wh.id,
        eventType,
        payload: { event: eventType, data: payload },
        statusCode,
        response: responseText?.slice(0, 2000),
      });

      return { webhookId: wh.id, statusCode };
    })
  );

  return results;
}
