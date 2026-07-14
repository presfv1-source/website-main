import { db } from "@/lib/db";
import { leads, brokerages } from "@/lib/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { appendFirstMessageSuffix } from "@/lib/sms/first-message-suffix";

/**
 * Centralized first-message disclosure applied at the FINAL send layer.
 *
 * Why here (and not per-caller):
 *   Every lead-facing outbound path used to be responsible for appending the
 *   identity + STOP disclosure to the first message. Any caller that forgot
 *   would silently ship a non-compliant first text. Applying it inside the
 *   shared `sendSms` send layer means the disclosure is guaranteed regardless
 *   of which path produced the message.
 *
 * Atomicity:
 *   `firstMessageSentAt` is claimed with a conditional UPDATE
 *   (`WHERE first_message_sent_at IS NULL`). Only the claim that flips the
 *   column appends the suffix, so concurrent sends can never double-disclose.
 *   The claim happens just before the provider call; if the send then fails the
 *   caller path rolls the claim back via `rollbackFirstMessageClaim` so the next
 *   attempt re-discloses.
 */
export interface FirstMessageDisclosureResult {
  body: string;
  /** True when this call claimed the first-message slot and appended the suffix. */
  claimedFirst: boolean;
}

export async function applyFirstMessageDisclosure(opts: {
  leadId: string;
  body: string;
}): Promise<FirstMessageDisclosureResult> {
  try {
    const [lead] = await db
      .select({
        id: leads.id,
        brokerageId: leads.brokerageId,
        firstMessageSentAt: leads.firstMessageSentAt,
      })
      .from(leads)
      .where(eq(leads.id, opts.leadId))
      .limit(1);

    if (!lead || lead.firstMessageSentAt) {
      return { body: opts.body, claimedFirst: false };
    }

    let brokerageName = "our team";
    if (lead.brokerageId) {
      const [brokerage] = await db
        .select({ name: brokerages.name })
        .from(brokerages)
        .where(eq(brokerages.id, lead.brokerageId))
        .limit(1);
      if (brokerage?.name) brokerageName = brokerage.name;
    }

    // Atomic claim: only the writer that flips NULL → now() owns the first
    // message and appends the disclosure.
    const claimed = await db
      .update(leads)
      .set({ firstMessageSentAt: new Date(), updatedAt: new Date() })
      .where(and(eq(leads.id, opts.leadId), isNull(leads.firstMessageSentAt)))
      .returning({ id: leads.id });

    if (claimed.length === 0) {
      // Another concurrent send claimed it first — do not double-disclose.
      return { body: opts.body, claimedFirst: false };
    }

    const withSuffix = appendFirstMessageSuffix(opts.body, brokerageName, null);
    return { body: withSuffix, claimedFirst: true };
  } catch (err) {
    // Compliance fails closed: if bookkeeping is unavailable, still append a
    // generic disclosure. This can produce a duplicate disclosure in a rare
    // database-failure race, which is safer than sending an undisclosed first
    // message. Do not claim the slot because the database update did not land.
    console.warn(
      `[first-message-disclosure] lookup/claim failed for lead ${opts.leadId}:`,
      err instanceof Error ? err.message : err,
    );
    return {
      body: appendFirstMessageSuffix(opts.body, "our team", null),
      claimedFirst: false,
    };
  }
}

/**
 * Roll back a first-message claim when the provider send fails after we already
 * flipped `firstMessageSentAt`, so the next attempt re-discloses. Best-effort.
 */
export async function rollbackFirstMessageClaim(leadId: string): Promise<void> {
  try {
    await db
      .update(leads)
      .set({ firstMessageSentAt: null, updatedAt: new Date() })
      .where(eq(leads.id, leadId));
  } catch (err) {
    console.warn(
      `[first-message-disclosure] rollback failed for lead ${leadId}:`,
      err instanceof Error ? err.message : err,
    );
  }
}

// `sql` is intentionally imported for parity with other db modules that may
// extend this file; referenced here to avoid an unused-import lint error.
void sql;
