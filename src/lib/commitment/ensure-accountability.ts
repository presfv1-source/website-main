/**
 * `ensureCommittedLeadAccountability` — Task #93.
 *
 * The single, authoritative entrypoint for "this lead just committed to a next
 * step". Any place in the codebase that wants to mark a lead as committed MUST
 * go through this function. It is idempotent and atomic-enough to be safe to
 * call multiple times for the same commitment.
 *
 * Invariant guaranteed on success:
 *   • lead has commitment metadata (commitmentDetail, committedAt)
 *   • lead has either an `assignedAgentId` OR an explicit unassigned/team-queue state
 *   • lead has exactly one active `agent_tasks` row (pending or overdue) whose
 *     `taskType ∈ {CALLBACK, CONSULT, ASSIGNMENT_REQUIRED, CLAIM_REQUIRED}`
 *   • that task has a `deadline` and `escalationAt`
 *   • the canonical lead state is COMMITTED_ASSIGNED, COMMITTED_UNASSIGNED, or AGENT_WORKING
 *
 * Branches:
 *   1. `assigned`            — caller passes `agentId`, or the lead already has one.
 *   2. `route_success`       — no agent yet, normal-mode brokerage; routing succeeds.
 *   3. `route_failure`       — no agent yet AND routing returned null (no eligible
 *                              agents). Lead lands in COMMITTED_UNASSIGNED with an
 *                              ASSIGNMENT_REQUIRED owner task + owner SMS notification.
 *   4. `claim_mode`          — brokerage uses claim mode; we never auto-assign.
 *                              Lead lands in COMMITTED_UNASSIGNED with a CLAIM_REQUIRED
 *                              task and the existing claim-timeout cron handles the
 *                              window.
 */

import { db } from "@/lib/db";
import { agentTasks, leads, brokerages, users } from "@/lib/db/schema";
import { and, desc, eq, sql } from "drizzle-orm";
import { routeLead } from "@/lib/pipeline/routing";
import { calculateDeadline } from "./business-hours";
import { getRoutingMode } from "./policy";
import { recordLeadEvent } from "@/lib/events/lead-events";
import { getEffectivePolicy } from "@/lib/db/schema";
import { sendNotificationSms } from "@/lib/notifications/sms-delivery-log";
import { createInAppNotification } from "@/lib/notifications/in-app";

export type CommitmentTaskType =
  | "CALLBACK"
  | "CONSULT"
  | "ASSIGNMENT_REQUIRED"
  | "CLAIM_REQUIRED"
  | "FOLLOW_UP"
  | "HUMAN_REVIEW";

export type CommitmentSource = "sms" | "voice" | "manual" | "system" | "calendar_verified";

export interface EnsureAccountabilityInput {
  leadId: string;
  brokerageId: string;
  commitmentDetail: string;
  /** Where the commitment was captured. */
  commitmentSource: CommitmentSource;
  /** Free-form sub-type, e.g. "consult_callback", "callback_requested". */
  commitmentType?: string;
  /** Force-assign to this agent (otherwise routing is invoked). */
  agentId?: string | null;
  /** Pre-computed deadline (ISO or Date). Falls back to calculateDeadline. */
  deadlineHint?: Date | string | null;
  /** Channel of the originating interaction (informational). */
  channel?: "sms" | "voice" | "email" | "manual";
}

export interface EnsureAccountabilityResult {
  ok: boolean;
  state: "COMMITTED_ASSIGNED" | "COMMITTED_UNASSIGNED" | "AGENT_WORKING";
  assignedAgentId: string | null;
  taskId: string | null;
  taskType: CommitmentTaskType;
  deadline: string | null;
  escalationAt: string | null;
  warnings: string[];
  escalationCreated: boolean;
}

const ESCALATION_BUFFER_MS = 5 * 60 * 1000; // committed task escalates 5 min past deadline

