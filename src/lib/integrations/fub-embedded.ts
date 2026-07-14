import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { extractFubAccountId as extractFubIdentityAccountId } from "./fub-identity";
import { fubFetch } from "./providers/followupboss";
import { crmAgentMappings, crmConnections, users } from "@/lib/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { env } from "@/lib/env.mjs";
import { normalizeRole } from "@/lib/roles";
import type { Role } from "@/lib/types";

export interface FubEmbeddedContext {
  account?: { id?: string | number; anchorId?: string | number; [key: string]: unknown } | string | number;
  accountId?: string | number;
  accountAnchorId?: string | number;
  user?: { id?: string | number; [key: string]: unknown } | string | number;
  userId?: string | number;
  person?: { id?: string | number; [key: string]: unknown } | string | number;
  personId?: string | number;
  [key: string]: unknown;
}

export type FubVerifyResult =
  | { ok: true; payload: FubEmbeddedContext }
  | { ok: false; reason: "missing" | "malformed" | "bad_signature" | "not_configured" };

export interface FubEmbeddedUser {
  id: string;
  brokerageId: string;
  email: string;
  name: string | null;
  role: Role;
}

function scalarId(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  const normalized = String(value).trim();
  return normalized || null;
}

function base64UrlDecode(input: string): Buffer {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

/**
 * Verify the official Follow Up Boss embedded-app request contract.
 *
 * FUB sends two independent query parameters: a URL-safe base64 JSON
 * `context`, and a lowercase hex HMAC-SHA256 `signature` computed over the
 * exact encoded context string. It is not a JWT. Signature verification is
 * deliberately performed before decoding attacker-controlled context.
 */
export function verifyFubEmbeddedContext(
  context: string | null | undefined,
  signature: string | null | undefined,
  secret = env.server.FUB_EMBEDDED_APP_SECRET,
): FubVerifyResult {
  if (!secret) return { ok: false, reason: "not_configured" };
  if (!context || typeof context !== "string" || !signature || typeof signature !== "string") {
    return { ok: false, reason: "missing" };
  }

  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(context) || !/^[a-fA-F0-9]{64}$/.test(signature)) {
    return { ok: false, reason: "malformed" };
  }

  const expected = createHmac("sha256", secret).update(context).digest();
  const provided = Buffer.from(signature, "hex");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return { ok: false, reason: "bad_signature" };
  }

  let payload: FubEmbeddedContext;
  try {
    const decoded: unknown = JSON.parse(base64UrlDecode(context).toString("utf8"));
    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
      return { ok: false, reason: "malformed" };
    }
    payload = decoded as FubEmbeddedContext;
  } catch {
    return { ok: false, reason: "malformed" };
  }

  return { ok: true, payload };
}

/** Extract the FUB account identifier from a decoded context payload. */
export function extractFubAccountId(payload: FubEmbeddedContext): string | null {
  const account = payload.account && typeof payload.account === "object"
    ? payload.account
    : null;
  return scalarId(account?.id)
    ?? scalarId(account?.anchorId)
    ?? scalarId(payload.accountId)
    ?? scalarId(payload.accountAnchorId)
    ?? scalarId((payload as Record<string, unknown>)["account_id"])
    ?? scalarId(payload.account);
}

/** Extract the FUB user identifier from a decoded context payload. */
export function extractFubUserId(payload: FubEmbeddedContext): string | null {
  const user = payload.user && typeof payload.user === "object"
    ? payload.user
    : null;
  // A FUB `person` is a lead/contact, never the authenticated operator. Do
  // not fall back to person.id when user identity is absent.
  return scalarId(user?.id)
    ?? scalarId(payload.userId)
    ?? scalarId((payload as Record<string, unknown>)["user_id"])
    ?? scalarId(payload.user);
}

/**
 * Resolve an embedded FUB operator to an explicitly mapped LeadHandler user.
 * The mapping and user must both be active and belong to the same brokerage.
 * No email auto-linking and no broker-role defaulting are allowed here.
 */
export async function findAuthorizedFubEmbeddedUser(
  brokerageId: string,
  fubUserId: string,
): Promise<FubEmbeddedUser | null> {
  if (!brokerageId || !fubUserId) return null;
  const [row] = await db
    .select({
      id: users.id,
      brokerageId: users.brokerageId,
      email: users.email,
      name: users.name,
      role: users.role,
    })
    .from(crmAgentMappings)
    .innerJoin(users, eq(crmAgentMappings.userId, users.id))
    .where(and(
      eq(crmAgentMappings.brokerageId, brokerageId),
      eq(crmAgentMappings.provider, "followupboss"),
      eq(crmAgentMappings.externalAgentId, fubUserId),
      eq(crmAgentMappings.isActive, true),
      eq(users.brokerageId, brokerageId),
      eq(users.isActive, true),
      isNull(users.deletedAt),
    ))
    .limit(1);

  if (!row?.brokerageId) return null;
  return {
    id: row.id,
    brokerageId: row.brokerageId,
    email: row.email,
    name: row.name,
    role: normalizeRole(row.role),
  };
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
    // Older rows may not carry enough metadata to distinguish OAuth from an
    // API key. The provider boundary accepts a Bearer-prefixed token or a raw
    // API key, so try both during this one-time identity backfill.
    const credentials = [
      `Bearer ${apiKey}`,
      apiKey,
    ];

    let discovered: string | null = null;
    for (const credential of credentials) {
      try {
        const idRes = await fubFetch(credential, "/identity");
        if (!idRes.ok) continue;
        const accountId = extractFubIdentityAccountId(await idRes.json());
        if (accountId) {
          discovered = accountId;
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
 * Format: v2.<base64url-json>.<sig>
 *
 * The FUB user id is included so any auditing / debugging can trace back to
 * who launched the iframe, and so future per-user authorization can build on
 * this without a cookie shape break.
 */
export function signFubEmbeddedCookie(brokerageId: string, fubUserId: string): string {
  const iat = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ b: brokerageId, u: fubUserId, i: iat }), "utf8")
    .toString("base64url");
  const data = `v2.${payload}`;
  const sig = createHmac("sha256", env.server.SESSION_SECRET).update(data).digest("base64url");
  return `${data}.${sig}`;
}

export function verifyFubEmbeddedCookie(
  raw: string | null | undefined,
): { brokerageId: string; fubUserId: string; iat: number } | null {
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 3 || parts[0] !== "v2") return null;
  const [, encoded, sig] = parts;

  const expected = createHmac("sha256", env.server.SESSION_SECRET)
    .update(`v2.${encoded}`)
    .digest("base64url");
  const expectedBytes = Buffer.from(expected, "utf8");
  const signatureBytes = Buffer.from(sig, "utf8");
  if (expectedBytes.length !== signatureBytes.length) return null;
  if (!timingSafeEqual(expectedBytes, signatureBytes)) return null;

  let parsed: { b?: unknown; u?: unknown; i?: unknown };
  try {
    parsed = JSON.parse(base64UrlDecode(encoded).toString("utf8")) as typeof parsed;
  } catch {
    return null;
  }
  const brokerageId = scalarId(parsed.b);
  const fubUserId = scalarId(parsed.u);
  const iat = typeof parsed.i === "number" ? parsed.i : Number.NaN;
  if (!brokerageId || !fubUserId || !Number.isInteger(iat)) return null;
  const ageSeconds = Math.floor(Date.now() / 1000) - iat;
  if (ageSeconds < -300 || ageSeconds > COOKIE_MAX_AGE_SECONDS) return null;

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
  "/api/pilot-readiness",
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
