/**
 * Idempotent dispatcher for agent-facing SMS templates (Task #176).
 *
 * Uses an **atomic claim** on the `leads` row to prevent duplicate sends
 * under concurrent webhook retries. The conditional `UPDATE … RETURNING`
 * either wins the claim (and we send) or returns no rows (and we skip).
 * This collapses three race conditions into one statement:
 *
 *   1. Same template + same agent within 60s → drop the second send.
 *   2. `agentCommitmentLocked` already landed → suppress a later
 *      `agentLeadRouted` for the same agent (covers "routed + committed
 *      in the same flow" — only the commit notification should fire).
 *   3. Two workers racing the same send → only one wins the UPDATE.
 *
 * Stamps `lastAgentSmsTemplate` / `lastAgentSmsAt` /
 * `lastAgentSmsRecipientId` on the lead row. Email + in-app notifications
 * are intentionally not routed through this helper — only outbound SMS to
 * agents needs the new template + dedupe.
 */

import { db } from "@/lib/db";
import { leads } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";

import {
  sendNotificationSms,
  type NotificationSmsPurpose,
} from "./sms-delivery-log";
import type { AgentSmsTemplate } from "./agent-sms-templates";

const DEDUPE_WINDOW_MS = 60_000;

const PURPOSE_BY_TEMPLATE: Record<AgentSmsTemplate, NotificationSmsPurpose> = {
  agentLeadRouted: "agent_qualified_lead",
  agentCommitmentLocked: "agent_qualified_lead",
  agentNudgeReminder: "agent_needs_action",
};

export interface SendAgentSmsInput {
  template: AgentSmsTemplate;
  leadId: string;
  brokerageId: string | null;
  agentId: string;
  agentPhone: string;
  body: string;
  from?: string | null;
  messagingServiceSid?: string | null;
}

export type SendAgentSmsSkipReason =
  | "duplicate_window"
  | "superseded_by_commit"
  | "no_phone"
  | "send_failed";

export interface SendAgentSmsResult {
  sent: boolean;
  reason?: SendAgentSmsSkipReason;
}

/**
 * Run the conditional claim. Returns:
 *  - `"claimed"` if this caller won the right to send.
 *  - `"superseded_by_commit"` if `agentCommitmentLocked` has already been
 *    stamped for this same agent and we're now trying to send the lean
 *    `agentLeadRouted` version.
 *  - `"duplicate_window"` if the same template was stamped to the same
 *    agent within the last 60s.
 */
async function claim(
  leadId: string,
  agentId: string,
  template: AgentSmsTemplate,
): Promise<"claimed" | "superseded_by_commit" | "duplicate_window"> {
  const nowMs = Date.now();
  const cutoff = new Date(nowMs - DEDUPE_WINDOW_MS);

  // Single-statement compare-and-set:
  //   * Only update when no recent identical (template+agent) stamp exists.
  //   * Only update when the supersede rule (commit already sent for same
  //     agent) does NOT apply to this routed send.
  // `RETURNING` lets us detect the lost race without a second query.
  //
  // NULL-SAFETY: on a fresh lead every `last_agent_sms_*` column is NULL.
  // A naive `NOT (col = x AND col = y AND col > t)` evaluates to `NOT NULL`
  // = NULL under SQL three-valued logic, which is NOT TRUE — so the row is
  // excluded and the claim matches ZERO rows on the very first send. The
  // caller then falls through to the `duplicate_window` fallback, the stamp
  // is never written, and every subsequent send stays broken forever. That
  // silently disabled ALL agent SMS. Use `IS NOT DISTINCT FROM` for the
  // column comparisons and an explicit `IS NOT NULL` guard on the timestamp
  // so NULL columns short-circuit each rule to FALSE (→ `NOT FALSE` = TRUE,
  // row included) instead of NULL.
  const claimed = await db
    .update(leads)
    .set({
      lastAgentSmsTemplate: template,
      lastAgentSmsAt: new Date(nowMs),
      lastAgentSmsRecipientId: agentId,
      updatedAt: new Date(nowMs),
    })
    .where(
      sql`${leads.id} = ${leadId}
        AND NOT (
          ${leads.lastAgentSmsTemplate} IS NOT DISTINCT FROM ${template}
          AND ${leads.lastAgentSmsRecipientId} IS NOT DISTINCT FROM ${agentId}
          AND ${leads.lastAgentSmsAt} IS NOT NULL
          AND ${leads.lastAgentSmsAt} > ${cutoff}
        )
        AND NOT (
          ${template} = 'agentLeadRouted'
          AND ${leads.lastAgentSmsTemplate} IS NOT DISTINCT FROM 'agentCommitmentLocked'
          AND ${leads.lastAgentSmsRecipientId} IS NOT DISTINCT FROM ${agentId}
        )`,
    )
    .returning({ id: leads.id });

  if (claimed.length > 0) return "claimed";

  // Lost the claim — figure out *why* so callers/logs get a precise reason.
  const [row] = await db
    .select({
      lastAgentSmsTemplate: leads.lastAgentSmsTemplate,
      lastAgentSmsAt: leads.lastAgentSmsAt,
      lastAgentSmsRecipientId: leads.lastAgentSmsRecipientId,
    })
    .from(leads)
    .where(eq(leads.id, leadId))
    .limit(1);

  if (
    template === "agentLeadRouted" &&
    row?.lastAgentSmsTemplate === "agentCommitmentLocked" &&
    row.lastAgentSmsRecipientId === agentId
  ) {
    return "superseded_by_commit";
  }
  // Fallback diagnosis — recent identical send within the window.
  return "duplicate_window";
}

