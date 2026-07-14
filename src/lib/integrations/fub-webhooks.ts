import crypto from "crypto";
import { db } from "@/lib/db";
import { brokerages, crmConnections } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { decrypt } from "@/lib/encryption";

/**
 * Ensure the brokerage has a stored webhook secret, generating + persisting one
 * if absent. The secret is embedded in registered FUB webhook URLs and verified
 * by the receiving route, so it must exist before registration.
 */
async function ensureBrokerageWebhookSecret(brokerageId: string): Promise<string | null> {
  const [brokerage] = await db
    .select({ webhookSecret: brokerages.webhookSecret })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (!brokerage) return null;

  let secret = brokerage.webhookSecret ?? null;
  if (!secret) {
    secret = crypto.randomUUID();
    await db
      .update(brokerages)
      .set({ webhookSecret: secret, updatedAt: new Date() })
      .where(eq(brokerages.id, brokerageId));
  }
  return secret;
}

export interface FubWebhookRegistrationResult {
  registered: Array<{ event: string; webhookId: string | null; error?: string }>;
  primaryWebhookId: string | null;
}

function authHeaderForApiKey(apiKey: string): string {
  return "Basic " + Buffer.from(`${apiKey}:`).toString("base64");
}

async function postWebhook(opts: {
  authHeader: string;
  event: string;
  url: string;
  systemName: string;
  systemKey?: string;
}): Promise<{ webhookId: string | null; error?: string }> {
  try {
    const headers: Record<string, string> = {
      Authorization: opts.authHeader,
      "Content-Type": "application/json",
      "X-System": opts.systemName,
    };
    if (opts.systemKey) headers["X-System-Key"] = opts.systemKey;

    const res = await fetch("https://api.followupboss.com/v1/webhooks", {
      method: "POST",
      headers,
      body: JSON.stringify({
        event: opts.event,
        url: opts.url,
        system: opts.systemName,
        ...(opts.systemKey ? { systemKey: opts.systemKey } : {}),
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return { webhookId: null, error: `FUB ${opts.event} registration failed (${res.status}): ${errText.slice(0, 200)}` };
    }

    const data = await res.json().catch(() => ({}));
    const id = data?.id ?? data?.webhookId;
    return { webhookId: id != null ? String(id) : null };
  } catch (err) {
    return { webhookId: null, error: err instanceof Error ? err.message : "Webhook registration error" };
  }
}

/**
 * Register both peopleCreated and peopleUpdated FUB webhooks for a brokerage.
 * Looks up the active FUB connection on its own. Returns per-event results.
 * Errors are non-fatal; callers should log + continue.
 */
export async function registerFubWebhooks(
  brokerageId: string,
  appUrl: string
): Promise<FubWebhookRegistrationResult> {
  const [connection] = await db
    .select()
    .from(crmConnections)
    .where(and(eq(crmConnections.brokerageId, brokerageId), eq(crmConnections.provider, "followupboss")))
    .limit(1);

  if (!connection || !connection.accessTokenEnc) {
    return {
      registered: [{ event: "peopleCreated", webhookId: null, error: "No active FUB connection" }],
      primaryWebhookId: null,
    };
  }

  const webhookSecret = await ensureBrokerageWebhookSecret(brokerageId);
  if (!webhookSecret) {
    return {
      registered: [{ event: "peopleCreated", webhookId: null, error: "Brokerage not found for webhook secret" }],
      primaryWebhookId: null,
    };
  }

  const accessToken = decrypt(connection.accessTokenEnc);
  const hasRefreshToken = !!connection.refreshTokenEnc;
  const authHeader = hasRefreshToken
    ? `Bearer ${accessToken}`
    : authHeaderForApiKey(accessToken);

  const base = appUrl.replace(/\/$/, "");
  const webhookUrl = `${base}/api/integrations/followupboss/webhook?brokerageId=${encodeURIComponent(brokerageId)}&secret=${encodeURIComponent(webhookSecret)}`;
  const systemName = process.env.FUB_SYSTEM_NAME || "LeadHandler";
  const systemKey = process.env.FUB_SYSTEM_KEY;

  const events = ["peopleCreated", "peopleUpdated"] as const;
  const registered: FubWebhookRegistrationResult["registered"] = [];
  let primaryWebhookId: string | null = null;

  for (const event of events) {
    const result = await postWebhook({
      authHeader,
      event,
      url: webhookUrl,
      systemName,
      systemKey,
    });
    registered.push({ event, webhookId: result.webhookId, error: result.error });
    if (event === "peopleCreated" && result.webhookId) {
      primaryWebhookId = result.webhookId;
    }
  }

  const existingConfig = (connection.config ?? {}) as Record<string, unknown>;
  const webhookIdsByEvent: Record<string, string | null> = {};
  for (const r of registered) {
    webhookIdsByEvent[r.event] = r.webhookId;
  }

  await db
    .update(crmConnections)
    .set({
      config: {
        ...existingConfig,
        fubWebhookIds: webhookIdsByEvent,
        lastWebhookRegistrationAt: new Date().toISOString(),
      },
      ...(primaryWebhookId ? { webhookId: primaryWebhookId } : {}),
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, connection.id));

  return { registered, primaryWebhookId };
}
