import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { encrypt, decrypt } from "@/lib/encryption";
import { getPlatformSetting, PLATFORM_SETTING_KEYS } from "@/lib/platform-settings";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_CALENDAR_API = "https://www.googleapis.com/calendar/v3";

function cleanEnv(raw: string | undefined | null): string {
  if (!raw) return "";
  let v = raw.trim();
  // Tolerate values pasted as `KEY=... value` or with stray quotes / leading
  // ellipses from chat.
  if (v.startsWith("...")) v = v.slice(3).trim();
  const eq = v.indexOf("=");
  if (eq > -1 && /^[A-Z0-9_]+$/.test(v.slice(0, eq))) v = v.slice(eq + 1).trim();
  if (v.startsWith("...")) v = v.slice(3).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

/**
 * Resolve Google Calendar OAuth credentials. DB-backed platform settings take
 * precedence over env vars so super-admins can rotate credentials from the
 * Settings UI without redeploying.
 */
export async function getGoogleCredentials(): Promise<{
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}> {
  const [dbId, dbSecret, dbRedirect] = await Promise.all([
    getPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_CLIENT_ID),
    getPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_CLIENT_SECRET),
    getPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_REDIRECT_URI),
  ]);
  const clientId = cleanEnv(dbId) || cleanEnv(process.env.GOOGLE_CLIENT_ID);
  const clientSecret = cleanEnv(dbSecret) || cleanEnv(process.env.GOOGLE_CLIENT_SECRET);
  const redirectUri = cleanEnv(dbRedirect) || cleanEnv(process.env.GOOGLE_CALENDAR_REDIRECT_URI);
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("Google Calendar credentials not configured");
  }
  return { clientId, clientSecret, redirectUri };
}

