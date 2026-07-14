import crypto from "crypto";
import { db } from "@/lib/db";
import { brokerages, crmConnections } from "@/lib/db/schema";
import { eq, and, isNull, sql } from "drizzle-orm";
import { resolveFubCredential } from "./fub-credentials";
import { describeFubHttpFailure, redactFubError } from "./fub-errors";
import { buildFubWebhookUrl, fubWebhookSecretFingerprint } from "./fub-webhook-contract";

/**
 * Ensure the brokerage has a stored webhook secret, generating + persisting one
 * if absent. The secret is embedded in registered FUB webhook URLs and verified
 * by the receiving route, so it must exist before registration.
 */
export async function ensureBrokerageWebhookSecret(brokerageId: string): Promise<string | null> {
  const candidate = crypto.randomUUID();
  const [claimed] = await db
    .update(brokerages)
    .set({ webhookSecret: candidate, updatedAt: new Date() })
    .where(and(eq(brokerages.id, brokerageId), isNull(brokerages.webhookSecret)))
    .returning({ webhookSecret: brokerages.webhookSecret });
  if (claimed?.webhookSecret) return claimed.webhookSecret;

  // Another registrar may have won the race. Always use the stored winner so
  // every callback URL authenticates against the same secret.
  const [brokerage] = await db
    .select({ webhookSecret: brokerages.webhookSecret })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);
  return brokerage?.webhookSecret ?? null;
}

export interface FubWebhookRegistrationResult {
  registered: Array<{ event: string; webhookId: string | null; error?: string; reused?: boolean }>;
  primaryWebhookId: string | null;
}

export interface FubWebhookVerificationResult {
  verifiedEvents: string[];
  failures: Array<{ event: string; webhookId: string; error: string }>;
  checkedAt: string;
}

export function isExpectedFubWebhookRecord(
  value: unknown,
  expected: { webhookId: string; event: string; url: string },
): boolean {
  if (!value || typeof value !== "object") return false;
  const envelope = value as Record<string, unknown>;
  const row = envelope.webhook && typeof envelope.webhook === "object"
    ? envelope.webhook as Record<string, unknown>
    : envelope;
  const id = row.id ?? row.webhookId;
  return String(id ?? "") === expected.webhookId
    && row.event === expected.event
    && row.url === expected.url;
}

/** Verify stored IDs still exist in FUB and point at the exact current callback. */
export async function verifyRegisteredFubWebhooks(
  connection: typeof crmConnections.$inferSelect,
  expectedUrl: string,
): Promise<FubWebhookVerificationResult> {
  const checkedAt = new Date().toISOString();
  const config = (connection.config ?? {}) as Record<string, unknown>;
  const byEvent = config.fubWebhookIds && typeof config.fubWebhookIds === "object"
    ? config.fubWebhookIds as Record<string, unknown>
    : {};
  const credential = await resolveFubCredential(connection);
  const systemName = process.env.FUB_SYSTEM_NAME || "LeadHandler";
  const systemKey = process.env.FUB_SYSTEM_KEY;
  const verifiedEvents: string[] = [];
  const failures: FubWebhookVerificationResult["failures"] = [];

  for (const event of ["peopleCreated", "peopleUpdated"] as const) {
    const rawId = byEvent[event];
    if (typeof rawId !== "string" || !rawId.trim()) continue;
    const webhookId = rawId.trim();
    try {
      const response = await fetch(`https://api.followupboss.com/v1/webhooks/${encodeURIComponent(webhookId)}`, {
        headers: {
          Authorization: credential.authorizationHeader,
          "X-System": systemName,
          ...(systemKey ? { "X-System-Key": systemKey } : {}),
        },
      });
      if (!response.ok) {
        failures.push({
          event,
          webhookId,
          error: describeFubHttpFailure("Webhook verification", response.status, response.headers.get("retry-after")),
        });
        continue;
      }
      const body = await response.json().catch(() => null);
      if (!isExpectedFubWebhookRecord(body, { webhookId, event, url: expectedUrl })) {
        failures.push({ event, webhookId, error: "Stored webhook does not match the current callback" });
        continue;
      }
      verifiedEvents.push(event);
    } catch (error) {
      failures.push({ event, webhookId, error: redactFubError(error) });
    }
  }

  return { verifiedEvents, failures, checkedAt };
}

