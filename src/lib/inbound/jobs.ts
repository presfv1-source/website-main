import * as Sentry from "@sentry/nextjs";
import { and, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { inboundJobs } from "@/lib/db/schema";
import { sendInternalAlert } from "@/lib/email";
import { processInboundSms, type InboundSmsPayload } from "@/lib/pipeline";
import { FUB_WEBHOOK_CHANNEL } from "@/lib/integrations/fub-webhook-contract";

/**
 * Durable inbound-job layer (zero-miss contract).
 *
 * Every inbound event is persisted here BEFORE the webhook acknowledges the
 * provider. The unique message SID is the dedupe claim. Processing failures
 * are recorded, retried with backoff by the inbound-jobs cron, alerted on
 * first failure, and promoted to `dead` (+ alert) after MAX_ATTEMPTS.
 */

export const MAX_ATTEMPTS = 5;
export const STUCK_PROCESSING_MINUTES = 10;
/** Pending jobs are normally dispatched inline by the webhook; the drainer only
 *  picks up pending rows older than this (inline dispatch crashed before claiming). */
export const PENDING_PICKUP_MINUTES = 2;

export const INBOUND_JOB_CHANNELS = ["sms", "email", FUB_WEBHOOK_CHANNEL] as const;
export type InboundJobChannel = typeof INBOUND_JOB_CHANNELS[number];

export function retryBackoffMs(attempts: number): number {
  // 2min, 4min, 8min, 16min, capped at 30min.
  return Math.min(2 ** attempts * 60_000, 30 * 60_000);
}

export async function enqueueInboundJob(input: {
  channel: InboundJobChannel;
  messageSid: string;
  payload: Record<string, unknown>;
  brokerageId?: string | null;
}): Promise<{ outcome: "claimed"; jobId: string } | { outcome: "duplicate" }> {
  const inserted = await db
    .insert(inboundJobs)
    .values({
      channel: input.channel,
      messageSid: input.messageSid,
      payload: input.payload,
      status: "pending",
      brokerageId: input.brokerageId ?? null,
    })
    .onConflictDoNothing({ target: inboundJobs.messageSid })
    .returning({ id: inboundJobs.id });
  if (inserted.length === 0) return { outcome: "duplicate" };
  return { outcome: "claimed", jobId: inserted[0].id };
}

/** Atomic claim — exactly one runner (inline dispatch or cron drainer) wins. */
async function claimJobForProcessing(jobId: string) {
  const claimed = await db
    .update(inboundJobs)
    .set({ status: "processing", processingStartedAt: new Date() })
    .where(and(eq(inboundJobs.id, jobId), inArray(inboundJobs.status, ["pending", "failed"])))
    .returning();
  return claimed[0] ?? null;
}

async function completeJob(jobId: string, patch?: { brokerageId?: string | null; leadId?: string | null }) {
  await db
    .update(inboundJobs)
    .set({
      status: "completed",
      completedAt: new Date(),
      lastError: null,
      ...(patch?.brokerageId ? { brokerageId: patch.brokerageId } : {}),
      ...(patch?.leadId ? { leadId: patch.leadId } : {}),
    })
    .where(eq(inboundJobs.id, jobId));
}

async function failJob(job: { id: string; messageSid: string; channel: string; attempts: number }, err: unknown) {
  const attempts = job.attempts + 1;
  const message = err instanceof Error ? err.message : String(err);
  const isDead = attempts >= MAX_ATTEMPTS;

  Sentry.captureException(err instanceof Error ? err : new Error(message), {
    tags: { area: "inbound-jobs", channel: job.channel },
    extra: { jobId: job.id, messageSid: job.messageSid, attempts },
  });

  await db
    .update(inboundJobs)
    .set({
      status: isDead ? "dead" : "failed",
      attempts,
      lastError: message.slice(0, 2000),
      nextAttemptAt: isDead ? null : new Date(Date.now() + retryBackoffMs(attempts)),
    })
    .where(eq(inboundJobs.id, job.id));

  // Alert a human on the FIRST failure (something is wrong right now) and on
  // death (a lead's message is about to be permanently unhandled).
  if (attempts === 1 || isDead) {
    await sendInternalAlert(
      isDead
        ? `Inbound ${job.channel} PERMANENTLY FAILED after ${attempts} attempts`
        : `Inbound ${job.channel} processing failed (attempt 1 — retrying)`,
      `Job ${job.id}\nProvider id: ${job.messageSid}\nError: ${message}\n\n` +
        (isDead
          ? "This inbound message will NOT be retried again. Open the owner inbound-health panel to retry it manually."
          : `Automatic retry in ~${Math.round(retryBackoffMs(attempts) / 60000)} min.`),
      { immediate: true },
    ).catch((alertErr) =>
      console.error("[inbound-jobs] Failed to send failure alert:", alertErr instanceof Error ? alertErr.message : alertErr),
    );
  }
}

/**
 * Run one inbound job end-to-end: claim → dispatch by channel → complete/fail.
 * Safe to call concurrently for the same job — the atomic claim ensures a
 * single winner. Returns the terminal outcome for observability.
 */
export async function runInboundJob(jobId: string): Promise<"completed" | "failed" | "skipped"> {
  const job = await claimJobForProcessing(jobId);
  if (!job) return "skipped"; // already processing/completed elsewhere

  try {
    if (job.channel === "sms") {
      const result = await processInboundSms(job.payload as unknown as InboundSmsPayload);
      await completeJob(job.id, {
        brokerageId: (result as { brokerageId?: string })?.brokerageId ?? null,
        leadId: (result as { leadId?: string })?.leadId ?? null,
      });
    } else if (job.channel === "email") {
      const { processInboundEmailJob } = await import("@/lib/email-intake/adapter");
      const result = await processInboundEmailJob(job.payload as unknown as Parameters<typeof processInboundEmailJob>[0]);
      await completeJob(job.id, {
        brokerageId: result.brokerageId,
        leadId: result.leadId,
      });
    } else if (job.channel === FUB_WEBHOOK_CHANNEL) {
      const { processFubWebhookInboxPayload } = await import("@/lib/integrations/fub-webhook-inbox");
      const result = await processFubWebhookInboxPayload(
        job.payload as unknown as Parameters<typeof processFubWebhookInboxPayload>[0],
      );
      await completeJob(job.id, { brokerageId: result.brokerageId });
    } else {
      throw new Error(`Unknown inbound job channel "${job.channel}"`);
    }
    return "completed";
  } catch (err) {
    await failJob(job, err);
    return "failed";
  }
}

/**
 * Cron drainer body:
 *  1. Requeue `processing` rows stuck longer than STUCK_PROCESSING_MINUTES
 *     (their runner crashed) back to `failed` so they become retryable.
 *  2. Run `failed` rows whose backoff is due and `pending` rows old enough
 *     that their inline dispatch clearly never ran.
 */
export async function drainInboundJobs(limit = 25): Promise<{
  requeuedStuck: number;
  processed: number;
  completed: number;
  failed: number;
}> {
  const now = new Date();
  const stuckCutoff = new Date(now.getTime() - STUCK_PROCESSING_MINUTES * 60_000);
  const pendingCutoff = new Date(now.getTime() - PENDING_PICKUP_MINUTES * 60_000);

  const requeued = await db
    .update(inboundJobs)
    .set({ status: "failed", lastError: "stuck_processing_requeued", nextAttemptAt: now })
    .where(
      and(
        inArray(inboundJobs.channel, INBOUND_JOB_CHANNELS),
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
        inArray(inboundJobs.channel, INBOUND_JOB_CHANNELS),
        or(
          and(
            eq(inboundJobs.status, "failed"),
            lt(sql`coalesce(${inboundJobs.attempts}, 0)`, MAX_ATTEMPTS),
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
  for (const row of due) {
    const outcome = await runInboundJob(row.id);
    if (outcome === "completed") completed++;
    else if (outcome === "failed") failed++;
  }

  return { requeuedStuck: requeued.length, processed: due.length, completed, failed };
}

/** Snapshot for the owner health report / watchdog. */
export async function getInboundJobBacklog(): Promise<{ pending: number; failed: number; dead: number; processing: number }> {
  const rows = await db
    .select({ status: inboundJobs.status, count: sql<number>`count(*)::int` })
    .from(inboundJobs)
    .where(
      and(
        inArray(inboundJobs.channel, INBOUND_JOB_CHANNELS),
        inArray(inboundJobs.status, ["pending", "failed", "dead", "processing"]),
      ),
    )
    .groupBy(inboundJobs.status);
  const out = { pending: 0, failed: 0, dead: 0, processing: 0 };
  for (const r of rows) out[r.status as keyof typeof out] = r.count;
  return out;
}
