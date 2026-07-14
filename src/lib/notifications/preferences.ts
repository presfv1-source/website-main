import { db } from "@/lib/db";
import { userNotificationPreferences } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export type NotifyViaChannel = "sms" | "email" | "both";

export interface NotificationPrefs {
  smsNewLead: boolean;
  smsQualifiedLead: boolean;
  smsEscalation: boolean;
  smsClaim: boolean;
  smsDailyDigest: boolean;
  smsWeeklyReport: boolean;
  smsAppointmentBooked: boolean;
  emailNewLead: boolean;
  emailQualifiedLead: boolean;
  emailEscalation: boolean;
  emailClaim: boolean;
  emailDailyDigest: boolean;
  emailWeeklyReport: boolean;
  emailAppointmentBooked: boolean;
  inAppNewLead: boolean;
  inAppQualifiedLead: boolean;
  inAppEscalation: boolean;
  inAppClaim: boolean;
  inAppDailyDigest: boolean;
  inAppWeeklyReport: boolean;
  inAppAppointmentBooked: boolean;
  notifyVia: NotifyViaChannel;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  smsNewLead: true,
  smsQualifiedLead: true,
  smsEscalation: true,
  smsClaim: true,
  smsDailyDigest: false,
  smsWeeklyReport: false,
  smsAppointmentBooked: true,
  emailNewLead: true,
  emailQualifiedLead: true,
  emailEscalation: true,
  emailClaim: true,
  emailDailyDigest: true,
  emailWeeklyReport: true,
  emailAppointmentBooked: true,
  inAppNewLead: true,
  inAppQualifiedLead: true,
  inAppEscalation: true,
  inAppClaim: true,
  inAppDailyDigest: true,
  inAppWeeklyReport: true,
  inAppAppointmentBooked: true,
  notifyVia: "both",
};

function rowToPrefs(row: Record<string, unknown>): NotificationPrefs {
  const r = row as Record<string, boolean | string | undefined>;
  return {
    smsNewLead: (r.smsNewLead as boolean) ?? true,
    smsQualifiedLead: (r.smsQualifiedLead as boolean) ?? true,
    smsEscalation: (r.smsEscalation as boolean) ?? true,
    smsClaim: (r.smsClaim as boolean) ?? true,
    smsDailyDigest: (r.smsDailyDigest as boolean) ?? false,
    smsWeeklyReport: (r.smsWeeklyReport as boolean) ?? false,
    smsAppointmentBooked: (r.smsAppointmentBooked as boolean) ?? true,
    emailNewLead: (r.emailNewLead as boolean) ?? true,
    emailQualifiedLead: (r.emailQualifiedLead as boolean) ?? true,
    emailEscalation: (r.emailEscalation as boolean) ?? true,
    emailClaim: (r.emailClaim as boolean) ?? true,
    emailDailyDigest: (r.emailDailyDigest as boolean) ?? true,
    emailWeeklyReport: (r.emailWeeklyReport as boolean) ?? true,
    emailAppointmentBooked: (r.emailAppointmentBooked as boolean) ?? true,
    inAppNewLead: (r.inAppNewLead as boolean) ?? true,
    inAppQualifiedLead: (r.inAppQualifiedLead as boolean) ?? true,
    inAppEscalation: (r.inAppEscalation as boolean) ?? true,
    inAppClaim: (r.inAppClaim as boolean) ?? true,
    inAppDailyDigest: (r.inAppDailyDigest as boolean) ?? true,
    inAppWeeklyReport: (r.inAppWeeklyReport as boolean) ?? true,
    inAppAppointmentBooked: (r.inAppAppointmentBooked as boolean) ?? true,
    notifyVia: ((r.notifyVia as NotifyViaChannel) ?? "both") as NotifyViaChannel,
  };
}

/**
 * Read a user's notification preferences. If no row exists, persist the
 * defaults so the UI and the senders share a single source of truth — this
 * closes the gap where defaults shown in Settings differed from what the
 * sender code path checked.
 */
