import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks: Record<string, unknown> = {};
  let healthy = true;

  try {
    const start = Date.now();
    const result = await db.execute(sql`SELECT 1 AS ok, NOW() AS server_time`);
    checks.database = {
      status: "ok",
      latencyMs: Date.now() - start,
      serverTime: (result as unknown as { rows: { server_time: string }[] }).rows?.[0]?.server_time,
    };
  } catch (err) {
    healthy = false;
    checks.database = {
      status: "error",
      message: err instanceof Error ? err.message : "Database unreachable",
    };
  }

  // NOTE: This endpoint is public (used by uptime probes), so it must NOT leak
  // any business data. Row counts (leads/messages/brokerages) were removed —
  // a liveness probe only needs DB reachability, not tenant volume.

  checks.memory = {
    rss: Math.round(process.memoryUsage().rss / 1024 / 1024),
    heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
    heapTotal: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
  };

  checks.uptime = Math.round(process.uptime());

  return NextResponse.json(
    {
      status: healthy ? "healthy" : "degraded",
      timestamp: new Date().toISOString(),
      checks,
    },
    { status: healthy ? 200 : 503 }
  );
}
