import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { resolveBrokerage, getUserById } from "@/lib/db/queries";
import { getMonthlyReportData } from "@/lib/reports/monthly-report";
import { buildMonthlyReportHtml } from "@/lib/reports/monthly-email";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const effectiveRole = session.effectiveRole ?? session.role;
  if (effectiveRole === "agent") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let monthsAgo = 1;
  try {
    const body = await req.json();
    monthsAgo = typeof body?.monthsAgo === "number" ? body.monthsAgo : 1;
  } catch {
    // body is optional
  }

  if (monthsAgo < 0 || monthsAgo > 12) {
    return NextResponse.json({ error: "monthsAgo must be 0-12" }, { status: 400 });
  }

  try {
    const brokerage = await resolveBrokerage(session.userId);
    const requester = await getUserById(session.userId);
    const toEmail = requester?.email;
    if (!toEmail) {
      return NextResponse.json({ error: "No email address on file" }, { status: 400 });
    }

    const report = await getMonthlyReportData(brokerage.id, monthsAgo);
    const html = buildMonthlyReportHtml(report);

    const result = await sendEmail({
      to: toEmail,
      subject: `${report.brokerageName} Monthly Report — ${report.monthLabel}`,
      html,
      text: `${report.brokerageName} — ${report.monthLabel}: ${report.totalLeads} leads, ${report.qualifiedLeads} qualified (${report.qualifiedPct}%), ${report.appointmentCount} appointments booked.`,
      replyTo: EMAIL_SUPPORT,
    });

    if (!result) {
      return NextResponse.json({ error: "Failed to send email" }, { status: 500 });
    }

    return NextResponse.json({ success: true, sentTo: toEmail, messageId: result.id });
  } catch (err) {
    console.error("[reports/monthly/email] Error:", err);
    return NextResponse.json({ error: "Failed to send report" }, { status: 500 });
  }
}