/** Roll back the idempotency stamp if the actual SMS send fails. We only
 * touch the row when our stamp is still the current one to avoid stomping
 * on a newer concurrent send. */
async function releaseClaim(
  leadId: string,
  agentId: string,
  template: AgentSmsTemplate,
): Promise<void> {
  await db
    .update(leads)
    .set({ lastAgentSmsTemplate: null, lastAgentSmsAt: null })
    .where(
      sql`${leads.id} = ${leadId}
        AND ${leads.lastAgentSmsTemplate} = ${template}
        AND ${leads.lastAgentSmsRecipientId} = ${agentId}`,
    )
    .catch((err) => {
      console.warn(
        "[agent-sms] failed to release claim:",
        err instanceof Error ? err.message : err,
      );
    });
}

/**
 * Send an agent SMS through the standard notification pipeline with the
 * dedupe + supersede logic the task spec requires. Caller builds the body
 * via the template helpers in `agent-sms-templates.ts`.
 */
export async function sendAgentSms(
  input: SendAgentSmsInput,
): Promise<SendAgentSmsResult> {
  if (!input.agentPhone || !input.agentPhone.trim()) {
    return { sent: false, reason: "no_phone" };
  }

  const claimResult = await claim(input.leadId, input.agentId, input.template);
  if (claimResult !== "claimed") {
    console.info(
      `[agent-sms] ${input.template} skipped (${claimResult}) lead=${input.leadId} agent=${input.agentId}`,
    );
    return { sent: false, reason: claimResult };
  }

  let result: Awaited<ReturnType<typeof sendNotificationSms>>;
  try {
    result = await sendNotificationSms({
      purpose: PURPOSE_BY_TEMPLATE[input.template],
      to: input.agentPhone,
      body: input.body,
      from: input.from ?? undefined,
      messagingServiceSid: input.messagingServiceSid ?? null,
      brokerageId: input.brokerageId,
      leadId: input.leadId,
      recipientUserId: input.agentId,
    });
  } catch (err) {
    console.warn(
      `[agent-sms] ${input.template} send failed for lead=${input.leadId}:`,
      err instanceof Error ? err.message : err,
    );
    await releaseClaim(input.leadId, input.agentId, input.template);
    return { sent: false, reason: "send_failed" };
  }

  // A non-throwing, non-queued result (Twilio not configured, opt-out backstop,
  // or any silent `{ queued: false }` path) is still a failed send. If we leave
  // the claim stamped, it poisons the 60s dedupe window: every subsequent
  // handoff attempt for this lead+agent returns `duplicate_window` even though
  // no SMS was ever delivered, and the caller — which reads `sent` — would
  // wrongly believe the agent was notified and skip the owner-escalation
  // backstop. Release the claim and report the failure so both are accurate.
  if (!result.queued) {
    console.warn(
      `[agent-sms] ${input.template} not queued (no SMS sent) for lead=${input.leadId} agent=${input.agentId}`,
    );
    await releaseClaim(input.leadId, input.agentId, input.template);
    return { sent: false, reason: "send_failed" };
  }

  return { sent: true };
}
