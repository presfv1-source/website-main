/**
 * `CalendarAvailability` — Task #94.
 *
 * Single entry point for "is this agent's calendar wired in?", "is this slot
 * free?", and "book it." Today the only implementation is Google Calendar,
 * but downstream code should never import `@/lib/calendar/google` directly
 * for these three operations — go through this module instead so the rest of
 * the system can stay honest about whether a slot was *verified* or just
 * *requested*.
 *
 * Contract:
 *   • `isConnected(brokerageId, agentId)` returns `false` when the agent has
 *     no calendar wired up. Callers must NOT promise "confirmed consult"
 *     copy in that case — see the language rules in replit.md.
 *   • `freeBusy({ agentId, range })` returns `{ connected: false }` when the
 *     calendar isn't wired, `{ connected: true, busy: [...] }` otherwise. On
 *     transport errors the helper resolves to `{ connected: true, busy: [],
 *     error: "calendar.error" }` so callers can soft-degrade and emit a
 *     `calendar.error` event without crashing the SMS/voice flow.
 *   • `createEvent` is best-effort and must not throw — it returns
 *     `{ success: false, reason }` for any failure. Persistent state lives on
 *     the `agent_tasks` row, not the calendar event.
 */

import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { createCalendarEvent as createGoogleCalendarEvent } from "./google";

export interface AvailabilityRange {
  start: Date;
  end: Date;
}

export interface BusySlot {
  start: Date;
  end: Date;
}

export interface FreeBusyResult {
  connected: boolean;
  busy: BusySlot[];
  /** Set when we tried but failed (network/auth). Emit `calendar.error`. */
  error?: string;
}

export interface CreateEventInput {
  agentId: string;
  title: string;
  description: string;
  startTime: Date;
  endTime: Date;
  attendeeEmail?: string;
  location?: string;
}

export interface CreateEventResult {
  success: boolean;
  eventId?: string;
  htmlLink?: string;
  reason?: string;
}

export interface CalendarAvailability {
  isConnected(brokerageId: string | null | undefined, agentId: string): Promise<boolean>;
  freeBusy(opts: { agentId: string; range: AvailabilityRange }): Promise<FreeBusyResult>;
  createEvent(input: CreateEventInput): Promise<CreateEventResult>;
  /**
   * Optional (so existing test doubles keep compiling): remove an event from
   * an agent's calendar. Best-effort, must not throw. Used when a booking
   * moves between agents.
   */
  deleteEvent?(opts: { agentId: string; eventId: string }): Promise<{ success: boolean }>;
}

/**
 * Default implementation: Google Calendar via the existing OAuth tokens
 * stored on the `users` table. The Google free/busy endpoint is accessed
 * directly with the agent's stored access token (renewing as needed via the
 * existing `createCalendarEvent` plumbing).
 */
class GoogleCalendarAvailability implements CalendarAvailability {
  async isConnected(_brokerageId: string | null | undefined, agentId: string): Promise<boolean> {
    if (!agentId) return false;
    try {
      const [u] = await db
        .select({
          calendarConnected: users.calendarConnected,
          provider: users.calendarProvider,
        })
        .from(users)
        .where(eq(users.id, agentId))
        .limit(1);
      return !!u?.calendarConnected && u.provider !== null;
    } catch (err) {
      console.warn(`[calendar-availability] isConnected failed for agent=${agentId}:`, err instanceof Error ? err.message : err);
      return false;
    }
  }

  async freeBusy({ agentId, range }: { agentId: string; range: AvailabilityRange }): Promise<FreeBusyResult> {
    const connected = await this.isConnected(null, agentId);
    if (!connected) return { connected: false, busy: [] };

    try {
      // Use the same access-token plumbing as `createCalendarEvent`. We
      // re-implement the small free/busy POST here rather than exporting a
      // helper from `./google` to keep that module's public surface minimal.
      const token = await getValidAccessTokenForAgent(agentId);
      if (!token) {
        return { connected: true, busy: [], error: "calendar.error:no_token" };
      }
      const res = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          timeMin: range.start.toISOString(),
          timeMax: range.end.toISOString(),
          items: [{ id: "primary" }],
        }),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        console.warn(`[calendar-availability] freeBusy non-2xx for agent=${agentId}: ${res.status} ${txt.slice(0, 200)}`);
        return { connected: true, busy: [], error: `calendar.error:${res.status}` };
      }
      const data = await res.json() as { calendars?: { primary?: { busy?: Array<{ start: string; end: string }> } } };
      const raw = data.calendars?.primary?.busy ?? [];
      const busy: BusySlot[] = raw
        .map((b) => ({ start: new Date(b.start), end: new Date(b.end) }))
        .filter((b) => !isNaN(b.start.getTime()) && !isNaN(b.end.getTime()));
      return { connected: true, busy };
    } catch (err) {
      console.warn(`[calendar-availability] freeBusy threw for agent=${agentId}:`, err instanceof Error ? err.message : err);
      return { connected: true, busy: [], error: "calendar.error:exception" };
    }
  }

  async deleteEvent(opts: { agentId: string; eventId: string }): Promise<{ success: boolean }> {
    try {
      const { deleteCalendarEvent } = await import("./google");
      return await deleteCalendarEvent({ userId: opts.agentId, eventId: opts.eventId });
    } catch (err) {
      console.warn(
        `[calendar-availability] deleteEvent threw for agent=${opts.agentId}:`,
        err instanceof Error ? err.message : err
      );
      return { success: false };
    }
  }

  async createEvent(input: CreateEventInput): Promise<CreateEventResult> {
    try {
      const result = await createGoogleCalendarEvent({
        userId: input.agentId,
        title: input.title,
        description: input.description,
        startTime: input.startTime,
        endTime: input.endTime,
        attendeeEmail: input.attendeeEmail,
        location: input.location,
      });
      if (!result.success) return { success: false, reason: "google_create_failed" };
      return { success: true, eventId: result.eventId, htmlLink: result.htmlLink };
    } catch (err) {
      console.warn(`[calendar-availability] createEvent threw for agent=${input.agentId}:`, err instanceof Error ? err.message : err);
      return { success: false, reason: "exception" };
    }
  }
}

