import { db } from "@/lib/db";
import { notificationLogs } from "@/lib/db/schema";
import type { SkipReason } from "./preferences";

/**
 * Persist a "skipped" notification row in `notification_logs` so support can
 * later answer "why didn't I get notified?" from the database instead of
 * reproducing the conditions.
 *
 * Status is recorded as `"failed"` (we don't have a separate enum value) with
 * `skipReason` capturing the structured cause; `errorMessage` mirrors the
 * reason for human readability when querying the table directly.
 */
export async function logSkippedNotification(opts: {
  leadId?: string | null;
  brokerageId?: string | null;
  recipientUserId?: string | null;
  recipientPhone?: string | null;
  recipientEmail?: string | null;
  channel: "sms" | "email";
  purpose: string;
  skipReason: SkipReason | string;
  subject?: string | null;
  body?: string | null;
}): Promise<void> {
  try {
    await db.insert(notificationLogs).values({
      leadId: opts.leadId ?? null,
      brokerageId: opts.brokerageId ?? null,
      recipientUserId: opts.recipientUserId ?? null,
      recipientPhone: opts.recipientPhone ?? null,
      purpose: opts.purpose,
      channel: opts.channel,
      status: "failed",
      errorMessage: `skipped: ${opts.skipReason}`,
      skipReason: opts.skipReason,
      subject: opts.subject ?? null,
      body: opts.body ?? null,
    });
  } catch (err) {
    console.warn(
      "[notification-log] Failed to log skip row:",
      err instanceof Error ? err.message : err,
    );
  }
}