export async function buildGoogleAuthUrl(userId: string): Promise<string> {
  const { clientId, redirectUri } = await getGoogleCredentials();
  const state = Buffer.from(JSON.stringify({ userId })).toString("base64url");
  const scopes = [
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/userinfo.email",
  ];
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeCodeForTokens(code: string): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  email: string;
}> {
  const { clientId, clientSecret, redirectUri } = await getGoogleCredentials();

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.text();
    throw new Error(`Token exchange failed: ${err}`);
  }

  const data = await tokenRes.json();
  const expiresAt = new Date(Date.now() + (data.expires_in ?? 3600) * 1000);

  const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${data.access_token}` },
  });
  const userInfo = userInfoRes.ok ? await userInfoRes.json() : {};

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? "",
    expiresAt,
    email: userInfo.email ?? "",
  };
}

async function refreshAccessToken(userId: string): Promise<string | null> {
  const { clientId, clientSecret } = await getGoogleCredentials();

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user?.calendarRefreshTokenEnc) return null;

  const refreshToken = decrypt(user.calendarRefreshTokenEnc);

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    console.error(`[google-cal] Token refresh failed for user ${userId}`);
    await db.update(users).set({
      calendarConnected: false,
      updatedAt: new Date(),
    }).where(eq(users.id, userId));
    return null;
  }

  const data = await res.json();
  const expiresAt = new Date(Date.now() + (data.expires_in ?? 3600) * 1000);

  await db.update(users).set({
    calendarTokenEnc: encrypt(data.access_token),
    calendarTokenExpiresAt: expiresAt,
    updatedAt: new Date(),
  }).where(eq(users.id, userId));

  return data.access_token;
}

async function getValidAccessToken(userId: string): Promise<string | null> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user?.calendarConnected || !user.calendarTokenEnc) return null;

  const isExpired = !user.calendarTokenExpiresAt ||
    user.calendarTokenExpiresAt.getTime() < Date.now() + 5 * 60 * 1000;

  if (!isExpired) {
    return decrypt(user.calendarTokenEnc);
  }

  return refreshAccessToken(userId);
}

export async function createCalendarEvent(opts: {
  userId: string;
  title: string;
  description: string;
  startTime: Date;
  endTime: Date;
  attendeeEmail?: string;
  location?: string;
}): Promise<{ success: boolean; eventId?: string; htmlLink?: string }> {
  const token = await getValidAccessToken(opts.userId);
  if (!token) {
    return { success: false };
  }

  const event = {
    summary: opts.title,
    description: opts.description,
    start: {
      dateTime: opts.startTime.toISOString(),
      timeZone: "UTC",
    },
    end: {
      dateTime: opts.endTime.toISOString(),
      timeZone: "UTC",
    },
    reminders: {
      useDefault: false,
      overrides: [
        { method: "popup", minutes: 15 },
        { method: "popup", minutes: 60 },
      ],
    },
    attendees: opts.attendeeEmail ? [{ email: opts.attendeeEmail }] : undefined,
    location: opts.location,
  };

  const res = await fetch(`${GOOGLE_CALENDAR_API}/calendars/primary/events?sendUpdates=none`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(event),
  });

  if (!res.ok) {
    const err = await res.text();
    console.error(`[google-cal] Failed to create event for user ${opts.userId}: ${err}`);
    return { success: false };
  }

  const data = await res.json();
  console.info(`[google-cal] Created event ${data.id} for user ${opts.userId}`);
  return { success: true, eventId: data.id, htmlLink: data.htmlLink };
}

/**
 * Delete a calendar event from a user's primary calendar. Used when a booked
 * lead moves to a different agent — the event must leave the old agent's
 * calendar so exactly one live event exists per booking. A 404/410 from
 * Google means the event is already gone, which is success for our purposes.
 */
export async function deleteCalendarEvent(opts: {
  userId: string;
  eventId: string;
}): Promise<{ success: boolean }> {
  const token = await getValidAccessToken(opts.userId);
  if (!token) {
    return { success: false };
  }

  const res = await fetch(
    `${GOOGLE_CALENDAR_API}/calendars/primary/events/${encodeURIComponent(opts.eventId)}?sendUpdates=none`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (res.ok || res.status === 404 || res.status === 410) {
    console.info(`[google-cal] Deleted event ${opts.eventId} for user ${opts.userId}`);
    return { success: true };
  }

  const err = await res.text().catch(() => "");
  console.error(
    `[google-cal] Failed to delete event ${opts.eventId} for user ${opts.userId}: ${res.status} ${err.slice(0, 200)}`
  );
  return { success: false };
}

/**
 * Identifies the user row to update for calendar connection state.
 *
 * `session.userId` is the Clerk ID, NOT `users.id`. The DB row id lives on
 * `session.dbUserId`. We must never assume `users.id === session.userId`, so
 * callers pass both and we prefer the DB id, falling back to the Clerk id.
 */
export interface CalendarUserRef {
  dbUserId?: string | null;
  clerkId?: string | null;
}

function calendarUserWhere(ref: CalendarUserRef) {
  if (ref.dbUserId) return eq(users.id, ref.dbUserId);
  if (ref.clerkId) return eq(users.clerkId, ref.clerkId);
  throw new Error("calendar connection requires a dbUserId or clerkId");
}

export async function saveCalendarConnection(
  ref: CalendarUserRef,
  tokens: { accessToken: string; refreshToken: string; expiresAt: Date; email: string }
): Promise<void> {
  await db.update(users).set({
    calendarConnected: true,
    calendarProvider: "google",
    calendarTokenEnc: encrypt(tokens.accessToken),
    calendarRefreshTokenEnc: tokens.refreshToken ? encrypt(tokens.refreshToken) : undefined,
    calendarTokenExpiresAt: tokens.expiresAt,
    calendarEmail: tokens.email,
    updatedAt: new Date(),
  }).where(calendarUserWhere(ref));
}

export async function disconnectCalendar(ref: CalendarUserRef): Promise<void> {
  await db.update(users).set({
    calendarConnected: false,
    calendarProvider: null,
    calendarTokenEnc: null,
    calendarRefreshTokenEnc: null,
    calendarTokenExpiresAt: null,
    calendarEmail: null,
    updatedAt: new Date(),
  }).where(calendarUserWhere(ref));
}
