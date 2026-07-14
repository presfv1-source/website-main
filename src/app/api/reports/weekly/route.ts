import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { resolveBrokerage } from "@/lib/db/queries";
import { getWeeklyReportData } from "@/lib/reports/weekly-report";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const effectiveRole = session.effectiveRole ?? session.role;
  if (effectiveRole === "agent") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const weeksAgo = parseInt(req.nextUrl.searchParams.get("weeksAgo") ?? "0", 10);
  if (isNaN(weeksAgo) || weeksAgo < 0 || weeksAgo > 12) {
    return NextResponse.json({ error: "weeksAgo must be 0-12" }, { status: 400 });
  }

  try {
    const brokerage = await resolveBrokerage(session.userId);
    const report = await getWeeklyReportData(brokerage.id, weeksAgo);
    return NextResponse.json(report);
  } catch (err) {
    console.error("[reports/weekly] Error:", err);
    return NextResponse.json({ error: "Failed to generate report" }, { status: 500 });
  }
}
