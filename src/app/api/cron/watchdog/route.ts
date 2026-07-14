import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { messages, smsQueue } from "@/lib/db/schema";
import { validateCronSecret } from "@/lib/cron-auth";
import { withCronHeartbeat, getCronStaleness, isCronOverlapSkipped } from "@/lib/cron-heartbeat";
import { getInboundJobBacklog } from "@/lib/inbound/jobs";
import { sendInternalAlert } from "@/lib/email";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Pipeline watchdog. Detects the failure modes that used to be invisible:
 *  - a cron that silently stopped running (staleness via cron_runs)
 *  - inbound jobs piling up failed/dead (leads not being answered)
 *  - the outbound retry queue backing up
 *  - a spike in carrier-level delivery failures
 * Alerts via ops email (sendInternalAlert has its own suppression) + Sentry.
 */
export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const result = await withCronHeartbeat("watchdog", async () => {
      const problems: string[] = [];

      const staleness = await getCronStaleness();
      const staleJobs = staleness.filter((j) => j.stale);
      if (staleJobs.length > 0) {
        problems.push(
          `Stale crons (no successful run within 2× interval): ${staleJobs
            .map((j) => `${j.name} (last ok: ${j.lastOkAt ?? "never"})`)
            .join(", ")}`,
        );
      }

      const backlog = await getInboundJobBacklog();
      if (backlog.dead > 0) {
        problems.push(`${backlog.dead} inbound message(s) permanently failed (dead) — manual retry needed`);
      }
      if (backlog.failed >= 3) {
        problems.push(`${backlog.failed} inbound job(s) currently failed and awaiting retry`);
      }

      const [queueDepth] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(smsQueue)
        .where(inArray(smsQueue.status, ["pending", "retry"]));
      if ((queueDepth?.count ?? 0) >= 10) {
        problems.push(`Outbound retry queue depth is ${queueDepth.count}`);
      }

      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const [failedDeliveries] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(messages)
        .where(
          and(
            eq(messages.direction, "outbound"),
            inArray(messages.deliveryStatus, ["failed", "undelivered"]),
            gte(messages.createdAt, oneHourAgo),
          ),
        );
      if ((failedDeliveries?.count ?? 0) >= 5) {
        problems.push(`${failedDeliveries.count} outbound texts failed at the carrier in the last hour`);
      }

      if (problems.length > 0) {
        const body = problems.map((p) => `• ${p}`).join("\n");
        Sentry.captureMessage(`Watchdog: ${problems.length} pipeline problem(s)`, {
          level: "warning",
          extra: { problems },
        });
        await sendInternalAlert(
          `Watchdog: ${problems.length} pipeline problem(s) detected`,
          `${body}\n\nOwner health report: /api/owner/qa/health`,
        ).catch((err) =>
          console.error("[cron/watchdog] Alert send failed:", err instanceof Error ? err.message : err),
        );
      }

      return {
        problems: problems.length,
        staleJobs: staleJobs.map((j) => j.name),
        inboundBacklog: backlog,
        smsQueueDepth: queueDepth?.count ?? 0,
        deliveryFailuresLastHour: failedDeliveries?.count ?? 0,
      };
    });

    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });

    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error("[cron/watchdog] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 },
    );
  }
}
