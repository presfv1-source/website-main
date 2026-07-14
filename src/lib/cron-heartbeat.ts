import { db } from "@/lib/db";
import { cronRuns } from "@/lib/db/schema";
import { desc, eq } from "drizzle-orm";

/**
 * Cron heartbeat: every scheduled job records a cron_runs row per run so the
 * watchdog (and the owner health report) can detect a job that silently
 * stopped running. Previously a dead cron was invisible in-app.
 *
 * Registry note: expectedIntervalMinutes mirrors vercel.json /
 * REPLIT_CRON_SETUP.md. When a schedule changes there, update it here too —
 * the watchdog alerts at 2× the expected interval.
 */
export const EXPECTED_CRON_JOBS: { name: string; expectedIntervalMinutes: number }[] = [
  { name: "escalation", expectedIntervalMinutes: 15 },
  { name: "re-engage", expectedIntervalMinutes: 30 },
  { name: "sequences", expectedIntervalMinutes: 60 },
  { name: "lead-state", expectedIntervalMinutes: 15 },
  { name: "commitment-timeout", expectedIntervalMinutes: 15 },
  { name: "commitment-pursuit", expectedIntervalMinutes: 15 },
  { name: "claim-timeout", expectedIntervalMinutes: 5 },
  { name: "inbound-jobs", expectedIntervalMinutes: 5 },
  { name: "sms-queue", expectedIntervalMinutes: 5 },
  { name: "watchdog", expectedIntervalMinutes: 15 },
  // Reporting and maintenance jobs. These intervals mirror the production
  // scheduler; daily/weekly jobs receive the extra slack below.
  { name: "daily-summary", expectedIntervalMinutes: 60 },
  { name: "trial-emails", expectedIntervalMinutes: 24 * 60 },
  { name: "weekly-report", expectedIntervalMinutes: 7 * 24 * 60 },
  { name: "continuity", expectedIntervalMinutes: 30 },
  { name: "crm-writeback", expectedIntervalMinutes: 5 },
  { name: "crm-sync", expectedIntervalMinutes: 60 },
  { name: "task-escalation", expectedIntervalMinutes: 15 },
];

/**
 * Wrap a cron handler body. Records start/finish/ok/duration in cron_runs and
 * rethrows failures so the route's own error handling still applies.
 * Heartbeat write failures never break the job itself.
 */
export async function withCronHeartbeat<T>(jobName: string, fn: () => Promise<T>): Promise<T> {
  const startedAt = new Date();
  let runId: string | null = null;
  try {
    const inserted = await db
      .insert(cronRuns)
      .values({ jobName, startedAt })
      .returning({ id: cronRuns.id });
    runId = inserted[0]?.id ?? null;
  } catch (err) {
    console.warn(`[cron-heartbeat] Failed to record start for ${jobName}:`, err instanceof Error ? err.message : err);
  }

  const finish = async (ok: boolean, detail?: Record<string, unknown>) => {
    if (!runId) return;
    try {
      await db
        .update(cronRuns)
        .set({ finishedAt: new Date(), ok, durationMs: Date.now() - startedAt.getTime(), detail: detail ?? {} })
        .where(eq(cronRuns.id, runId));
    } catch (err) {
      console.warn(`[cron-heartbeat] Failed to record finish for ${jobName}:`, err instanceof Error ? err.message : err);
    }
  };

  try {
    const result = await fn();
    // Only persist plain-object results as detail — class instances
    // (NextResponse etc.) may be circular and are meaningless in jsonb.
    const detail =
      result !== null && typeof result === "object" && (result as object).constructor === Object
        ? (result as Record<string, unknown>)
        : {};
    await finish(true, detail);
    return result;
  } catch (err) {
    await finish(false, { error: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

export interface CronStaleness {
  name: string;
  expectedIntervalMinutes: number;
  lastOkAt: string | null;
  lastRunAt: string | null;
  lastOk: boolean | null;
  stale: boolean;
}

export function isCronJobStale(
  lastOkAt: Date | string | null,
  expectedIntervalMinutes: number,
  nowMs = Date.now(),
): boolean {
  if (!lastOkAt) return true;
  const windowMinutes =
    expectedIntervalMinutes >= 24 * 60
      ? expectedIntervalMinutes + 120
      : expectedIntervalMinutes * 2;
  return new Date(lastOkAt).getTime() < nowMs - windowMinutes * 60_000;
}

/** Staleness report for the watchdog + owner health surface. */
export async function getCronStaleness(): Promise<CronStaleness[]> {
  const out: CronStaleness[] = [];
  for (const job of EXPECTED_CRON_JOBS) {
    const recent = await db
      .select()
      .from(cronRuns)
      .where(eq(cronRuns.jobName, job.name))
      .orderBy(desc(cronRuns.startedAt))
      .limit(25);
    const lastRun = recent[0];
    const lastOkRun = recent.find((r) => r.ok === true);

    // A required job that has never completed successfully is not healthy.
    // Launch readiness must fail visibly instead of reporting an unscheduled
    // worker as ready forever.
    const stale = isCronJobStale(
      lastOkRun ? new Date(lastOkRun.startedAt) : null,
      job.expectedIntervalMinutes,
    );

    out.push({
      name: job.name,
      expectedIntervalMinutes: job.expectedIntervalMinutes,
      lastOkAt: lastOkRun ? new Date(lastOkRun.startedAt).toISOString() : null,
      lastRunAt: lastRun ? new Date(lastRun.startedAt).toISOString() : null,
      lastOk: lastRun ? lastRun.ok : null,
      stale,
    });
  }
  return out;
}
