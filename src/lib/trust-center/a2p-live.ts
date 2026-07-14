/**
 * Live Twilio A2P verification.
 *
 * Fetches the `usAppToPersonRegistered` field from the Twilio API for a
 * brokerage's messaging service SID. Result is cached in-process for 5 minutes
 * per brokerage. On any Twilio API failure the function degrades gracefully and
 * returns { status: "degraded" } so the caller can fall back to the inferred
 * status from local fields.
 */

interface A2pLiveResult {
  status: "approved" | "pending" | "degraded";
  usAppToPersonRegistered: boolean | null;
  degradedReason?: string;
}

interface CacheEntry {
  result: A2pLiveResult;
  expiresAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, CacheEntry>();

export async function fetchA2pLiveStatus(
  messagingServiceSid: string,
  brokerageId: string,
): Promise<A2pLiveResult> {
  const cacheKey = `${brokerageId}:${messagingServiceSid}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;

  if (!accountSid || !authToken) {
    const result: A2pLiveResult = {
      status: "degraded",
      usAppToPersonRegistered: null,
      degradedReason: "Twilio credentials not configured",
    };
    cache.set(cacheKey, { result, expiresAt: Date.now() + CACHE_TTL_MS });
    return result;
  }

  try {
    const url = `https://messaging.twilio.com/v1/Services/${messagingServiceSid}`;
    const resp = await fetch(url, {
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      const result: A2pLiveResult = {
        status: "degraded",
        usAppToPersonRegistered: null,
        degradedReason: `Twilio API ${resp.status}: ${body.slice(0, 120)}`,
      };
      cache.set(cacheKey, { result, expiresAt: Date.now() + CACHE_TTL_MS });
      return result;
    }

    const data = (await resp.json()) as { us_app_to_person_registered?: boolean | null };
    const registered = data.us_app_to_person_registered ?? null;
    const result: A2pLiveResult = {
      status: registered === true ? "approved" : "pending",
      usAppToPersonRegistered: registered,
    };
    cache.set(cacheKey, { result, expiresAt: Date.now() + CACHE_TTL_MS });
    return result;
  } catch (err) {
    const result: A2pLiveResult = {
      status: "degraded",
      usAppToPersonRegistered: null,
      degradedReason:
        err instanceof Error ? err.message : "Couldn't reach text-messaging provider",
    };
    cache.set(cacheKey, { result, expiresAt: Date.now() + CACHE_TTL_MS });
    return result;
  }
}
