import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { decrypt, encrypt } from "@/lib/encryption";
import { describeFubHttpFailure } from "./fub-errors";
import { normalizeFubTokenResponse, requestFubRefreshToken } from "./fub-oauth";

type FubConnection = typeof crmConnections.$inferSelect;

export interface ResolvedFubCredential {
  /** Provider-compatible value. Bearer credentials retain the scheme prefix. */
  credential: string;
  authorizationHeader: string;
  connection: FubConnection;
  kind: "api_key" | "oauth";
}

export function fubAuthorizationHeader(credential: string, oauth: boolean): string {
  return oauth
    ? `Bearer ${credential}`
    : `Basic ${Buffer.from(`${credential}:`).toString("base64")}`;
}

function isNearExpiry(connection: FubConnection, nowMs = Date.now()): boolean {
  return !!connection.refreshTokenEnc && !!connection.tokenExpiresAt &&
    new Date(connection.tokenExpiresAt).getTime() <= nowMs + 5 * 60_000;
}

async function refreshOAuthConnection(connectionId: string): Promise<FubConnection> {
  return db.transaction(async (tx) => {
    // A rotating refresh token must have one owner across server processes.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${connectionId}))`);
    const [fresh] = await tx
      .select()
      .from(crmConnections)
      .where(sql`${crmConnections.id} = ${connectionId}`)
      .limit(1);
    if (!fresh?.accessTokenEnc || !fresh.refreshTokenEnc) {
      throw new Error("Follow Up Boss OAuth connection is incomplete");
    }
    if (!isNearExpiry(fresh)) return fresh;

    const clientId = process.env.FUB_CLIENT_ID;
    const clientSecret = process.env.FUB_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new Error("Follow Up Boss OAuth refresh is not configured");
    }

    const refreshToken = decrypt(fresh.refreshTokenEnc);
    const response = await requestFubRefreshToken({ clientId, clientSecret, refreshToken });
    if (!response.ok) {
      throw new Error(describeFubHttpFailure("OAuth refresh", response.status, response.headers.get("retry-after")));
    }

    const data = normalizeFubTokenResponse(await response.json());
    if (!data.accessToken) throw new Error("Follow Up Boss OAuth refresh returned no access token");

    const [updated] = await tx
      .update(crmConnections)
      .set({
        accessTokenEnc: encrypt(data.accessToken),
        refreshTokenEnc: encrypt(data.refreshToken ?? refreshToken),
        tokenExpiresAt: typeof data.expiresIn === "number"
          ? new Date(Date.now() + data.expiresIn * 1000)
          : fresh.tokenExpiresAt,
        lastError: null,
        updatedAt: new Date(),
      })
      .where(sql`${crmConnections.id} = ${connectionId}`)
      .returning();
    if (!updated) throw new Error("Follow Up Boss OAuth refresh could not be persisted");
    return updated;
  });
}

/** Resolve API-key or OAuth auth and refresh an expiring OAuth token exactly once. */
export async function resolveFubCredential(connection: FubConnection): Promise<ResolvedFubCredential> {
  if (!connection.accessTokenEnc) throw new Error("Follow Up Boss credential is missing");
  const config = (connection.config ?? {}) as Record<string, unknown>;
  const isOAuth = config.fubAuthKind === "oauth" || !!connection.refreshTokenEnc || !!connection.tokenExpiresAt;
  const current = isOAuth && isNearExpiry(connection)
    ? await refreshOAuthConnection(connection.id)
    : connection;
  if (!current.accessTokenEnc) throw new Error("Follow Up Boss credential is missing");
  const raw = decrypt(current.accessTokenEnc);
  const authorizationHeader = fubAuthorizationHeader(raw, isOAuth);
  return {
    credential: isOAuth ? authorizationHeader : raw,
    authorizationHeader,
    connection: current,
    kind: isOAuth ? "oauth" : "api_key",
  };
}