export async function ensureCommittedLeadAccountability(
  input: EnsureAccountabilityInput,
): Promise<EnsureAccountabilityResult> {
  const warnings: string[] = [];
  const {
    leadId,
    brokerageId,
    commitmentDetail,
    commitmentSource,
    commitmentType,
    deadlineHint,
  } = input;

  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!lead) {
    return failure(`lead_not_found:${leadId}`);
  }
  if (lead.optedOut) {
    return failure(`lead_opted_out:${leadId}`);
  }

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
  if (!brokerage) {
    return failure(`brokerage_not_found:${brokerageId}`);
  }

  const policy = getEffectivePolicy(brokerage);
  const operationalMode = getRoutingMode(brokerage);
  const timezone = brokerage.timezone ?? "America/New_York";

  // Resolve agent — explicit input wins, then existing assignment, then routing.
  let agentId: string | null = input.agentId ?? lead.assignedAgentId ?? null;
  let routedThisCall = false;
  let usedClaimMode = false;
  // Plain-English reason captured when auto-routing runs but produces no
  // agent (or throws). Used below to build the "assignment failed: <reason>"
  // conversationStateReason so owners see WHY, not a generic needs-review.
  let routingFailureReason: string | null = null;

  if (!agentId && operationalMode === "normal" && policy.autoRoutingEnabled !== false) {
    try {
      const routing = await routeLead(brokerageId, leadId);
      if (routing.agentId) {
        agentId = routing.agentId;
        routedThisCall = true;
        await recordLeadEvent({
          leadId,
          brokerageId,
          type: "routed",
          actor: "system",
          metadata: { agentId, mode: routing.mode, source: "ensureCommittedLeadAccountability" },
        });
      } else {
        warnings.push("routing_no_agent");
        routingFailureReason = routing.reason ?? "no agent available";
      }
    } catch (err) {
      console.error(`[ensure-accountability] Routing failed for lead ${leadId}:`, err);
      warnings.push("routing_error");
      routingFailureReason = err instanceof Error ? err.message : "routing error";
    }
  } else if (operationalMode === "claim") {
    usedClaimMode = true;
  }
  // operationalMode === "manual" falls through: ASSIGNMENT_REQUIRED, no claim window.

  // Resolve agent record (for timezone / availability when calculating deadline).
  let agentRow: typeof users.$inferSelect | null = null;
  if (agentId) {
    const [a] = await db.select().from(users).where(eq(users.id, agentId)).limit(1);
    agentRow = a ?? null;
  }

  // Compute the deadline. Prefer the caller's hint; otherwise parse the
  // commitment text against business hours.
  let deadline: Date;
  if (deadlineHint instanceof Date) {
    deadline = deadlineHint;
  } else if (typeof deadlineHint === "string" && deadlineHint) {
    deadline = new Date(deadlineHint);
    if (isNaN(deadline.getTime())) {
      deadline = fallbackDeadline(brokerage, agentRow);
    }
  } else {
    deadline = calculateDeadline(
      commitmentDetail,
      brokerage.businessHours ?? null,
      agentRow?.timezone ?? timezone,
      undefined,
      agentRow
        ? {
            workingDays: agentRow.workingDays as number[] | null,
            workingHoursStart: agentRow.workingHoursStart,
            workingHoursEnd: agentRow.workingHoursEnd,
            timezone: agentRow.timezone,
          }
        : null,
    );
  }

  const escalationAt = new Date(deadline.getTime() + ESCALATION_BUFFER_MS);

  // Resolve task type. CLAIM_REQUIRED is reserved for claim-mode brokerages
  // (where the lead is offered to a pool of agents and the first to claim
  // wins). Manual mode and routing failures both produce ASSIGNMENT_REQUIRED
  // (broker-owned task — the broker assigns directly, no claim window).
  const explicitType: CommitmentTaskType | null =
    !agentId && (usedClaimMode || warnings.includes("routing_no_agent") || warnings.includes("routing_error") || operationalMode === "manual")
      ? usedClaimMode
        ? "CLAIM_REQUIRED"
        : "ASSIGNMENT_REQUIRED"
      : null;
  // Honest task-type contract:
  //   • calendar-verified commitments → CONSULT (we actually booked the slot)
  //   • everything else → CALLBACK (a window in which the agent will call)
  // Routing-failure types (CLAIM_REQUIRED / ASSIGNMENT_REQUIRED) still take
  // precedence — they describe ownership, not the commitment shape.
  const verifiedCommit =
    commitmentSource === "calendar_verified" || commitmentType === "confirmed_consult";
  const taskType: CommitmentTaskType =
    explicitType ?? (verifiedCommit ? "CONSULT" : "CALLBACK");

  // Look for an active commitment-related task; reuse if present (no
  // duplicates). We deliberately scope to commitment task types only —
  // rewriting an unrelated active follow_up or human_review task would lose
  // its context.
  const activeTaskRows = await db
    .select()
    .from(agentTasks)
    .where(
      and(
        eq(agentTasks.leadId, leadId),
        sql`${agentTasks.status} in ('pending', 'overdue')`,
        sql`${agentTasks.taskType} in ('callback', 'consult', 'assignment_required', 'claim_required')`,
      ),
    )
    .orderBy(desc(agentTasks.createdAt))
    .limit(1);

  // Defensive: if more than one active commitment task exists (race window
  // before the unique-index follow-up #100 is in place), close the older
  // duplicates so we converge on a single owner-of-record.
  const dupes = await db
    .select({ id: agentTasks.id })
    .from(agentTasks)
    .where(
      and(
        eq(agentTasks.leadId, leadId),
        sql`${agentTasks.status} in ('pending', 'overdue')`,
        sql`${agentTasks.taskType} in ('callback', 'consult', 'assignment_required', 'claim_required')`,
      ),
    )
    .orderBy(desc(agentTasks.createdAt));
  if (dupes.length > 1) {
    const keepId = activeTaskRows[0]?.id;
    const toCloseIds = dupes.map((d) => d.id).filter((id) => id !== keepId);
    if (toCloseIds.length > 0) {
      await db
        .update(agentTasks)
        .set({ status: "canceled", updatedAt: new Date() })
        .where(sql`${agentTasks.id} in (${sql.join(toCloseIds.map((id) => sql`${id}`), sql`, `)})`);
      warnings.push(`reconciled_duplicate_active_tasks:${toCloseIds.length}`);
    }
  }

  let taskId: string;
  let taskCreated = false;
  // Capture the prior commitment fingerprint BEFORE we overwrite it so we can
  // tell whether this enforcement call is materially new (deadline / detail
  // changed) or an idempotent re-run for the same commitment. Used below to
  // gate `commitment.accepted` event emission so retries don't multiply the
  // timeline.
  const priorTask = activeTaskRows[0] ?? null;
  const priorDeadlineMs = priorTask?.deadline ? new Date(priorTask.deadline).getTime() : null;
  const priorDetail = priorTask?.commitmentDetail ?? null;
  const lowerTaskType = taskType.toLowerCase();

  if (activeTaskRows.length > 0) {
    taskId = activeTaskRows[0].id;
    await db
      .update(agentTasks)
      .set({
        agentId: agentId ?? null,
        taskType: lowerTaskType,
        commitmentDetail,
        commitmentSource,
        commitmentType: commitmentType ?? null,
        deadline,
        escalationAt,
        status: "pending",
        updatedAt: new Date(),
      })
      .where(eq(agentTasks.id, taskId));
  } else {
    const [inserted] = await db
      .insert(agentTasks)
      .values({
        brokerageId,
        leadId,
        agentId: agentId ?? null,
        taskType: lowerTaskType,
        commitmentDetail,
        commitmentSource,
        commitmentType: commitmentType ?? null,
        deadline,
        escalationAt,
        status: "pending",
      })
      .returning({ id: agentTasks.id });
    taskId = inserted.id;
    taskCreated = true;
  }

  // Decide whether this enforcement call represents a *new* commitment vs.
  // an idempotent re-run for one we already accepted. New = first task ever,
  // OR the deadline / detail materially changed (a real reschedule). Used
  // to gate the `commitment.accepted` event so duplicate downstream callers
  // (SMS handler -> downstream -> runPostCommitmentFlow, etc.) can't emit
  // the same event multiple times for the same booked slot.
  const isNewCommitment =
    taskCreated ||
    priorDeadlineMs !== deadline.getTime() ||
    priorDetail !== commitmentDetail;

  // Persist commitment + assignment on the lead.
  const existingMeta = (lead.metadata ?? {}) as Record<string, unknown>;
  const committedAt = (existingMeta.committedAt as string) ?? new Date().toISOString();
  const newMeta: Record<string, unknown> = {
    ...existingMeta,
    commitmentDetail,
    committedAt,
    commitmentSource,
    ...(commitmentType ? { commitmentType } : {}),
  };
  if (isNewCommitment) {
    newMeta.commitmentAcceptedAt = new Date().toISOString();
    newMeta.commitmentAcceptedFor = deadline.toISOString();
  }

  // Claim-mode convergence: when we land in CLAIM_REQUIRED and there's no
  // pre-existing claim window, stamp claimSentAt so /api/cron/claim-timeout
  // picks the lead up. This closes the gap where commitment-driven claim
  // tasks never entered the timeout pipeline. If a prior claim window is
  // already open we leave its timestamps alone.
  if (usedClaimMode && !agentId && !existingMeta.claimSentAt && !existingMeta.claimedBy) {
    newMeta.claimSentAt = new Date().toISOString();
    newMeta.claimSource = "ensure_accountability";
  }

  const finalState: EnsureAccountabilityResult["state"] = agentId
    ? lead.ownershipState === "human_owned"
      ? "AGENT_WORKING"
      : "COMMITTED_ASSIGNED"
    : "COMMITTED_UNASSIGNED";

  // T105: raw-status invariant — once we have entered ensure-accountability we
  // *have* a committed commitment (deadline, detail, source). Persist
  // `status: "committed"` regardless of whether an agent has been resolved.
  // The previous behavior of falling back to `"qualified"` when `agentId`
  // was null left the lead's raw status lying about its state — downstream
  // dashboards (overview / unassigned-committed surfaces) had to special-case
  // this and infer "actually committed" from `needsActionReason ===
  // 'no_assigned_agent'`. By making status truthful, every consumer of the
  // raw `leads.status` column (CRM exports, analytics, ad-hoc queries, the
  // owner inbox) sees the same source of truth, and the
  // "needs_assignment" flavor is captured in the orthogonal
  // `needsActionReason` column instead. The COMMITTED_UNASSIGNED escalation
  // path elsewhere in this file already keys off `needsActionReason`, so
  // this change does not regress any escalation behavior.
  // Failure-visibility contract (Task #236): when auto-routing genuinely
  // *failed* to assign an agent (normal mode, auto-routing on, no agent
  // produced or routing threw), record a plain-English
  // "assignment failed: <reason>" so owners see WHY it needs review rather
  // than a generic committed line. Claim/manual modes are intentionally
  // unassigned — NOT failures — so they keep the normal commitment reason and
  // the escalation path below still fires off `needsActionReason`.
  const conversationStateReason = routingFailureReason
    ? `assignment failed: ${routingFailureReason}`.slice(0, 250)
    : `commitment: ${commitmentSource} — ${commitmentDetail}`.slice(0, 250);

  await db
    .update(leads)
    .set({
      status: "committed",
      conversationState: "committed",
      conversationStateReason,
      assignedAgentId: agentId ?? lead.assignedAgentId ?? null,
      assignedAt: agentId && !lead.assignedAgentId ? new Date() : lead.assignedAt,
      autoAssigned: agentId && !lead.assignedAgentId ? routedThisCall : lead.autoAssigned,
      appointmentBookedAt: lead.appointmentBookedAt ?? new Date(),
      needsActionReason: agentId ? null : "no_assigned_agent",
      metadata: newMeta,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, leadId));

  // Events.
  if (taskCreated) {
    await recordLeadEvent({
      leadId,
      brokerageId,
      type: "task.created",
      actor: "system",
      metadata: { taskId, taskType, deadline: deadline.toISOString() },
    });
  }
  // Idempotency: only emit `commitment.accepted` when the commitment is
  // genuinely new or has materially changed (real reschedule). Suppresses
  // duplicate timeline rows when a single commit is processed by multiple
  // converging code paths (SMS handler, downstream, runPostCommitmentFlow).
  if (isNewCommitment) {
    await recordLeadEvent({
      leadId,
      brokerageId,
      type: "commitment.accepted",
      actor: input.channel === "voice" ? "ai" : commitmentSource === "manual" ? "agent" : "lead",
      metadata: {
        commitmentDetail,
        commitmentSource,
        commitmentType: commitmentType ?? null,
        assignedAgentId: agentId,
        deadline: deadline.toISOString(),
      },
    });
  }

  // Owner notification for unassigned commits.
  let escalationCreated = false;
  if (!agentId) {
    escalationCreated = await notifyOwnerOfUnassignedCommitment({
      brokerageId,
      brokerage,
      lead,
      commitmentDetail,
      taskType,
      taskId,
      deadline,
    });
    if (escalationCreated) {
      await recordLeadEvent({
        leadId,
        brokerageId,
        type: "owner.escalated",
        actor: "system",
        metadata: { reason: usedClaimMode ? "claim_required" : "no_assigned_agent", taskId },
      });
    }
  }

  return {
    ok: true,
    state: finalState,
    assignedAgentId: agentId,
    taskId,
    taskType,
    deadline: deadline.toISOString(),
    escalationAt: escalationAt.toISOString(),
    warnings,
    escalationCreated,
  };

  function failure(reason: string): EnsureAccountabilityResult {
    console.warn(`[ensure-accountability] ${reason}`);
    return {
      ok: false,
      state: "COMMITTED_UNASSIGNED",
      assignedAgentId: null,
      taskId: null,
      taskType: "CALLBACK",
      deadline: null,
      escalationAt: null,
      warnings: [reason],
      escalationCreated: false,
    };
  }
}

