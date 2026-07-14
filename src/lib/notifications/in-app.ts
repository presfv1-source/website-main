import { db, withDbRetry } from "@/lib/db";
import { inAppNotifications, users } from "@/lib/db/schema";
import { eq, and, desc, sql } from "drizzle-orm";
import { getUserNotificationPrefs, shouldNotify } from "./preferences";
import type { EventType } from "./preferences";

export type NotificationType =
  | "new_lead"
  | "qualified_lead"
  | "lead_claimed"
  | "lead_assigned"
  | "lead_rerouted"
  | "escalation"
  | "ownership_change"
  | "agent_welcome"
  | "launch"
  | "daily_summary"
  | "weekly_report"
  | "appointment_booked"
  | "system";

export async function createInAppNotification(opts: {
  userId: string;
  brokerageId: string;
  type: NotificationType;
  title: string;
  body?: string;
  leadId?: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(inAppNotifications).values({
      userId: opts.userId,
      brokerageId: opts.brokerageId,
      type: opts.type,
      title: opts.title,
      body: opts.body ?? null,
      leadId: opts.leadId ?? null,
      metadata: opts.metadata ?? {},
    });
  } catch (err) {
    console.error("[in-app] Failed to create notification:", err);
  }
}

const NOTIFICATION_TYPE_TO_EVENT: Partial<Record<NotificationType, EventType>> = {
  new_lead: "new_lead",
  qualified_lead: "qualified_lead",
  lead_claimed: "claim",
  lead_assigned: "claim",
  escalation: "escalation",
  daily_summary: "daily_digest",
  weekly_report: "weekly_report",
  appointment_booked: "appointment_booked",
};

export async function createInAppNotificationForBrokerage(opts: {
  brokerageId: string;
  type: NotificationType;
  title: string;
  body?: string;
  leadId?: string;
  metadata?: Record<string, unknown>;
  roles?: string[];
}) {
  try {
    const conditions = [eq(users.brokerageId, opts.brokerageId), eq(users.isActive, true)];
    // Idempotent read — retry transient DB connect blips so brokerage
    // notifications aren't skipped when the DB is briefly waking/saturated.
    const members = await withDbRetry(
      () => db.select({ id: users.id, role: users.role }).from(users).where(and(...conditions)),
      { label: "createInAppNotificationForBrokerage:members" },
    );

    const filtered = opts.roles
      ? members.filter((m) => opts.roles!.includes(m.role))
      : members;

    if (filtered.length === 0) return;

    const eventType = NOTIFICATION_TYPE_TO_EVENT[opts.type];
    let eligible = filtered;

    if (eventType) {
      const prefsChecks = await Promise.all(
        filtered.map(async (m) => {
          const prefs = await getUserNotificationPrefs(m.id);
          return { ...m, allowed: shouldNotify(prefs, eventType, "in_app") };
        })
      );
      eligible = prefsChecks.filter((m) => m.allowed);
    }

    if (eligible.length === 0) return;

    await db.insert(inAppNotifications).values(
      eligible.map((m) => ({
        userId: m.id,
        brokerageId: opts.brokerageId,
        type: opts.type,
        title: opts.title,
        body: opts.body ?? null,
        leadId: opts.leadId ?? null,
        metadata: opts.metadata ?? {},
      }))
    );
  } catch (err) {
    console.error("[in-app] Failed to create brokerage notifications:", err);
  }
}

export async function getNotificationsForUser(userId: string, limit = 20) {
  return db
    .select()
    .from(inAppNotifications)
    .where(eq(inAppNotifications.userId, userId))
    .orderBy(desc(inAppNotifications.createdAt))
    .limit(limit);
}

export async function getUnreadCount(userId: string): Promise<number> {
  const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(inAppNotifications)
    .where(and(eq(inAppNotifications.userId, userId), eq(inAppNotifications.read, false)));
  return result?.count ?? 0;
}

export async function markNotificationRead(notificationId: string, userId: string) {
  await db
    .update(inAppNotifications)
    .set({ read: true })
    .where(and(eq(inAppNotifications.id, notificationId), eq(inAppNotifications.userId, userId)));
}

export async function markAllNotificationsRead(userId: string) {
  await db
    .update(inAppNotifications)
    .set({ read: true })
    .where(and(eq(inAppNotifications.userId, userId), eq(inAppNotifications.read, false)));
}
