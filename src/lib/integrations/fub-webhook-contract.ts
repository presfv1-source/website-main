import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const FUB_WEBHOOK_CHANNEL = "followupboss";

export function buildFubWebhookUrl(appUrl: string, brokerageId: string, webhookSecret: string): string {
  const base = appUrl.replace(/\/$/, "");
  return `${base}/api/integrations/followupboss/webhook?brokerageId=${encodeURIComponent(brokerageId)}&secret=${encodeURIComponent(webhookSecret)}`;
}

export function fubWebhookSecretFingerprint(webhookSecret: string): string {
  return createHash("sha256").update(webhookSecret).digest("hex");
}

/**
 * FUB does not document a separate delivery-id header. Hash the authenticated
 * raw notification together with its tenant so an exact provider retry lands
 * on the existing durable inbox row, while another tenant remains independent.
 */
export function fubWebhookEventKey(brokerageId: string, rawBody: string): string {
  const digest = createHash("sha256")
    .update(brokerageId)
    .update("\0")
    .update(rawBody)
    .digest("hex");
  return `fub:${digest}`;
}

/** Verify FUB-Signature using the raw, non-prettified request body. */
export function verifyFubWebhookSignature(rawBody: string, provided: string | null, systemKey: string): boolean {
  if (!provided || !systemKey) return false;
  const expected = createHmac("sha256", systemKey)
    .update(Buffer.from(rawBody).toString("base64"))
    .digest("hex");
  const normalized = provided.replace(/^sha256=/i, "").trim().toLowerCase();
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(normalized);
  return expectedBuffer.length === providedBuffer.length && timingSafeEqual(expectedBuffer, providedBuffer);
}

/** Convert only official FUB people resources into provider-relative API paths. */
export function fubPeopleResourcePaths(body: Record<string, unknown>): string[] {
  const resourceIds = Array.isArray(body.resourceIds)
    ? body.resourceIds.map((value) => String(value)).filter(Boolean)
    : [];
  if (resourceIds.length > 0) {
    const paths: string[] = [];
    for (let offset = 0; offset < resourceIds.length; offset += 100) {
      const ids = resourceIds.slice(offset, offset + 100);
      paths.push(`/people?id=${encodeURIComponent(ids.join(","))}&limit=${ids.length}`);
    }
    return paths;
  }

  if (typeof body.uri !== "string") return [];
  try {
    const uri = new URL(body.uri);
    if (uri.protocol !== "https:" || uri.hostname !== "api.followupboss.com" || uri.pathname !== "/v1/people") {
      return [];
    }
    return [`/people${uri.search}`];
  } catch {
    return [];
  }
}

export function fubPeopleResourcePath(body: Record<string, unknown>): string | null {
  return fubPeopleResourcePaths(body)[0] ?? null;
}