function fallbackDeadline(
  brokerage: typeof brokerages.$inferSelect,
  _agentRow: typeof users.$inferSelect | null,
): Date {
  const policy = getEffectivePolicy(brokerage);
  return new Date(Date.now() + (brokerage.escalationMinutes ?? policy.callbackSlaMins ?? 30) * 60 * 1000);
}

async function notifyOwnerOfUnassignedCommitment(opts: {
  brokerageId: string;
  brokerage: typeof brokerages.$inferSelect;
  lead: typeof leads.$inferSelect;
  commitmentDetail: string;
  taskType: CommitmentTaskType;
  taskId: string;
  deadline: Date;
}): Promise<boolean> {
  const { brokerageId, brokerage, lead, commitmentDetail, taskType, taskId, deadline } = opts;

  // Idempotency: only notify owner once per task.
  const [task] = await db.select({
    ownerEscalationNotifiedAt: agentTasks.ownerEscalationNotifiedAt,
  }).from(agentTasks).where(eq(agentTasks.id, taskId)).limit(1);
  if (task?.ownerEscalationNotifiedAt) return false;

  const members = await db.select().from(users).where(eq(users.brokerageId, brokerageId));
  const owner = members.find((m) => m.role === "owner");
  if (!owner) return false;

  const reasonLabel =
    taskType === "CLAIM_REQUIRED"
      ? "Awaiting claim"
      : taskType === "ASSIGNMENT_REQUIRED"
      ? "No agent available — needs assignment"
      : "Needs owner attention";

  const deadlineLabel = deadline.toLocaleString("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    timeZone: brokerage.timezone ?? "America/New_York",
  });

  const body = `${reasonLabel}: ${lead.name ?? lead.phone}. Commitment: ${commitmentDetail}. Deadline: ${deadlineLabel}.`;

  await createInAppNotification({
    userId: owner.id,
    brokerageId,
    type: "escalation",
    title: `Committed lead — ${reasonLabel}`,
    body,
    leadId: lead.id,
    metadata: { taskId, taskType, deadline: deadline.toISOString() },
  });

  if (
    owner.phone &&
    (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid) &&
    brokerage.notifyEscalationAlerts !== false
  ) {
    sendNotificationSms({
      purpose: "committed_unassigned_owner",
      to: owner.phone,
      body,
      from: brokerage.twilioFromNumber ?? undefined,
      messagingServiceSid: brokerage.twilioMessagingServiceSid,
      brokerageId,
      leadId: lead.id,
      recipientUserId: owner.id,
    }).catch((err) =>
      console.error(`[ensure-accountability] Owner SMS failed for lead ${lead.id}:`, err),
    );
  }

  await db
    .update(agentTasks)
    .set({ ownerEscalationNotifiedAt: new Date(), updatedAt: new Date() })
    .where(eq(agentTasks.id, taskId));

  return true;
}