async function postWebhook(opts: {
  authHeader: string;
  event: string;
  url: string;
  systemName: string;
  systemKey: string;
}): Promise<{ webhookId: string | null; error?: string }> {
  try {
    const headers: Record<string, string> = {
      Authorization: opts.authHeader,
      "Content-Type": "application/json",
      "X-System": opts.systemName,
      "X-System-Key": opts.systemKey,
    };

    const res = await fetch("https://api.followupboss.com/v1/webhooks", {
      method: "POST",
      headers,
      body: JSON.stringify({
        event: opts.event,
        url: opts.url,
      }),
    });

    if (!res.ok) {
      return {
        webhookId: null,
        error: describeFubHttpFailure(
          `${opts.event} webhook registration`,
          res.status,
          res.headers.get("retry-after"),
        ),
      };
    }

    const data = await res.json().catch(() => ({}));
    const id = data?.id ?? data?.webhookId;
    return { webhookId: id != null ? String(id) : null };
  } catch (err) {
    return { webhookId: null, error: redactFubError(err instanceof Error ? err.message : "Webhook registration error") };
  }
}

/**
 * Register both peopleCreated and peopleUpdated FUB webhooks for a brokerage.
 * Looks up the active FUB connection on its own. Returns per-event results.
 * Errors are non-fatal; callers should log + continue.
 */
async function registerFubWebhooksLocked(
  brokerageId: string,
  appUrl: string
): Promise<FubWebhookRegistrationResult> {
  const [connection] = await db
    .select()
    .from(crmConnections)
    .where(
      and(
        eq(crmConnections.brokerageId, brokerageId),
        eq(crmConnections.provider, "followupboss"),
        eq(crmConnections.status, "connected"),
      ),
    )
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

  const resolvedCredential = await resolveFubCredential(connection);
  const authHeader = resolvedCredential.authorizationHeader;

  const webhookUrl = buildFubWebhookUrl(appUrl, brokerageId, webhookSecret);
  const webhookSecretHash = fubWebhookSecretFingerprint(webhookSecret);
  const systemName = process.env.FUB_SYSTEM_NAME || "LeadHandler";
  const systemKey = process.env.FUB_SYSTEM_KEY;

  const events = ["peopleCreated", "peopleUpdated"] as const;
  const registered: FubWebhookRegistrationResult["registered"] = [];
  const existingConfig = (resolvedCredential.connection.config ?? {}) as Record<string, unknown>;
  const contractReusable = existingConfig.fubWebhookContractVersion === 2
    && existingConfig.fubWebhookSecretHash === webhookSecretHash;
  if (!contractReusable) {
    // IDs created before the secret-bearing contract may point at callbacks
    // that always 401. Remove what we can, then register known-good URLs.
    await removeRegisteredFubWebhooks(resolvedCredential.connection).catch(() => null);
  }
  const storedIds = (
    contractReusable && existingConfig.fubWebhookIds && typeof existingConfig.fubWebhookIds === "object"
      ? existingConfig.fubWebhookIds
      : {}
  ) as Record<string, unknown>;
  const liveStored = contractReusable
    ? await verifyRegisteredFubWebhooks(resolvedCredential.connection, webhookUrl).catch(() => ({
        verifiedEvents: [] as string[],
        failures: [],
        checkedAt: new Date().toISOString(),
      }))
    : { verifiedEvents: [] as string[], failures: [], checkedAt: new Date().toISOString() };
  const webhookIdsByEvent: Record<string, string | null> = {};
  let primaryWebhookId = typeof storedIds.peopleCreated === "string" ? storedIds.peopleCreated : null;

  for (const event of events) {
    const storedId = storedIds[event];
    if (typeof storedId === "string" && storedId.trim() && liveStored.verifiedEvents.includes(event)) {
      webhookIdsByEvent[event] = storedId;
      registered.push({ event, webhookId: storedId, reused: true });
      continue;
    }
    const result = systemKey
      ? await postWebhook({ authHeader, event, url: webhookUrl, systemName, systemKey })
      : { webhookId: null, error: "Follow Up Boss registered-system key is not configured" };
    registered.push({ event, webhookId: result.webhookId, error: result.error });
    webhookIdsByEvent[event] = result.webhookId;
    if (event === "peopleCreated" && result.webhookId) {
      primaryWebhookId = result.webhookId;
    }
  }

  const registrationErrors = registered.filter((row) => row.error).map((row) => `${row.event}: ${row.error}`);
  const webhookReady = events.every((event) => typeof webhookIdsByEvent[event] === "string" && !!webhookIdsByEvent[event]);

  await db
    .update(crmConnections)
    .set({
      config: {
        ...existingConfig,
        fubWebhookIds: webhookIdsByEvent,
        fubWebhookContractVersion: 2,
        fubWebhookSecretHash: webhookSecretHash,
        lastWebhookRegistrationAt: new Date().toISOString(),
        lastWebhookVerificationAt: liveStored.checkedAt,
        lastWebhookVerificationErrors: liveStored.failures.map((failure) => `${failure.event}: ${failure.error}`),
        webhookReady,
        lastWebhookRegistrationError: registrationErrors.length > 0 ? registrationErrors.join("; ") : null,
      },
      webhookId: primaryWebhookId,
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, resolvedCredential.connection.id));

  return { registered, primaryWebhookId };
}

