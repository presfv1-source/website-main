import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages, leads, users, inAppNotifications, notificationLogs } from "@/lib/db/schema";
import { eq, and, gte, sql } from "drizzle-orm";
import { sendEmail, dailyDigestEmailHtml, EMAIL_SUPPORT } from "@/lib/email";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { getUserNotificationPrefs, resolveOwnerChannels } from "@/lib/notifications/preferences";
import { createInAppNotification } from "@/lib/notifications/in-app";
import { sendNotificationSms } from "@/lib/notifications/sms-delivery-log";
import { logSkippedNotification } from "@/lib/notifications/log-skip";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const result = await withCronHeartbeat("daily-summary", () => processDailySummaries());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error("[cron/daily-summary] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

async function processDailySummaries() {
  const allBrokerages = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.subscriptionStatus, "active"));

  let sent = 0;

  for (const brokerage of allBrokerages) {
    const timezone = brokerage.timezone ?? "America/Chicago";
    const now = new Date();

    const localTimeStr = now.toLocaleString("en-US", { timeZone: timezone, hour12: false });
    const localHour = parseInt(localTimeStr.split(", ")[1]?.split(":")[0] ?? "0", 10);
    if (localHour < 17 || localHour > 21) continue;

    const todayStr = now.toLocaleDateString("en-CA", { timeZone: timezone });
    const todayUtcStart = new Date(todayStr + "T00:00:00Z");

    const [existingSummary] = await db
      .select({ id: inAppNotifications.id })
      .from(inAppNotifications)
      .where(
        and(
          eq(inAppNotifications.brokerageId, brokerage.id),
          eq(inAppNotifications.type, "daily_summary"),
          gte(inAppNotifications.createdAt, todayUtcStart)
        )
      )
      .limit(1);
    if (existingSummary) continue;

    const todayStart = new Date(now.toLocaleString("en-US", { timeZone: timezone }));
    todayStart.setHours(0, 0, 0, 0);

    const todayLeads = await db
      .select({
        id: leads.id,
        status: leads.status,
        assignedAgentId: leads.assignedAgentId,
        source: leads.source,
      })
      .from(leads)
      .where(
        and(
          eq(leads.brokerageId, brokerage.id),
          gte(leads.createdAt, todayStart)
        )
      );

    const newCount = todayLeads.length;
    const qualifiedCount = todayLeads.filter((l) => l.status === "qualified" || l.status === "converted").length;
    const claimedCount = todayLeads.filter((l) => l.assignedAgentId !== null).length;
    const pendingCount = todayLeads.filter(
      (l) => l.status === "new" || l.status === "needs_action" || l.status === "human_review"
    ).length;

    const sourceMap = new Map<string, number>();
    for (const l of todayLeads) {
      const src = l.source ?? "unknown";
      sourceMap.set(src, (sourceMap.get(src) ?? 0) + 1);
    }

    const members = await db
      .select()
      .from(users)
      .where(eq(users.brokerageId, brokerage.id));

    const owner = members.find((m) => m.role === "owner");
    if (!owner) continue;

    const prefs = await getUserNotificationPrefs(owner.id);
    const channels = resolveOwnerChannels(
      { id: owner.id, phone: owner.phone, email: owner.email },
      brokerage,
      "daily_digest",
      prefs,
    );

    const smsBody = [
      `📊 Daily Summary — ${brokerage.name}`,
      ``,
      `Leads received: ${newCount}`,
      `Qualified: ${qualifiedCount}`,
      `Claimed: ${claimedCount}`,
      `Pending: ${pendingCount}`,
      ``,
      newCount === 0 ? `No leads today.` : `View details in your dashboard.`,
    ].join("\n");

    if (channels.sms.send) {
      try {
        await sendNotificationSms({
          purpose: "daily_summary",
          to: owner.phone!,
          body: smsBody,
          from: brokerage.twilioFromNumber!,
          messagingServiceSid: brokerage.twilioMessagingServiceSid,
          brokerageId: brokerage.id,
          recipientUserId: owner.id,
        });
        sent++;
      } catch (err) {
        console.error(`[cron/daily-summary] SMS failed for brokerage ${brokerage.id}:`, err);
      }
    } else if (channels.sms.reason) {
      await logSkippedNotification({
        brokerageId: brokerage.id,
        recipientUserId: owner.id,
        recipientPhone: owner.phone ?? null,
        channel: "sms",
        purpose: "daily_summary",
        skipReason: channels.sms.reason,
        body: smsBody,
      });
    }

    if (channels.email.send) {
      const agentStats = members
        .filter((m) => m.role !== "owner" && m.isActive)
        .map((a) => ({
          agentName: a.name,
          agentEmail: a.email,
          leadsHandled: todayLeads.filter((l) => l.assignedAgentId === a.id).length,
        }));

      const sourceBreakdown = Array.from(sourceMap.entries()).map(([source, count]) => ({
        source,
        count,
      }));

      const totalActive = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(leads)
        .where(
          and(
            eq(leads.brokerageId, brokerage.id),
            sql`${leads.status} IN ('new', 'contacted', 'qualified', 'assigned', 'needs_action')`
          )
        );

      const html = dailyDigestEmailHtml({
        brokerageName: brokerage.name,
        newLeads: newCount,
        qualifiedLeads: qualifiedCount,
        convertedLeads: todayLeads.filter((l) => l.status === "converted").length,
        totalActive: totalActive[0]?.count ?? 0,
        sourceBreakdown,
        topAgents: agentStats,
      });

      const emailSubject = `Daily Summary — ${brokerage.name} — ${newCount} leads today`;
      try {
        const result = await sendEmail({
          to: owner.email,
          subject: emailSubject,
          html,
          text: `${brokerage.name} Daily Summary: ${newCount} leads received, ${qualifiedCount} qualified, ${claimedCount} claimed, ${pendingCount} pending.`,
          replyTo: EMAIL_SUPPORT,
        });
        await db.insert(notificationLogs).values({
          brokerageId: brokerage.id,
          recipientUserId: owner.id,
          purpose: "daily_summary",
          channel: "email",
          status: result ? "sent" : "failed",
          errorMessage: result ? null : "sendEmail returned null",
          subject: emailSubject,
          body: html,
        }).catch(() => {});
        if (result) sent++;
      } catch (err) {
        console.error(`[cron/daily-summary] Email failed for brokerage ${brokerage.id}:`, err);
        await db.insert(notificationLogs).values({
          brokerageId: brokerage.id,
          recipientUserId: owner.id,
          purpose: "daily_summary",
          channel: "email",
          status: "failed",
          errorMessage: err instanceof Error ? err.message : String(err),
          subject: emailSubject,
          body: html,
        }).catch(() => {});
      }
    } else if (channels.email.reason) {
      await logSkippedNotification({
        brokerageId: brokerage.id,
        recipientUserId: owner.id,
        channel: "email",
        purpose: "daily_summary",
        skipReason: channels.email.reason,
        subject: `Daily Summary — ${brokerage.name}`,
      });
    }

    await createInAppNotification({
      userId: owner.id,
      brokerageId: brokerage.id,
      type: "daily_summary",
      title: `Daily Summary: ${newCount} leads, ${qualifiedCount} qualified`,
      body: `${claimedCount} claimed, ${pendingCount} pending`,
    });
    sent++;
  }

  return { brokerages: allBrokerages.length, sent };
}
