import { db } from "@/lib/db";
import { cronRuns } from "@/lib/db/schema";
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { PRODUCTION_CRON_JOBS } from "@/lib/cron-manifest";

/**
 * Cron heartbeat: every scheduled job records a cron_runs row per run so the
 * watchdog (and the owner health report) can detect a job that silently
 * stopped running. Previously a dead cron was invisible in-app.
 *
 * Registry note: expectedIntervalMinutes mirrors vercel.json /
 * REPLIT_CRON_SETUP.md. When a schedule changes there, update it here too —
 * the watchdog alerts at 2× the expected interval.
 */
export const EXPECTED_CRON_JOBS: { name: string; expectedIntervalMinutes: number }[] =
  PRODUCTION_CRON_JOBS.map(({ name, expectedIntervalMinutes }) => ({
    name,
    expectedIntervalMinutes,
  }));

const CRON_LEASE_MINUTES = 10;

export interface CronOverlapSkipped {
  skipped: true;
  reason: "already_running";
}

export function isCronOverlapSkipped(value: unknown): value is CronOverlapSkipped {
  return !!value && typeof value === "object" && (value as CronOverlapSkipped).skipped === true;
}

/**
 * Wrap a cron handler body. Records start/finish/ok/duration in cron_runs and
 * rethrows failures so the route's own error handling still applies. Lease
 * acquisition is fail-closed: if runtime evidence cannot be persisted, the job
 * does not run concurrently without protection.
 */
export async function withCronHeartbeat<T>(
  jobName: string,
  fn: () => Promise<T>,
): Promise<T | CronOverlapSkipped> {
  const startedAt = new Date();
  const leaseCutoff = new Date(startedAt.getTime() - CRON_LEASE_MINUTES * 60_000);

  // A short transaction-level advisory lock serializes only lease acquisition.
  // The job itself runs after that transaction releases its connection, so a
  // burst of different jobs cannot exhaust the pool while holding long locks.
  const runId = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(120344, hashtext(${jobName}))`);

    const [active] = await tx
      .select({ id: cronRuns.id })
      .from(cronRuns)
      .where(
        and(
          eq(cronRuns.jobName, jobName),
          isNull(cronRuns.finishedAt),
          sql`${cronRuns.startedAt} >= ${leaseCutoff}`,
        ),
      )
      .orderBy(desc(cronRuns.startedAt))
      .limit(1);
    if (active) return null;

    // A process killed before finish leaves an unfinished heartbeat. Close it
    // visibly, then acquire a fresh lease so the next schedule can recover.
    await tx
      .update(cronRuns)
      .set({
        finishedAt: startedAt,
        ok: false,
        detail: { error: "lease_expired_recovered" },
      })
      .where(
        and(
          eq(cronRuns.jobName, jobName),
          isNull(cronRuns.finishedAt),
          lt(cronRuns.startedAt, leaseCutoff),
        ),
      );

    const inserted = await tx
      .insert(cronRuns)
      .values({ jobName, startedAt })
      .returning({ id: cronRuns.id });
    return inserted[0]?.id ?? null;
  });

  if (!runId) {
    console.info(`[cron-heartbeat] Skipping overlapping run for ${jobName}`);
    return { skipped: true, reason: "already_running" };
  }

  const finish = async (ok: boolean, detail?: Record<string, unknown>) => {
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