export async function registerFubWebhooks(
  brokerageId: string,
  appUrl: string,
): Promise<FubWebhookRegistrationResult> {
  return db.transaction(async (tx) => {
    // Registration checks local IDs before POSTing. Serialize those checks per
    // brokerage so concurrent connect/re-test requests cannot create duplicate
    // subscriptions and exhaust FUB's two-webhooks-per-event limit.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`fub-webhooks:${brokerageId}`}))`);
    return registerFubWebhooksLocked(brokerageId, appUrl);
  });
}

export async function removeRegisteredFubWebhooks(
  connection: typeof crmConnections.$inferSelect,
): Promise<{ removed: string[]; failed: Array<{ webhookId: string; error: string }> }> {
  const config = (connection.config ?? {}) as Record<string, unknown>;
  const byEvent = config.fubWebhookIds && typeof config.fubWebhookIds === "object"
    ? config.fubWebhookIds as Record<string, unknown>
    : {};
  const ids = new Set<string>();
  if (connection.webhookId) ids.add(connection.webhookId);
  for (const value of Object.values(byEvent)) {
    if (typeof value === "string" && value.trim()) ids.add(value);
  }
  if (ids.size === 0 || !connection.accessTokenEnc) return { removed: [], failed: [] };

  const credential = await resolveFubCredential(connection);
  const systemName = process.env.FUB_SYSTEM_NAME || "LeadHandler";
  const systemKey = process.env.FUB_SYSTEM_KEY;
  const removed: string[] = [];
  const failed: Array<{ webhookId: string; error: string }> = [];
  for (const webhookId of ids) {
    try {
      const response = await fetch(`https://api.followupboss.com/v1/webhooks/${encodeURIComponent(webhookId)}`, {
        method: "DELETE",
        headers: {
          Authorization: credential.authorizationHeader,
          "X-System": systemName,
          ...(systemKey ? { "X-System-Key": systemKey } : {}),
        },
      });
      if (response.ok || response.status === 404) {
        removed.push(webhookId);
      } else {
        failed.push({
          webhookId,
          error: describeFubHttpFailure("Webhook removal", response.status, response.headers.get("retry-after")),
        });
      }
    } catch (err) {
      failed.push({ webhookId, error: redactFubError(err) });
    }
  }
  return { removed, failed };
}
