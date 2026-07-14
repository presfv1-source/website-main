import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { resolveBrokerage } from "@/lib/db/queries";
import { getMonthlyReportData } from "@/lib/reports/monthly-report";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const effectiveRole = session.effectiveRole ?? session.role;
  if (effectiveRole === "agent") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const monthsAgo = parseInt(req.nextUrl.searchParams.get("monthsAgo") ?? "1", 10);
  if (isNaN(monthsAgo) || monthsAgo < 0 || monthsAgo > 12) {
    return NextResponse.json({ error: "monthsAgo must be 0-12" }, { status: 400 });
  }

  try {
    const brokerage = await resolveBrokerage(session.userId);
    const report = await getMonthlyReportData(brokerage.id, monthsAgo);
    return NextResponse.json(report);
  } catch (err) {
    console.error("[reports/monthly] Error:", err);
    return NextResponse.json({ error: "Failed to generate report" }, { status: 500 });
  }
}
