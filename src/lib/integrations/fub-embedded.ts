import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { env } from "@/lib/env.mjs";

export interface FubEmbeddedContext {
  account?: string | number;
  accountId?: string | number;
  accountAnchorId?: string | number;
  user?: string | number;
  userId?: string | number;
  person?: string | number;
  personId?: string | number;
  iat?: number;
  exp?: number;
  [key: string]: unknown;
}

export type FubVerifyResult =
  | { ok: true; payload: FubEmbeddedContext }
  | { ok: false; reason: "missing" | "malformed" | "bad_signature" | "expired" | "not_configured" };

function base64UrlDecode(input: string): Buffer {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

/**
 * Verify a Follow Up Boss embedded-app JWT (HS256) signed with the
 * FUB_EMBEDDED_APP_SECRET. Returns the decoded payload on success or a
 * structured failure reason. Never throws.
 */
export function verifyFubEmbeddedContext(token: string | null | undefined): FubVerifyResult {
  const secret = env.server.FUB_EMBEDDED_APP_SECRET;
  if (!secret) return { ok: false, reason: "not_configured" };
  if (!token || typeof token !== "string") return { ok: false, reason: "missing" };

  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };

  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; typ?: string };
  let payload: FubEmbeddedContext;
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString("utf8"));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }

  if (header.alg !== "HS256") return { ok: false, reason: "malformed" };

  const expected = createHmac("sha256", secret).update(`${headerB64}.${payloadB64}`).digest();
  let provided: Buffer;
  try {
    provided = base64UrlDecode(sigB64);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return { ok: false, reason: "bad_signature" };
  }

  if (typeof payload.exp === "number") {
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.exp < nowSec) return { ok: false, reason: "expired" };
  }

  return { ok: true, payload };
}

/** Extract the FUB account identifier from a decoded context payload. */
export function extractFubAccountId(payload: FubEmbeddedContext): string | null {
  const raw =
    payload.account ??
    payload.accountId ??
    payload.accountAnchorId ??
    (payload as Record<string, unknown>)["account_id"];
  if (raw == null) return null;
  const s = String(raw).trim();
  return s ? s : null;
}

/** Extract the FUB user identifier from a decoded context payload. */
export function extractFubUserId(payload: FubEmbeddedContext): string | null {
  const raw =
    payload.user ??
    payload.userId ??
    (payload as Record<string, unknown>)["user_id"] ??
    payload.person ??
    payload.personId;
  if (raw == null) return null;
  const s = String(raw).trim();
  return s ? s : null;
}

/**
 * Look up the LeadHandler brokerage that owns the FUB connection matching
 * the given FUB account id. We persist the FUB account id in
 * `crmConnections.config.fubAccountId` so this lookup is cheap.
 */
export async function findBrokerageByFubAccountId(
  fubAccountId: string,
): Promise<{ brokerageId: string; connectionId: string } | null> {
  if (!fubAccountId) return null;
  const rows = await db
    .select({
      id: crmConnections.id,
      brokerageId: crmConnections.brokerageId,
      config: crmConnections.config,
      accessTokenEnc: crmConnections.accessTokenEnc,
    })
    .from(crmConnections)
    .where(and(eq(crmConnections.provider, "followupboss"), eq(crmConnections.status, "connected")));

  // Fast path: already-known fubAccountId stored on config.
  for (const row of rows) {
    const cfg = (row.config ?? {}) as Record<string, unknown>;
    const stored = cfg.fubAccountId;
    if (stored != null && String(stored) === fubAccountId) {
      return { brokerageId: row.brokerageId, connectionId: row.id };
    }
  }

  // Lazy backfill for connections that pre-date the embedded-app flow and
  // never had their FUB account id captured. Call /v1/identity with each
  // connection's stored credential; persist on match-or-miss so we never
  // need to do this again for that connection.
  const { decrypt } = await import("@/lib/encryption");
  for (const row of rows) {
    const cfg = (row.config ?? {}) as Record<string, unknown>;
    if (cfg.fubAccountId != null) continue;
    if (!row.accessTokenEnc) continue;
    let apiKey: string;
    try {
      apiKey = decrypt(row.accessTokenEnc);
    } catch {
      continue;
    }
    // OAuth connections store a bearer access token, API-key connections
    // store a raw FUB API key meant for HTTP Basic. Try Bearer first
    // (cheaper for OAuth tokens, which start with non-base64 prefixes),
    // then fall back to Basic. Either succeeds is fine.
    const authSchemes = [
      `Bearer ${apiKey}`,
      "Basic " + Buffer.from(apiKey + ":").toString("base64"),
    ];

    let discovered: string | null = null;
    for (const authHeader of authSchemes) {
      try {
        const idRes = await fetch("https://api.followupboss.com/v1/identity", {
          method: "GET",
          headers: { Authorization: authHeader, "Content-Type": "application/json" },
        });
        if (!idRes.ok) continue;
        const idData = (await idRes.json()) as Record<string, unknown>;
        const account = idData.account as Record<string, unknown> | undefined;
        const raw =
          account?.id ??
          (idData as Record<string, unknown>)["accountId"] ??
          (typeof idData.account === "string" || typeof idData.account === "number"
            ? idData.account
            : undefined) ??
          account?.anchorId;
        if (raw != null) {
          discovered = String(raw);
          break;
        }
      } catch (e) {
        console.warn("[fub-embedded] identity backfill failed (non-blocking):", e);
      }
    }
    if (!discovered) continue;

    await db
      .update(crmConnections)
      .set({ config: { ...cfg, fubAccountId: discovered }, updatedAt: new Date() })
      .where(eq(crmConnections.id, row.id));

    if (discovered === fubAccountId) {
      return { brokerageId: row.brokerageId, connectionId: row.id };
    }
  }

  return null;
}

