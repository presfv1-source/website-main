import { createHash } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { and, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { inboundJobs } from "@/lib/db/schema";

/**
 * CRM write-backs reuse the existing durable-jobs storage instead of adding a
 * second, nearly identical queue table. The channel discriminator keeps these
 * rows out of inbound-message health and lets the CRM drainer own them.
 */
export const CRM_WRITEBACK_CHANNEL = "crm_writeback";
export const CRM_WRITEBACK_MAX_ATTEMPTS = 5;
export const CRM_WRITEBACK_STUCK_MINUTES = 10;
export const CRM_WRITEBACK_PENDING_PICKUP_MINUTES = 2;

export type CrmWritebackPayload = {
  version: 2;
  leadId: string;
  brokerageId: string;
  /** Immutable destination fence captured before the job is persisted. */
  connectionId: string;
  provider: string;
  accountId: string | null;
  label: "lead_export" | "qualification_summary" | "manual_note" | "transcript" | "appointment" | "status_transition";
  sourceVersion: string;
  operation:
    | { kind: "note"; note: string }
    | { kind: "appointment"; startIso: string; endIso: string; description: string }
    | { kind: "status"; stage: string }
    | {
        kind: "lead";
        targetStage: string;
        data: {
          firstName?: string;
          lastName?: string;
          email?: string;
          phone?: string;
          tags?: string[];
          source?: string;
          notes?: string;
          propertyAddress?: string;
          budget?: string;
        };
      };
};

export type CrmWritebackQueueResult = {
  attempted: true;
  success: boolean;
  queued: boolean;
  jobId: string;
  error?: string;
};

export function crmWritebackRetryBackoffMs(attempts: number): number {
  return Math.min(2 ** attempts * 60_000, 30 * 60_000);
}

/** Stable across a repeated application request, but changes when its payload does. */
export function crmWritebackIdempotencyKey(payload: CrmWritebackPayload): string {
  const digest = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  return `crm-writeback:${digest}`;
}

async function findJobByKey(messageSid: string) {
  const [row] = await db
    .select()
    .from(inboundJobs)
    .where(and(eq(inboundJobs.channel, CRM_WRITEBACK_CHANNEL), eq(inboundJobs.messageSid, messageSid)))
    .limit(1);
  return row ?? null;
}

async function claimCrmWritebackJob(jobId: string) {
  const now = new Date();
  const [claimed] = await db
    .update(inboundJobs)
    .set({ status: "processing", processingStartedAt: now })
    .where(
      and(
        eq(inboundJobs.id, jobId),
        eq(inboundJobs.channel, CRM_WRITEBACK_CHANNEL),
        or(
          eq(inboundJobs.status, "pending"),
          and(
            eq(inboundJobs.status, "failed"),
            or(isNull(inboundJobs.nextAttemptAt), lte(inboundJobs.nextAttemptAt, now)),
          ),
        ),
      ),
    )
    .returning();
  return claimed ?? null;
}

async function completeCrmWritebackJob(jobId: string, processingStartedAt: Date) {
  const completed = await db
    .update(inboundJobs)
    .set({
      status: "completed",
      completedAt: new Date(),
      processingStartedAt: null,
      nextAttemptAt: null,
      lastError: null,
    })
    .where(
      and(
        eq(inboundJobs.id, jobId),
        eq(inboundJobs.channel, CRM_WRITEBACK_CHANNEL),
        eq(inboundJobs.status, "processing"),
        eq(inboundJobs.processingStartedAt, processingStartedAt),
      ),
    )
    .returning({ id: inboundJobs.id });
  return completed.length > 0;
}

async function failCrmWritebackJob(
  job: {
    id: string;
    attempts: number;
    leadId: string | null;
    brokerageId: string | null;
    processingStartedAt: Date | null;
  },
  err: unknown,
) {
  const attempts = job.attempts + 1;
  const isDead = attempts >= CRM_WRITEBACK_MAX_ATTEMPTS;
  const message = err instanceof Error ? err.message : String(err);

  Sentry.captureException(err instanceof Error ? err : new Error(message), {
    tags: { area: "crm-writeback", durable: "true" },
    extra: { jobId: job.id, leadId: job.leadId, brokerageId: job.brokerageId, attempts },
  });

  if (!job.processingStartedAt) return { isDead: false, message, stale: true };

  const failed = await db
    .update(inboundJobs)
    .set({
      status: isDead ? "dead" : "failed",
      attempts,
      processingStartedAt: null,
      lastError: message.slice(0, 2000),
      nextAttemptAt: isDead ? null : new Date(Date.now() + crmWritebackRetryBackoffMs(attempts)),
    })
    .where(
      and(
        eq(inboundJobs.id, job.id),
        eq(inboundJobs.channel, CRM_WRITEBACK_CHANNEL),
        eq(inboundJobs.status, "processing"),
        eq(inboundJobs.processingStartedAt, job.processingStartedAt),
      ),
    )
    .returning({ id: inboundJobs.id });

  return { isDead, message, stale: failed.length === 0 };
}

/**
 * Atomic claim + execute. A second runner sees `processing`/`completed` and
 * cannot call the provider. Provider failures remain persisted for cron retry.
 */
export async function runCrmWritebackJob(
  jobId: string,
): Promise<{ outcome: "completed" | "failed" | "dead" | "skipped"; error?: string }> {
  const job = await claimCrmWritebackJob(jobId);
  if (!job) return { outcome: "skipped" };

  try {
    const { executeCrmWritebackPayload } = await import("./crm-writeback");
    await executeCrmWritebackPayload(job.payload as CrmWritebackPayload);
    if (!job.processingStartedAt) return { outcome: "skipped" };
    const completed = await completeCrmWritebackJob(job.id, job.processingStartedAt);
    return { outcome: completed ? "completed" : "skipped" };
  } catch (err) {
    const failure = await failCrmWritebackJob(job, err);
    if (failure.stale) return { outcome: "skipped", error: failure.message };
    return { outcome: failure.isDead ? "dead" : "failed", error: failure.message };
  }
}

/** Persist before attempting the provider; duplicate application calls converge on one job. */
export async function enqueueAndRunCrmWritebackJob(
  payload: CrmWritebackPayload,
): Promise<CrmWritebackQueueResult> {
  const messageSid = crmWritebackIdempotencyKey(payload);
  const inserted = await db
    .insert(inboundJobs)
    .values({
      channel: CRM_WRITEBACK_CHANNEL,
      messageSid,
      payload,
      status: "pending",
      brokerageId: payload.brokerageId,
      leadId: payload.leadId,
    })
    .onConflictDoNothing({ target: inboundJobs.messageSid })
    .returning({ id: inboundJobs.id });

  const job = inserted[0]?.id ? { id: inserted[0].id, status: "pending", lastError: null } : await findJobByKey(messageSid);
  if (!job) throw new Error("CRM write-back job could not be persisted or recovered");

  if (job.status === "completed") {
    return { attempted: true, success: true, queued: false, jobId: job.id };
  }
  if (job.status === "dead") {
    return {
      attempted: true,
      success: false,
      queued: false,
      jobId: job.id,
      error: job.lastError ?? "CRM write-back permanently failed",
    };
  }

  const result = await runCrmWritebackJob(job.id);
  if (result.outcome === "completed") {
    return { attempted: true, success: true, queued: false, jobId: job.id };
  }

  // `skipped` means another runner owns it or backoff is not due. Either way,
  // the durable row is the source of truth and the cron will finish the work.
  return {
    attempted: true,
    success: false,
    queued: result.outcome !== "dead",
    jobId: job.id,
    error: result.error ?? job.lastError ?? "queued_for_retry",
  };
}

/** Reclaim crashed work and drain due CRM failures without touching inbound jobs. */
export async function drainCrmWritebackJobs(limit = 25): Promise<{
  requeuedStuck: number;
  processed: number;
  completed: number;
  failed: number;
  dead: number;
}> {
  const now = new Date();
  const stuckCutoff = new Date(now.getTime() - CRM_WRITEBACK_STUCK_MINUTES * 60_000);
  const pendingCutoff = new Date(now.getTime() - CRM_WRITEBACK_PENDING_PICKUP_MINUTES * 60_000);

  const requeued = await db
    .update(inboundJobs)
    .set({ status: "failed", processingStartedAt: null, lastError: "stuck_processing_requeued", nextAttemptAt: now })
    .where(
      and(
        eq(inboundJobs.channel, CRM_WRITEBACK_CHANNEL),
        eq(inboundJobs.status, "processing"),
        lt(inboundJobs.processingStartedAt, stuckCutoff),
      ),
    )
    .returning({ id: inboundJobs.id });

  const due = await db
    .select({ id: inboundJobs.id })
    .from(inboundJobs)
    .where(
      and(
        eq(inboundJobs.channel, CRM_WRITEBACK_CHANNEL),
        or(
          and(
            eq(inboundJobs.status, "failed"),
            lt(sql`coalesce(${inboundJobs.attempts}, 0)`, CRM_WRITEBACK_MAX_ATTEMPTS),
            or(isNull(inboundJobs.nextAttemptAt), lte(inboundJobs.nextAttemptAt, now)),
          ),
          and(eq(inboundJobs.status, "pending"), lt(inboundJobs.createdAt, pendingCutoff)),
        ),
      ),
    )
    .orderBy(inboundJobs.createdAt)
    .limit(limit);

  let completed = 0;
  let failed = 0;
  let dead = 0;
  for (const row of due) {
    const result = await runCrmWritebackJob(row.id);
    if (result.outcome === "completed") completed++;
    else if (result.outcome === "failed") failed++;
    else if (result.outcome === "dead") dead++;
  }

  return { requeuedStuck: requeued.length, processed: due.length, completed, failed, dead };
}

export async function getCrmWritebackBacklog(brokerageId?: string): Promise<{
  pending: number;
  processing: number;
  failed: number;
  dead: number;
}> {
  const rows = await db
    .select({ status: inboundJobs.status, count: sql<number>`count(*)::int` })
    .from(inboundJobs)
    .where(
      and(
        eq(inboundJobs.channel, CRM_WRITEBACK_CHANNEL),
        ...(brokerageId ? [eq(inboundJobs.brokerageId, brokerageId)] : []),
        inArray(inboundJobs.status, ["pending", "processing", "failed", "dead"]),
      ),
    )
    .groupBy(inboundJobs.status);
  const out = { pending: 0, processing: 0, failed: 0, dead: 0 };
  for (const row of rows) out[row.status as keyof typeof out] = row.count;
  return out;
}

/** Broker-scoped recovery action after credentials/provider health are restored. */
export async function retryDeadCrmWritebacks(brokerageId: string): Promise<number> {
  const retried = await db
    .update(inboundJobs)
    .set({
      status: "failed",
      attempts: 0,
      nextAttemptAt: new Date(),
      processingStartedAt: null,
      lastError: null,
    })
    .where(
      and(
        eq(inboundJobs.channel, CRM_WRITEBACK_CHANNEL),
        eq(inboundJobs.brokerageId, brokerageId),
        eq(inboundJobs.status, "dead"),
      ),
    )
    .returning({ id: inboundJobs.id });
  return retried.length;
}
