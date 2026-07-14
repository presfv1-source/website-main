import { NextRequest, NextResponse } from "next/server";
import {
  getBrokeragesWithDigestEnabled,
  getDigestStats,
  getAgentsForBrokerage,
} from "@/lib/db/queries";
import { sendEmail, dailyDigestEmailHtml, EMAIL_SUPPORT } from "@/lib/email";
import { validateCronSecret } from "@/lib/cron-auth";
import { getWeeklyReportData, getActiveBrokeragesForWeeklyReport } from "@/lib/reports/weekly-report";
import { buildWeeklyReportEmailHtml, buildWeeklyReportSubject } from "@/lib/reports/weekly-email";

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  const type = req.nextUrl.searchParams.get("type") as "daily" | "weekly";
  if (type !== "daily" && type !== "weekly") {
    return NextResponse.json({ error: "Invalid type. Use ?type=daily or ?type=weekly" }, { status: 400 });
  }

  let sent = 0;
  let failed = 0;
  let brokerageCount = 0;
  let skipped = 0;

  if (type === "weekly") {
    const activeBrokerages = await getActiveBrokeragesForWeeklyReport(true);
    brokerageCount = activeBrokerages.length;

    if (brokerageCount === 0) {
      return NextResponse.json({ success: true, type, brokerages: 0, sent: 0, failed: 0, skipped: 0, message: "No brokerages eligible for weekly report" });
    }

    for (const brokerage of activeBrokerages) {
      try {
        const report = await getWeeklyReportData(brokerage.id, 1);
        if (report.totalLeads === 0) { skipped++; continue; }

        const html = buildWeeklyReportEmailHtml(report);
        const subject = buildWeeklyReportSubject(report);

        const result = await sendEmail({ to: brokerage.ownerEmail, subject, html, replyTo: EMAIL_SUPPORT });
        if (result) sent++;
        else failed++;
      } catch (err) {
        console.error(`[digest] Weekly report error for brokerage ${brokerage.id}:`, err);
        failed++;
      }
    }
  } else {
    const brokerageList = await getBrokeragesWithDigestEnabled(type);
    brokerageCount = brokerageList.length;

    for (const brokerage of brokerageList) {
      try {
        const [stats, agents] = await Promise.all([
          getDigestStats(brokerage.id, 1),
          getAgentsForBrokerage(brokerage.id),
        ]);

        const owner = agents.find((a) => a.role === "owner");
        if (!owner?.email) continue;

        const html = dailyDigestEmailHtml({ brokerageName: brokerage.name, ...stats });
        const subject = `Daily Digest — ${stats.newLeads} new lead${stats.newLeads !== 1 ? "s" : ""} yesterday`;

        const result = await sendEmail({ to: owner.email, subject, html, replyTo: EMAIL_SUPPORT });
        if (result) sent++;
        else failed++;
      } catch (err) {
        console.error(`[digest] Error for brokerage ${brokerage.id}:`, err);
        failed++;
      }
    }
  }

  return NextResponse.json({
    success: true,
    type,
    brokerages: brokerageCount,
    sent,
    failed,
    skipped,
  });
}