const COOKIE_NAME = "lh_fub_embedded";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 8; // 8h, matches typical FUB session

export function getFubEmbeddedCookieName(): string {
  return COOKIE_NAME;
}

/**
 * Build a signed embedded-session cookie payload tying the iframe load to a
 * specific LeadHandler brokerage AND the verified FUB user that opened the
 * iframe. Signed with SESSION_SECRET so it can't be forged from the client.
 * Format: v1.<brokerageId>.<fubUserId>.<iat>.<sig>
 *
 * The FUB user id is included so any auditing / debugging can trace back to
 * who launched the iframe, and so future per-user authorization can build on
 * this without a cookie shape break.
 */
export function signFubEmbeddedCookie(brokerageId: string, fubUserId: string): string {
  const iat = Math.floor(Date.now() / 1000);
  const safeUser = fubUserId.replace(/[^A-Za-z0-9_-]/g, "");
  const data = `v1.${brokerageId}.${safeUser}.${iat}`;
  const sig = createHmac("sha256", env.server.SESSION_SECRET).update(data).digest("base64url");
  return `${data}.${sig}`;
}

export function verifyFubEmbeddedCookie(
  raw: string | null | undefined,
): { brokerageId: string; fubUserId: string; iat: number } | null {
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 5 || parts[0] !== "v1") return null;
  const [, brokerageId, fubUserId, iatStr, sig] = parts;
  const iat = Number.parseInt(iatStr, 10);
  if (!Number.isFinite(iat)) return null;
  if (Math.floor(Date.now() / 1000) - iat > COOKIE_MAX_AGE_SECONDS) return null;

  const expected = createHmac("sha256", env.server.SESSION_SECRET)
    .update(`v1.${brokerageId}.${fubUserId}.${iatStr}`)
    .digest("base64url");
  if (expected.length !== sig.length) return null;
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;

  return { brokerageId, fubUserId, iat };
}

export const FUB_EMBEDDED_COOKIE_MAX_AGE = COOKIE_MAX_AGE_SECONDS;

/**
 * Routes that the FUB embedded-session cookie is allowed to authenticate.
 * Deliberately narrow: the dashboard plus the read-only data endpoints the
 * dashboard itself needs to render. Every other /app/* route still requires
 * a real Clerk session.
 */
const EMBEDDED_ALLOWED_PATH_PREFIXES = [
  "/app/dashboard",
  "/app/embedded/fub",
];

const EMBEDDED_ALLOWED_API_PREFIXES = [
  "/api/overview",
  "/api/v2/dashboard",
  "/api/dashboard",
  "/api/v2/leads",
  "/api/leads",
  "/api/v2/at-risk",
  "/api/trust-center",
];

export function isFubEmbeddedAllowedPath(pathname: string): boolean {
  if (EMBEDDED_ALLOWED_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return true;
  }
  if (EMBEDDED_ALLOWED_API_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return true;
  }
  return false;
}
