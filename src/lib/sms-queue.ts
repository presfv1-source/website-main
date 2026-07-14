import { db } from "./db";
import { smsQueue, leads, brokerages } from "./db/schema";
import { eq, and, lte, inArray, sql, gte } from "drizzle-orm";
import { sendSms } from "./twilio";
import { canSendOutbound } from "./sms/can-send-outbound";

interface EnqueueSmsInput {
  brokerageId: string;
  leadId?: string;
  toNumber: string;
  fromNumber: string;
  body: string;
}

export async function enqueueSms({
  brokerageId,
  leadId,
  toNumber,
  fromNumber,
  body,
}: EnqueueSmsInput) {
  const [row] = await db
    .insert(smsQueue)
    .values({
      brokerageId,
      leadId: leadId ?? null,
      toNumber,
      fromNumber,
      body,
      status: "pending",
      nextRetryAt: new Date(),
    })
    .returning();
  return row;
}

export interface SendSmsWithRetryResult {
  queued: boolean;
  sid?: string;
  body?: string;
  /**
   * Explicit outcome so callers can record honest delivery state:
   *  - "sent"         → accepted by Twilio (has a sid)
   *  - "blocked"      → compliance gate refused (see `reason`)
   *  - "queued_retry" → immediate send failed; enqueued for background retry
   *  - "failed"       → provider refused with no retry (e.g. not configured)
   */
  status: "sent" | "blocked" | "queued_retry" | "failed";
  blocked?: boolean;
  reason?: string;
}

export async function sendSmsWithRetry({
  to,
  body,
  from,
  messagingServiceSid,
  brokerageId,
  leadId,
}: {
  to: string;
  body: string;
  from: string;
  messagingServiceSid?: string | null;
  brokerageId: string;
  leadId?: string;
}): Promise<SendSmsWithRetryResult> {
  // Compliance gate: every lead-bound send must pass canSendOutbound. Sends
  // without a leadId are infrastructure messages (owner/agent notifications,
  // verification codes, etc.) and are intentionally NOT gated here — those
  // paths have their own auth/policy upstream.
  let isTestLead = false;
  let allowRealNumberForTestLead = false;
  if (leadId) {
    const gate = await canSendOutbound({
      leadId,
      brokerageId,
      sendingNumber: from,
      channel: "sms",
    });
    if (!gate.allowed) {
      console.warn(
        `[sms-queue] Blocked by canSendOutbound: lead=${leadId} reason=${gate.reason}${gate.detail ? ` detail=${gate.detail}` : ""}`,
      );
      return { queued: false, sid: undefined, body: undefined, status: "blocked", blocked: true, reason: gate.reason };
    }
    // Task #115: look up isTest flag + brokerage override — fail-closed.
    // If the lead is not found, block the send unconditionally.
    const [[leadRow], [brokerageRow]] = await Promise.all([
      db.select({ isTest: leads.isTest }).from(leads).where(eq(leads.id, leadId)).limit(1),
      db.select({ sendTestTrafficToRealNumbers: brokerages.sendTestTrafficToRealNumbers }).from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1),
    ]);
    if (!leadRow) {
      console.warn(`[sms-queue] sendSmsWithRetry: lead ${leadId} not found — blocking send`);
      return { queued: false, sid: undefined, body: undefined, status: "blocked", blocked: true, reason: "lead_not_found" };
    }
    isTestLead = leadRow.isTest ?? false;
    allowRealNumberForTestLead = brokerageRow?.sendTestTrafficToRealNumbers ?? false;
  }
  try {
    const statusCallbackUrl = process.env.NEXT_PUBLIC_APP_URL
      ? `${process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/twilio/status`
      : undefined;
    const result = await sendSms({ to, body, from, messagingServiceSid, statusCallbackUrl, isTestLead, allowRealNumberForTestLead, leadId });
    // A queued=false result without a sid means the sender refused the send
    // (provider not configured, opt-out backstop, test-lead guard) WITHOUT
    // throwing. Surface it as an explicit failure so callers never record it
    // as a clean "sent".
    if (!result.queued || !result.sid) {
      const reason = isTestLead && !allowRealNumberForTestLead
        ? "test_lead_real_number_blocked"
        : "provider_refused";
      return { queued: false, sid: undefined, body: result.body, status: "failed", reason };
    }
    return { ...result, status: "sent" };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`[sms-queue] Immediate send failed, enqueueing for retry:`, reason);
    await enqueueSms({
      brokerageId,
      leadId,
      toNumber: to,
      fromNumber: from,
      body,
    });
    return { queued: false, sid: undefined, status: "queued_retry", reason };
  }
}

