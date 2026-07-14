import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";
import {
  getWeeklyReportData,
  resolveWeeklyReportRecipients,
} from "@/lib/reports/weekly-report";
import { buildWeeklyReportEmailHtml, buildWeeklyReportSubject } from "@/lib/reports/weekly-email";

export const dynamic = "force-dynamic";

/**
 * POST /api/reports/weekly/send — generate the weekly report for the caller's
 * brokerage and email it to the configured recipients.
 *
 * Body (optional JSON): { weeksAgo?: number, recipients?: string[] }
 *
 * Auth: must be an active session belonging to a brokerage. Brokers/owners only.
 *
 * Returns:
 *   - { ok: true, sent: number, recipients: string[] } on success
 *   - { ok: true, skipped: "no_email_recipients" } when no recipients are resolved
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session?.userId || !session.brokerageId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (session.role !== "owner" && session.role !== "broker") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  let body: { weeksAgo?: number; recipients?: string[] } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    body = {};
  }
  const weeksAgo = Number.isFinite(body.weeksAgo) ? Number(body.weeksAgo) : 1;

  const explicit = (body.recipients ?? [])
    .map((s) => (typeof s === "string" ? s.trim() : ""))
    .filter((s) => s.length > 0 && s.includes("@"));
  const recipients = explicit.length > 0
    ? Array.from(new Set(explicit))
    : await resolveWeeklyReportRecipients(session.brokerageId);

  if (recipients.length === 0) {
    return NextResponse.json({ ok: true, skipped: "no_email_recipients" });
  }

  const report = await getWeeklyReportData(session.brokerageId, weeksAgo);
  const html = buildWeeklyReportEmailHtml(report);
  const subject = buildWeeklyReportSubject(report);

  let sent = 0;
  for (const to of recipients) {
    try {
      await sendEmail({
        to,
        subject,
        html,
        text: `${report.brokerageName} weekly report — ${report.leadsReceived} leads, ${report.qualifiedLeads} qualified, ${report.committed} committed.`,
        replyTo: EMAIL_SUPPORT,
      });
      sent++;
    } catch (err) {
      console.error(`[reports/weekly/send] failed to send to ${to}:`, err);
    }
  }

  return NextResponse.json({ ok: true, sent, recipients });
}
