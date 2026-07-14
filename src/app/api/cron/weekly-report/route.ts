import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { inAppNotifications } from "@/lib/db/schema";
import { and, eq, gte, sql } from "drizzle-orm";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { createInAppNotification } from "@/lib/notifications/in-app";
import {
  getActiveBrokeragesForWeeklyReport,
  getWeeklyReportData,
  resolveWeeklyReportRecipients,
} from "@/lib/reports/weekly-report";
import { buildWeeklyReportEmailHtml, buildWeeklyReportSubject } from "@/lib/reports/weekly-email";

export const dynamic = "force-dynamic";

/**
 * Cron entry point for the weekly broker report (Task #97 — refactored).
 *
 * Selects all brokerages opted-in via `brokerages.notifyWeeklyReport = true`
 * (and which have at least one lead in the past week), then:
 *   1) builds the canonical report via the shared `getWeeklyReportData()`
 *   2) renders the shared HTML template
 *   3) emails the resolved recipient list (override → owners fallback)
 *   4) writes one in-app notification for the brokerage owner
 * Already-sent reports for this week are deduped via the in-app notification.
 */
export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const result = await withCronHeartbeat("weekly-report", () => processWeeklyReports());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error("[cron/weekly-report] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 },
    );
  }
}

async function processWeeklyReports() {
  const targets = await getActiveBrokeragesForWeeklyReport(false);
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  let sentEmails = 0;
  let processed = 0;
  let skippedNoRecipients = 0;
  let skippedAlreadySent = 0;

  for (const target of targets) {
    const [existingReport] = await db
      .select({ id: inAppNotifications.id })
      .from(inAppNotifications)
      .where(
        and(
          eq(inAppNotifications.brokerageId, target.id),
          eq(inAppNotifications.type, "weekly_report"),
          gte(inAppNotifications.createdAt, weekAgo),
        ),
      )
      .limit(1);
    if (existingReport) {
      skippedAlreadySent++;
      continue;
    }

    let report;
    try {
      report = await getWeeklyReportData(target.id, 1);
    } catch (err) {
      console.error(`[cron/weekly-report] Failed to build report for ${target.id}:`, err);
      continue;
    }

    const recipients = await resolveWeeklyReportRecipients(target.id);
    if (recipients.length === 0) {
      skippedNoRecipients++;
      continue;
    }

    const html = buildWeeklyReportEmailHtml(report);
    const subject = buildWeeklyReportSubject(report);

    for (const to of recipients) {
      try {
        await sendEmail({
          to,
          subject,
          html,
          text: `${report.brokerageName} weekly report — ${report.leadsReceived} leads, ${report.qualifiedLeads} qualified, ${report.committed} committed.`,
          replyTo: EMAIL_SUPPORT,
        });
        sentEmails++;
      } catch (err) {
        console.error(`[cron/weekly-report] Email failed to ${to} for ${target.id}:`, err);
      }
    }

    try {
      const ownerEmail = target.ownerEmail;
      if (ownerEmail) {
        await createInAppNotification({
          userId: await ownerUserId(target.id, ownerEmail),
          brokerageId: target.id,
          type: "weekly_report",
          title: `Weekly Report: ${report.leadsReceived} leads, ${report.qualifiedPct}% qualification`,
          body: `${report.qualifiedLeads} qualified, ${report.committed} committed. Top agent: ${report.agentLeaderboard[0]?.name ?? "—"}`,
        });
      }
    } catch (err) {
      console.error(`[cron/weekly-report] In-app notification failed for ${target.id}:`, err);
    }
    processed++;
  }

  return { brokerages: targets.length, processed, sentEmails, skippedNoRecipients, skippedAlreadySent };
}

async function ownerUserId(brokerageId: string, ownerEmail: string): Promise<string> {
  const result = await db.execute(sql`
    SELECT id FROM users
    WHERE brokerage_id = ${brokerageId}
      AND email = ${ownerEmail}
      AND role = 'owner'
      AND is_active = true
    LIMIT 1
  `);
  const rows = (result as unknown as { rows: { id: string }[] }).rows ?? [];
  return rows[0]?.id ?? "";
}