function getRetryDelay(retryCount: number): number {
  switch (retryCount) {
    case 1:
      return 30_000;
    case 2:
      return 60_000;
    case 3:
      return 300_000;
    default:
      return 300_000;
  }
}

/**
 * Queue ownership is stored entirely in Postgres so overlapping cron/serverless
 * invocations cannot send the same row. `nextRetryAt` doubles as the lease
 * expiry while status is `processing`; no process-local lock is involved.
 *
 * The lease is deliberately longer than the cron route's 60-second execution
 * budget. A killed invocation is recovered by a later drainer, while a normal
 * overlapping invocation sees `processing` and cannot claim the row.
 */
export const SMS_QUEUE_LEASE_MS = 10 * 60_000;

async function recoverExpiredSmsLeases(now: Date): Promise<number> {
  const recovered = await db
    .update(smsQueue)
    .set({
      status: "retry",
      nextRetryAt: now,
      errorMessage: "processing_lease_expired",
      updatedAt: now,
    })
    .where(
      and(
        eq(smsQueue.status, "processing"),
        lte(smsQueue.nextRetryAt, now),
      ),
    )
    .returning({ id: smsQueue.id });
  return recovered.length;
}

/** Atomic compare-and-set claim. Exactly one runner receives the row. */
async function claimSmsForRetry(itemId: string, now: Date) {
  const leaseUntil = new Date(now.getTime() + SMS_QUEUE_LEASE_MS);
  const claimed = await db
    .update(smsQueue)
    .set({
      status: "processing",
      nextRetryAt: leaseUntil,
      updatedAt: now,
    })
    .where(
      and(
        eq(smsQueue.id, itemId),
        inArray(smsQueue.status, ["pending", "retry"]),
        lte(smsQueue.nextRetryAt, now),
      ),
    )
    .returning();
  if (!claimed[0]) return null;
  // The claim writes this value in the same statement, but keep the explicit
  // fallback so the ownership type remains non-null even with a permissive DB
  // column definition.
  return { ...claimed[0], nextRetryAt: claimed[0].nextRetryAt ?? leaseUntil };
}

/**
 * Fence terminal writes to the lease held by this invocation. This prevents a
 * stale worker from overwriting a row after its lease was recovered and claimed
 * by a newer invocation.
 */
function ownedSmsLease(
  item: typeof smsQueue.$inferSelect & { nextRetryAt: Date },
) {
  return and(
    eq(smsQueue.id, item.id),
    eq(smsQueue.status, "processing"),
    eq(smsQueue.nextRetryAt, item.nextRetryAt),
  );
}