/**
 * Pull a valid access token for an agent. Mirrors the private helper in
 * `./google` but without exporting it; we intentionally keep the
 * google-specific plumbing localized here.
 */
async function getValidAccessTokenForAgent(agentId: string): Promise<string | null> {
  // Lazy-import the private helpers via a small dynamic require to avoid a
  // public surface in `./google`. We rely on the fact that `createCalendarEvent`
  // itself runs the same refresh logic; calling it just to get a token would
  // be wasteful, so we hit Google's userinfo lightly instead.
  const { decrypt } = await import("@/lib/encryption");
  const [user] = await db.select().from(users).where(eq(users.id, agentId)).limit(1);
  if (!user?.calendarConnected || !user.calendarTokenEnc) return null;

  const isExpired =
    !user.calendarTokenExpiresAt ||
    user.calendarTokenExpiresAt.getTime() < Date.now() + 5 * 60 * 1000;

  if (!isExpired) {
    return decrypt(user.calendarTokenEnc);
  }

  // Token expired — refresh via the same Google endpoint the rest of the
  // codebase uses. We refresh directly to avoid importing the private helper.
  if (!user.calendarRefreshTokenEnc) return null;
  const refreshToken = decrypt(user.calendarRefreshTokenEnc);
  const { getGoogleCredentials } = await import("@/lib/calendar/google");
  let clientId: string;
  let clientSecret: string;
  try {
    ({ clientId, clientSecret } = await getGoogleCredentials());
  } catch {
    return null;
  }

  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    });
    if (!res.ok) return null;
    const data = await res.json() as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    const { encrypt } = await import("@/lib/encryption");
    const expiresAt = new Date(Date.now() + (data.expires_in ?? 3600) * 1000);
    await db
      .update(users)
      .set({
        calendarTokenEnc: encrypt(data.access_token),
        calendarTokenExpiresAt: expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(users.id, agentId));
    return data.access_token;
  } catch (err) {
    console.warn(`[calendar-availability] refresh failed for agent=${agentId}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

let injectedImpl: CalendarAvailability | null = null;

/** Get the active calendar availability impl (defaults to GoogleCalendarAvailability). */
export function getCalendarAvailability(): CalendarAvailability {
  return injectedImpl ?? defaultImpl;
}

/** Test-only: inject a mock implementation. Pass `null` to restore the default. */
export function __setCalendarAvailabilityForTests(impl: CalendarAvailability | null) {
  injectedImpl = impl;
}

const defaultImpl: CalendarAvailability = new GoogleCalendarAvailability();

/**
 * Convenience: return whether a [start, end) window overlaps any reported busy
 * block. Treats touching boundaries as non-overlapping.
 */
export function slotOverlapsBusy(
  start: Date,
  end: Date,
  busy: BusySlot[],
): boolean {
  return busy.some((b) => b.start.getTime() < end.getTime() && b.end.getTime() > start.getTime());
}

/**
 * "Verify" a proposed slot: returns whether the calendar was connected, and
 * whether the slot collides with anything. Honest defaults:
 *   • not connected → { verified: false, connected: false }
 *   • connected + clean → { verified: true, connected: true, free: true }
 *   • connected + busy → { verified: true, connected: true, free: false }
 *   • connected + transport error → { verified: false, connected: true, error }
 */
export async function verifySlotForAgent(opts: {
  agentId: string;
  start: Date;
  end: Date;
  pad?: number; // minutes of padding to look beyond the slot
}): Promise<{ verified: boolean; connected: boolean; free: boolean; error?: string }> {
  const pad = (opts.pad ?? 15) * 60 * 1000;
  const range: AvailabilityRange = {
    start: new Date(opts.start.getTime() - pad),
    end: new Date(opts.end.getTime() + pad),
  };
  const fb = await getCalendarAvailability().freeBusy({ agentId: opts.agentId, range });
  if (!fb.connected) {
    return { verified: false, connected: false, free: false };
  }
  if (fb.error) {
    return { verified: false, connected: true, free: false, error: fb.error };
  }
  const free = !slotOverlapsBusy(opts.start, opts.end, fb.busy);
  return { verified: true, connected: true, free };
}
