import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { brokerages, leads, messages, users, notificationLogs } from "@/lib/db/schema";
import { SEAT_PRICING } from "@/lib/marketingContent";
import { sql, eq, gte, and, desc, inArray } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [
    brokerageRows,
    overviewStats,
    recentSignups,
    recentNotifications,
    healthStats,
  ] = await Promise.all([
    db
      .select({
        id: brokerages.id,
        name: brokerages.name,
        plan: brokerages.plan,
        subscriptionStatus: brokerages.subscriptionStatus,
        twilioFromNumber: brokerages.twilioFromNumber,
        stripeCustomerId: brokerages.stripeCustomerId,
        trialEndDate: brokerages.trialEndDate,
        createdAt: brokerages.createdAt,
        ownerEmail: sql<string>`(
          SELECT u.email FROM users u
          WHERE u.brokerage_id = ${brokerages.id}
          ORDER BY CASE WHEN u.role = 'owner' THEN 0 ELSE 1 END, u.created_at ASC
          LIMIT 1
        )`,
        leadsTotal: sql<number>`(
          SELECT count(*)::int FROM leads l WHERE l.brokerage_id = ${brokerages.id}
        )`,
        leads7d: sql<number>`(
          SELECT count(*)::int FROM leads l
          WHERE l.brokerage_id = ${brokerages.id}
          AND l.created_at >= ${weekAgo}
        )`,
        qualified7d: sql<number>`(
          SELECT count(*)::int FROM leads l
          WHERE l.brokerage_id = ${brokerages.id}
          AND l.status IN ('qualified', 'assigned', 'converted')
          AND l.updated_at >= ${weekAgo}
        )`,
      })
      .from(brokerages)
      .orderBy(desc(brokerages.createdAt)),

    db
      .select({
        totalBrokerages: sql<number>`count(*)::int`,
        activeBrokerages: sql<number>`count(*) filter (where ${brokerages.subscriptionStatus} = 'active')::int`,
        trialingBrokerages: sql<number>`count(*) filter (where ${brokerages.subscriptionStatus} = 'trialing')::int`,
        inactiveBrokerages: sql<number>`count(*) filter (where ${brokerages.subscriptionStatus} IN ('canceled', 'inactive') OR ${brokerages.subscriptionStatus} IS NULL)::int`,
        proCount: sql<number>`count(*) filter (where ${brokerages.subscriptionStatus} = 'active')::int`,
      })
      .from(brokerages),

    db
      .select({
        id: brokerages.id,
        name: brokerages.name,
        plan: brokerages.plan,
        subscriptionStatus: brokerages.subscriptionStatus,
        createdAt: brokerages.createdAt,
        ownerEmail: sql<string>`(
          SELECT u.email FROM users u
          WHERE u.brokerage_id = ${brokerages.id}
          ORDER BY CASE WHEN u.role = 'owner' THEN 0 ELSE 1 END, u.created_at ASC
          LIMIT 1
        )`,
        hasActivity: sql<boolean>`exists(
          SELECT 1 FROM leads l WHERE l.brokerage_id = ${brokerages.id}
        )`,
      })
      .from(brokerages)
      .orderBy(desc(brokerages.createdAt))
      .limit(10),

    db
      .select({
        id: notificationLogs.id,
        leadId: notificationLogs.leadId,
        recipientUserId: notificationLogs.recipientUserId,
        channel: notificationLogs.channel,
        status: notificationLogs.status,
        errorMessage: notificationLogs.errorMessage,
        subject: notificationLogs.subject,
        body: notificationLogs.body,
        sentAt: notificationLogs.sentAt,
        leadName: sql<string>`(SELECT l.name FROM leads l WHERE l.id = ${notificationLogs.leadId})`,
        leadPhone: sql<string>`(SELECT l.phone FROM leads l WHERE l.id = ${notificationLogs.leadId})`,
        recipientEmail: sql<string>`(SELECT u.email FROM users u WHERE u.id = ${notificationLogs.recipientUserId})`,
        brokerageName: sql<string>`(
          SELECT b.name FROM brokerages b
          JOIN leads l ON l.brokerage_id = b.id
          WHERE l.id = ${notificationLogs.leadId}
        )`,
      })
      .from(notificationLogs)
      .orderBy(desc(notificationLogs.sentAt))
      .limit(50),

    db
      .select({
        totalLeadsAllTime: sql<number>`(SELECT count(*)::int FROM leads)`,
        leadsThisWeek: sql<number>`(SELECT count(*)::int FROM leads WHERE created_at >= ${weekAgo})`,
        qualifiedThisWeek: sql<number>`(
          SELECT count(*)::int FROM leads
          WHERE status IN ('qualified', 'assigned', 'converted')
          AND updated_at >= ${weekAgo}
        )`,
        totalLeads: sql<number>`(SELECT count(*)::int FROM leads)`,
        qualifiedLeadsAllTime: sql<number>`(
          SELECT count(*)::int FROM leads
          WHERE status IN ('qualified', 'assigned', 'converted')
        )`,
        totalMessages: sql<number>`(SELECT count(*)::int FROM messages)`,
        totalNotificationLogs: sql<number>`(SELECT count(*)::int FROM notification_logs)`,
        smsSentMonth: sql<number>`(
          SELECT count(*)::int FROM messages
          WHERE direction = 'outbound'
          AND created_at >= date_trunc('month', now())
        )`,
        smsFailedDay: sql<number>`(
          SELECT count(*)::int FROM notification_logs
          WHERE channel = 'sms' AND status = 'failed'
          AND sent_at >= ${dayAgo}
        )`,
        emailsSentMonth: sql<number>`(
          SELECT count(*)::int FROM notification_logs
          WHERE channel = 'email' AND status = 'sent'
          AND sent_at >= date_trunc('month', now())
        )`,
        emailsFailedDay: sql<number>`(
          SELECT count(*)::int FROM notification_logs
          WHERE channel = 'email' AND status = 'failed'
          AND sent_at >= ${dayAgo}
        )`,
      })
      .from(sql`(SELECT 1) as _dummy`),
  ]);

  const stats = overviewStats[0];
  const health = healthStats[0];

  const proCount = stats?.proCount ?? 0;
  const totalMrr = proCount * SEAT_PRICING.baseFee;
  const payingAccounts = proCount;

  const totalLeads = health?.totalLeads ?? 0;
  const qualifiedAll = health?.qualifiedLeadsAllTime ?? 0;
  const qualificationRate = totalLeads > 0 ? Math.round((qualifiedAll / totalLeads) * 100) : 0;

  return NextResponse.json({
    success: true,
    data: {
      overview: {
        totalMrr,
        payingAccounts,
        proCount: stats?.proCount ?? 0,
        activeBrokerages: stats?.activeBrokerages ?? 0,
        trialingBrokerages: stats?.trialingBrokerages ?? 0,
        inactiveBrokerages: stats?.inactiveBrokerages ?? 0,
        totalLeadsAllTime: health?.totalLeadsAllTime ?? 0,
        leadsThisWeek: health?.leadsThisWeek ?? 0,
        qualifiedThisWeek: health?.qualifiedThisWeek ?? 0,
        qualificationRate,
      },
      brokerages: brokerageRows,
      recentSignups,
      notificationLogs: recentNotifications,
      health: {
        smsSentMonth: health?.smsSentMonth ?? 0,
        smsFailedDay: health?.smsFailedDay ?? 0,
        emailsSentMonth: health?.emailsSentMonth ?? 0,
        emailsFailedDay: health?.emailsFailedDay ?? 0,
        totalMessages: health?.totalMessages ?? 0,
        totalLeads: health?.totalLeadsAllTime ?? 0,
        totalNotificationLogs: health?.totalNotificationLogs ?? 0,
      },
    },
  });
}
