import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { intakeLogs } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session?.brokerageId || (session.role !== "owner" && session.role !== "broker")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const limitParam = request.nextUrl.searchParams.get("limit");
  const limit = Math.min(Math.max(parseInt(limitParam ?? "50", 10) || 50, 1), 100);

  const logs = await db
    .select()
    .from(intakeLogs)
    .where(eq(intakeLogs.brokerageId, session.brokerageId))
    .orderBy(desc(intakeLogs.receivedAt))
    .limit(limit);

  return NextResponse.json({ logs });
}