export async function processRetryQueue() {
  const now = new Date();

  const recovered = await recoverExpiredSmsLeases(now);
  if (recovered > 0) {
    console.warn(`[sms-queue] Recovered ${recovered} expired processing lease(s)`);
  }

  // This select is only a bounded candidate scan. Ownership is established by
  // claimSmsForRetry's conditional UPDATE ... RETURNING immediately before any
  // compliance lookup or provider call.
  const candidates = await db
    .select()
    .from(smsQueue)
    .where(
      and(
        inArray(smsQueue.status, ["pending", "retry"]),
        lte(smsQueue.nextRetryAt, now),
      ),
    )
    .limit(50);

  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  const statusCallbackUrl = process.env.NEXT_PUBLIC_APP_URL
    ? `${process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/twilio/status`
    : undefined;

  for (const candidate of candidates) {
    const item = await claimSmsForRetry(candidate.id, now);
    if (!item) continue;
    processed++;
    let isTestLead = false;
    let allowRealNumberForTestLead = false;
    try {
      // Re-check the compliance gate at retry time. Lead state (opt-outs,
      // consent revocation, messaging pause, quiet hours) may have changed
      // between enqueue and now; we must NOT send if the gate now blocks.
      if (item.leadId && item.brokerageId) {
        const gate = await canSendOutbound({
          leadId: item.leadId,
          brokerageId: item.brokerageId,
          sendingNumber: item.fromNumber,
          channel: "sms",
        });
        if (!gate.allowed) {
          if (gate.reason === "messaging_paused") {
            // A deliberate pilot pause is a reversible hold, not a delivery
            // failure. Keep the existing retry count and re-check the complete
            // consent/opt-out gate after the brokerage resumes.
            await db
              .update(smsQueue)
              .set({
                status: "retry",
                nextRetryAt: new Date(Date.now() + 5 * 60_000),
                errorMessage: "held:messaging_paused",
                updatedAt: new Date(),
              })
              .where(ownedSmsLease(item));
            console.info(`[sms-queue] Holding retry while brokerage messaging is paused: item=${item.id}`);
            continue;
          }
          await db
            .update(smsQueue)
            .set({
              status: "failed",
              errorMessage: `gate_blocked:${gate.reason}`,
              updatedAt: new Date(),
            })
            .where(ownedSmsLease(item));
          failed++;
          console.warn(
            `[sms-queue] Retry blocked by canSendOutbound: lead=${item.leadId} reason=${gate.reason}`,
          );
          continue;
        }

        // Task #115: look up isTest flag at retry time — fail-closed.
        const [[leadRow], [brokerageRow]] = await Promise.all([
          db.select({ isTest: leads.isTest }).from(leads).where(eq(leads.id, item.leadId)).limit(1),
          db.select({ sendTestTrafficToRealNumbers: brokerages.sendTestTrafficToRealNumbers }).from(brokerages).where(eq(brokerages.id, item.brokerageId)).limit(1),
        ]);
        if (!leadRow) {
          await db
            .update(smsQueue)
            .set({ status: "failed", errorMessage: "lead_not_found", updatedAt: new Date() })
            .where(ownedSmsLease(item));
          failed++;
          console.warn(`[sms-queue] Retry blocked: lead ${item.leadId} not found`);
          continue;
        }
        isTestLead = leadRow.isTest ?? false;
        allowRealNumberForTestLead = brokerageRow?.sendTestTrafficToRealNumbers ?? false;
      }

      const result = await sendSms({
        to: item.toNumber,
        body: item.body,
        from: item.fromNumber,
        statusCallbackUrl,
        isTestLead,
        allowRealNumberForTestLead,
        leadId: item.leadId ?? undefined,
      });

      // A queued=false result without a sid means the send was refused (e.g.,
      // test-lead guard) or the Twilio provider is not configured. Never mark
      // those as "sent" — mark them "failed" with an explicit reason.
      if (!result.queued || !result.sid) {
        const refusalReason = isTestLead && !allowRealNumberForTestLead
          ? "test_lead_real_number_blocked"
          : "provider_refused";
        await db
          .update(smsQueue)
          .set({ status: "failed", errorMessage: refusalReason, updatedAt: new Date() })
          .where(ownedSmsLease(item));
        failed++;
        console.warn(
          `[sms-queue] Retry item ${item.id} refused by sender: reason=${refusalReason}`,
        );
        continue;
      }

      await db
        .update(smsQueue)
        .set({
          status: "sent",
          twilioSid: result.sid,
          updatedAt: new Date(),
        })
        .where(ownedSmsLease(item));

      succeeded++;
    } catch (err) {
      const newRetryCount = item.retryCount + 1;
      const errorMsg = err instanceof Error ? err.message : String(err);

      if (newRetryCount >= item.maxRetries) {
        await db
          .update(smsQueue)
          .set({
            status: "failed",
            retryCount: newRetryCount,
            errorMessage: errorMsg,
            updatedAt: new Date(),
          })
          .where(ownedSmsLease(item));
        failed++;
      } else {
        const nextRetry = new Date(Date.now() + getRetryDelay(newRetryCount));
        await db
          .update(smsQueue)
          .set({
            status: "retry",
            retryCount: newRetryCount,
            nextRetryAt: nextRetry,
            errorMessage: errorMsg,
            updatedAt: new Date(),
          })
          .where(ownedSmsLease(item));
      }
    }
  }

  console.info(
    `[sms-queue] Processed ${processed} items: ${succeeded} sent, ${failed} failed`,
  );
  return { processed, succeeded, failed };
}

export async function getQueueStats(brokerageId: string) {
  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const rows = await db
    .select({
      status: smsQueue.status,
      count: sql<number>`count(*)::int`,
    })
    .from(smsQueue)
    .where(
      and(
        eq(smsQueue.brokerageId, brokerageId),
        gte(smsQueue.createdAt, twentyFourHoursAgo),
      ),
    )
    .groupBy(smsQueue.status);

  const stats: Record<string, number> = {
    pending: 0,
    retry: 0,
    failed: 0,
    sent: 0,
  };

  for (const row of rows) {
    stats[row.status] = row.count;
  }

  return stats;
}