export async function getUserNotificationPrefs(userId: string): Promise<NotificationPrefs> {
  try {
    const [row] = await db
      .select()
      .from(userNotificationPreferences)
      .where(eq(userNotificationPreferences.userId, userId))
      .limit(1);

    if (row) return rowToPrefs(row as unknown as Record<string, unknown>);

    // No row yet — persist defaults so subsequent reads (and the sender
    // code path) all see the same values the UI is rendering.
    try {
      await db
        .insert(userNotificationPreferences)
        .values({ userId, ...DEFAULT_NOTIFICATION_PREFS, updatedAt: new Date() })
        .onConflictDoNothing({ target: userNotificationPreferences.userId });
    } catch (insertErr) {
      console.warn("[prefs] Failed to persist default prefs:", insertErr instanceof Error ? insertErr.message : insertErr);
    }
    return { ...DEFAULT_NOTIFICATION_PREFS };
  } catch (err) {
    console.error("[prefs] Failed to get notification preferences:", err);
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export async function updateUserNotificationPrefs(
  userId: string,
  prefs: Partial<NotificationPrefs>
): Promise<NotificationPrefs> {
  const existing = await getUserNotificationPrefs(userId);
  const merged = { ...existing, ...prefs };

  await db
    .insert(userNotificationPreferences)
    .values({
      userId,
      ...merged,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: userNotificationPreferences.userId,
      set: {
        ...merged,
        updatedAt: new Date(),
      },
    });

  return merged;
}

export type EventType = "new_lead" | "qualified_lead" | "escalation" | "claim" | "daily_digest" | "weekly_report" | "appointment_booked";

export function shouldNotify(
  prefs: NotificationPrefs,
  event: EventType,
  channel: "sms" | "email" | "in_app"
): boolean {
  const keyMap: Record<string, keyof NotificationPrefs> = {
    "sms_new_lead": "smsNewLead",
    "sms_qualified_lead": "smsQualifiedLead",
    "sms_escalation": "smsEscalation",
    "sms_claim": "smsClaim",
    "sms_daily_digest": "smsDailyDigest",
    "sms_weekly_report": "smsWeeklyReport",
    "sms_appointment_booked": "smsAppointmentBooked",
    "email_new_lead": "emailNewLead",
    "email_qualified_lead": "emailQualifiedLead",
    "email_escalation": "emailEscalation",
    "email_claim": "emailClaim",
    "email_daily_digest": "emailDailyDigest",
    "email_weekly_report": "emailWeeklyReport",
    "email_appointment_booked": "emailAppointmentBooked",
    "in_app_new_lead": "inAppNewLead",
    "in_app_qualified_lead": "inAppQualifiedLead",
    "in_app_escalation": "inAppEscalation",
    "in_app_claim": "inAppClaim",
    "in_app_daily_digest": "inAppDailyDigest",
    "in_app_weekly_report": "inAppWeeklyReport",
    "in_app_appointment_booked": "inAppAppointmentBooked",
  };

  const key = `${channel}_${event}`;
  const prefKey = keyMap[key];
  if (!prefKey) return true;
  const value = prefs[prefKey];
  return typeof value === "boolean" ? value : true;
}

/* ------------------------------------------------------------------ *
 * Owner-channel resolver                                              *
 * ------------------------------------------------------------------ *
 *                                                                     *
 * Centralizes the "should we send, on which channel, and why not"     *
 * decision for owner-targeted notifications (qualified-lead,          *
 * appointment-booked, daily-summary). Returns a per-channel decision  *
 * plus a list of structured skip reasons that callers must log to     *
 * notification_logs so support can later diagnose                     *
 * "why didn't I get notified?" without re-running anything.           *
 */

export type SkipReason =
  | "owner_missing_phone"
  | "owner_missing_email"
  | "brokerage_missing_from_number"
  | "channel_disabled_by_pref"
  | "notify_via_excludes_channel";

export interface ChannelDecision {
  send: boolean;
  reason?: SkipReason;
}

export interface ResolvedOwnerChannels {
  sms: ChannelDecision;
  email: ChannelDecision;
  skipReasons: SkipReason[];
}

export interface OwnerLike {
  id: string;
  phone?: string | null;
  email?: string | null;
}

export interface BrokerageLike {
  twilioFromNumber?: string | null;
  twilioMessagingServiceSid?: string | null;
}

/**
 * Resolve the channels an owner should be reached on for an event,
 * honoring (in this order): notify_via selection, per-event channel
 * toggle, presence of phone/email on the user, and presence of an
 * outbound SMS channel on the brokerage. Every blocked channel gets a
 * structured reason so the caller can persist it in notification_logs.
 */
export function resolveOwnerChannels(
  user: OwnerLike,
  brokerage: BrokerageLike | null | undefined,
  event: EventType,
  prefs: NotificationPrefs,
): ResolvedOwnerChannels {
  const skipReasons: SkipReason[] = [];

  const notifyVia = prefs.notifyVia ?? "both";
  const notifyViaWantsSms = notifyVia === "sms" || notifyVia === "both";
  const notifyViaWantsEmail = notifyVia === "email" || notifyVia === "both";

  // ---- SMS ----
  let sms: ChannelDecision;
  if (!notifyViaWantsSms) {
    sms = { send: false, reason: "notify_via_excludes_channel" };
  } else if (!shouldNotify(prefs, event, "sms")) {
    sms = { send: false, reason: "channel_disabled_by_pref" };
  } else if (!user.phone) {
    sms = { send: false, reason: "owner_missing_phone" };
  } else if (!brokerage?.twilioFromNumber && !brokerage?.twilioMessagingServiceSid) {
    sms = { send: false, reason: "brokerage_missing_from_number" };
  } else {
    sms = { send: true };
  }
  if (sms.reason) skipReasons.push(sms.reason);

  // ---- Email ----
  let email: ChannelDecision;
  if (!notifyViaWantsEmail) {
    email = { send: false, reason: "notify_via_excludes_channel" };
  } else if (!shouldNotify(prefs, event, "email")) {
    email = { send: false, reason: "channel_disabled_by_pref" };
  } else if (!user.email) {
    email = { send: false, reason: "owner_missing_email" };
  } else {
    email = { send: true };
  }
  if (email.reason) skipReasons.push(email.reason);

  return { sms, email, skipReasons };
}
