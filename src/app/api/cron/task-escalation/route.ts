import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { agentTasks, leads, users, brokerages } from "@/lib/db/schema";
import { eq, and, sql, lte, ne, asc } from "drizzle-orm";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";
import { detailBox, renderEmailShell, leadDeepLink } from "@/lib/email/shell";
import { formatPhone } from "@/lib/sms/formatters";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { sendSms } from "@/lib/twilio";
import { createInAppNotification } from "@/lib/notifications/in-app";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { computeLeadScore } from "@/lib/pipeline/scoring";
import { computeNba } from "@/lib/nba/engine";
import { appendNbaHistory, buildNbaHistoryEntry } from "@/lib/nba/history";
import { recordLeadEvent } from "@/lib/events/lead-events";
import { moveTaskCalendarEvent } from "@/lib/calendar/reassign";
import { mergeAgentAvailability, parseBusinessHours } from "@/lib/commitment/business-hours";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const start = Date.now();
    const result = await withCronHeartbeat("task-escalation", () => processTaskEscalations());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    const elapsed = Date.now() - start;
    console.info(`[cron/task-escalation] Completed in ${elapsed}ms — escalated=${result.escalated ?? 0}`);
    return NextResponse.json({ success: true, elapsedMs: elapsed, ...result });
  } catch (err) {
    console.error("[cron/task-escalation] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

async function processTaskEscalations() {
  const now = new Date();

  const overdueTasks = await db
    .select()
    .from(agentTasks)
    .where(
      and(
        eq(agentTasks.status, "pending"),
        lte(agentTasks.deadline, now),
      )
    );

  let marked = 0;
  let escalated = 0;

  for (const task of overdueTasks) {
    await db.update(agentTasks).set({
      status: "overdue",
      updatedAt: new Date(),
    }).where(eq(agentTasks.id, task.id));

    const existingLead = await db.select({
      blockers: leads.blockers,
      needsActionReason: leads.needsActionReason,
    }).from(leads).where(eq(leads.id, task.leadId)).limit(1);
    const currentBlockers = existingLead[0]?.blockers ?? [];
    const needsBlocker = !currentBlockers.includes("promise_broken");
    const needsReason = existingLead[0]?.needsActionReason !== "committed_callback_overdue";

    if (needsBlocker || needsReason) {
      await db.update(leads).set({
        ...(needsBlocker
          ? { blockers: sql`array_append(coalesce(${leads.blockers}, ARRAY[]::text[]), ${"promise_broken"})` }
          : {}),
        needsActionReason: "committed_callback_overdue",
        updatedAt: new Date(),
      }).where(eq(leads.id, task.leadId));
    }

    await recordLeadEvent({
      leadId: task.leadId,
      brokerageId: task.brokerageId,
      type: "task.overdue",
      actor: "system",
      metadata: { taskId: task.id, deadline: task.deadline.toISOString() },
    });

    try {
      const [lead] = await db.select().from(leads).where(eq(leads.id, task.leadId)).limit(1);
      if (lead) {
        const leadForScore = {
          ...lead,
          name: lead.name ?? "Unknown",
          metadata: (lead.metadata ?? {}) as Record<string, unknown>,
          propertyInterest: lead.propertyInterest ?? undefined,
          ownershipChangedAt: lead.ownershipChangedAt?.toISOString() ?? null,
        };
        const score = computeLeadScore(leadForScore as unknown as Parameters<typeof computeLeadScore>[0]);
        const nbaResult = computeNba({
          lead: leadForScore as unknown as Parameters<typeof computeNba>[0]["lead"],
          messageCount: 0,
          inboundCount: 0,
          lastInboundMinutesAgo: null,
          lastAgentActivityMinutesAgo: null,
          handoffThreshold: 60,
          escalationMinutes: 30,
        });
        await db.update(leads).set({
          nbaAction: nbaResult.action,
          nbaReason: `[OVERDUE TASK] ${nbaResult.reason}`,
          nbaComputedAt: new Date(),
          riskLevel: nbaResult.riskLevel,
          qualificationPct: nbaResult.qualificationPct,
          updatedAt: new Date(),
        }).where(eq(leads.id, task.leadId));
        await appendNbaHistory(task.leadId, buildNbaHistoryEntry(nbaResult.action, `[OVERDUE TASK] ${nbaResult.reason}`, nbaResult.riskLevel, nbaResult.qualificationPct));
      }
    } catch (e) {
      console.error(`[task-escalation] NBA recompute error for lead ${task.leadId}:`, e);
    }

    marked++;
  }

  const allOverdueTasks = await db
    .select()
    .from(agentTasks)
    .where(eq(agentTasks.status, "overdue"));

  for (const task of allOverdueTasks) {
    const [brokerage] = await db.select().from(brokerages)
      .where(eq(brokerages.id, task.brokerageId)).limit(1);
    if (!brokerage) continue;

    const escalationMinutes = brokerage.escalationMinutes ?? 30;
    const escalationMs = escalationMinutes * 60 * 1000;
    const timeSinceDeadline = now.getTime() - task.deadline.getTime();

    // Single owner notification per overdue task. ownerEscalationNotifiedAt
    // is the canonical dedupe flag — once set, no further escalation alerts
    // fire for this task regardless of how many times the cron runs. The
    // legacy `escalated`/`secondEscalation` columns are still maintained for
    // analytics but no longer drive notification gating.
    if (!task.ownerEscalationNotifiedAt && timeSinceDeadline >= escalationMs) {
      if (brokerage.escalationBusinessHoursOnly) {
        const inWindow = await isEscalationWindowOpen(task, brokerage, now);
        if (!inWindow) {
          console.info(`[task-escalation] Holding task ${task.id} until business hours`);
          continue;
        }
      }

      const reassignment = brokerage.escalationNextAgentEnabled
        ? await reassignOverdueTaskToNextAgent(task, brokerage, now)
        : null;

      await sendEscalationAlert(task, brokerage, false, reassignment);

      await db.update(agentTasks).set({
        escalated: true,
        escalatedAt: new Date(),
        ownerEscalationNotifiedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(agentTasks.id, task.id));

      await recordLeadEvent({
        leadId: task.leadId,
        brokerageId: task.brokerageId,
        type: "owner.escalated",
        actor: "system",
        metadata: { taskId: task.id, severity: "warning", reason: "committed_callback_overdue" },
      });

      escalated++;
    }
  }

  return { marked, escalated };
}

type AgentAvailabilityRow = {
  id: string;
  name: string | null;
  email: string;
  workingDays: number[] | null;
  workingHoursStart: number | null;
  workingHoursEnd: number | null;
  timezone: string | null;
};

type EscalationReassignment = {
  previousAgentId: string | null;
  previousAgentName: string;
  nextAgentId: string;
  nextAgentName: string;
  nextAgentEmail: string | null;
} | null;

async function isEscalationWindowOpen(
  task: typeof agentTasks.$inferSelect,
  brokerage: typeof brokerages.$inferSelect,
  now: Date,
): Promise<boolean> {
  const availability = await getEscalationAvailability(task, brokerage.id);
  const merged = availability
    ? mergeAgentAvailability(brokerage.businessHours, {
        workingDays: availability.workingDays,
        workingHoursStart: availability.workingHoursStart,
        workingHoursEnd: availability.workingHoursEnd,
        timezone: availability.timezone,
      })
    : {
        range: parseBusinessHours(brokerage.businessHours),
        timezone: brokerage.timezone ?? "America/New_York",
      };

  const localNow = new Date(now.toLocaleString("en-US", { timeZone: merged.timezone }));
  const day = localNow.getDay();
  const hour = localNow.getHours();
  return merged.range.days.includes(day) && hour >= merged.range.start && hour < merged.range.end;
}

async function getEscalationAvailability(
  task: typeof agentTasks.$inferSelect,
  brokerageId: string,
): Promise<AgentAvailabilityRow | null> {
  if (task.agentId) {
    const [agent] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        workingDays: users.workingDays,
        workingHoursStart: users.workingHoursStart,
        workingHoursEnd: users.workingHoursEnd,
        timezone: users.timezone,
      })
      .from(users)
      .where(eq(users.id, task.agentId))
      .limit(1);
    if (agent) return agent as AgentAvailabilityRow;
  }

  const [owner] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      workingDays: users.workingDays,
      workingHoursStart: users.workingHoursStart,
      workingHoursEnd: users.workingHoursEnd,
      timezone: users.timezone,
    })
    .from(users)
    .where(and(eq(users.brokerageId, brokerageId), eq(users.role, "owner")))
    .limit(1);
  return (owner as AgentAvailabilityRow | undefined) ?? null;
}

async function reassignOverdueTaskToNextAgent(
  task: typeof agentTasks.$inferSelect,
  brokerage: typeof brokerages.$inferSelect,
  now: Date,
): Promise<EscalationReassignment> {
  const nextAgent = await findNextEscalationAgent({
    brokerage,
    currentAgentId: task.agentId,
    requireBusinessHours: brokerage.escalationBusinessHoursOnly ?? false,
    now,
  });
  if (!nextAgent) return null;

  const previousAgentName = await getAgentDisplayName(task.agentId);
  await db.update(leads).set({
    assignedAgentId: nextAgent.id,
    assignedAt: new Date(),
    autoAssigned: true,
    needsActionReason: null,
    updatedAt: new Date(),
  }).where(eq(leads.id, task.leadId));

  await db.update(agentTasks).set({
    agentId: nextAgent.id,
    escalated: true,
    escalatedAt: new Date(),
    updatedAt: new Date(),
  }).where(eq(agentTasks.id, task.id));

  // The booking follows the new agent: move the calendar projection off the
  // previous agent's calendar onto the next agent's. Fire-and-forget so a
  // Google outage can never block escalation.
  moveTaskCalendarEvent({
    taskId: task.id,
    leadId: task.leadId,
    brokerageId: task.brokerageId,
    calendarEventId: task.calendarEventId,
    fromAgentId: task.agentId,
    toAgentId: nextAgent.id,
    deadline: task.deadline,
    commitmentDetail: task.commitmentDetail,
  }).catch((err) => {
    console.warn("[task-escalation] moveTaskCalendarEvent failed:", err instanceof Error ? err.message : err);
  });

  await recordLeadEvent({
    leadId: task.leadId,
    brokerageId: task.brokerageId,
    type: "routed",
    actor: "system",
    metadata: {
      source: "escalation_next_agent",
      previousAgentId: task.agentId,
      nextAgentId: nextAgent.id,
      taskId: task.id,
    },
  });

  return {
    previousAgentId: task.agentId,
    previousAgentName,
    nextAgentId: nextAgent.id,
    nextAgentName: nextAgent.name ?? "Next agent",
    nextAgentEmail: nextAgent.email ?? null,
  };
}

async function findNextEscalationAgent(opts: {
  brokerage: typeof brokerages.$inferSelect;
  currentAgentId: string | null;
  requireBusinessHours: boolean;
  now: Date;
}): Promise<AgentAvailabilityRow | null> {
  const whereClause = opts.currentAgentId
    ? and(
        eq(users.brokerageId, opts.brokerage.id),
        eq(users.isActive, true),
        ne(users.role, "owner"),
        ne(users.id, opts.currentAgentId),
      )
    : and(
        eq(users.brokerageId, opts.brokerage.id),
        eq(users.isActive, true),
        ne(users.role, "owner"),
      );

  const candidates = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      workingDays: users.workingDays,
      workingHoursStart: users.workingHoursStart,
      workingHoursEnd: users.workingHoursEnd,
      timezone: users.timezone,
      assignedCount: sql<number>`(
        select count(*)::int from leads
        where leads.assigned_agent_id = ${users.id}
        and leads.status in ('new', 'contacted', 'qualified', 'assigned', 'needs_action', 'committed')
      )`,
    })
    .from(users)
    .where(whereClause)
    .orderBy(asc(sql`(
      select count(*)::int from leads
      where leads.assigned_agent_id = ${users.id}
      and leads.status in ('new', 'contacted', 'qualified', 'assigned', 'needs_action', 'committed')
    )`));

  const rows = candidates as (AgentAvailabilityRow & { assignedCount: number })[];
  if (!opts.requireBusinessHours) return rows[0] ?? null;

  return rows.find((agent) => {
    const merged = mergeAgentAvailability(opts.brokerage.businessHours, {
      workingDays: agent.workingDays,
      workingHoursStart: agent.workingHoursStart,
      workingHoursEnd: agent.workingHoursEnd,
      timezone: agent.timezone,
    });
    const localNow = new Date(opts.now.toLocaleString("en-US", { timeZone: merged.timezone }));
    const day = localNow.getDay();
    const hour = localNow.getHours();
    return merged.range.days.includes(day) && hour >= merged.range.start && hour < merged.range.end;
  }) ?? null;
}

async function getAgentDisplayName(agentId: string | null): Promise<string> {
  if (!agentId) return "Unassigned";
  const [agent] = await db.select({ name: users.name }).from(users).where(eq(users.id, agentId)).limit(1);
  return agent?.name ?? "Unknown Agent";
}

async function sendEscalationAlert(
  task: typeof agentTasks.$inferSelect,
  brokerage: typeof brokerages.$inferSelect,
  isSecondAlert: boolean,
  reassignment: EscalationReassignment = null,
) {
  const [lead] = await db.select().from(leads).where(eq(leads.id, task.leadId)).limit(1);
  const leadName = lead?.name ?? "Unknown";
  const leadPhone = lead?.phone ?? "";

  let agentName = "Unassigned";
  if (task.agentId) {
    const [agent] = await db.select({ name: users.name }).from(users)
      .where(eq(users.id, task.agentId)).limit(1);
    agentName = agent?.name ?? "Unknown Agent";
  }

  const timezone = brokerage.timezone ?? "America/New_York";
  const deadlineStr = task.deadline.toLocaleString("en-US", { timeZone: timezone });
  const severity = isSecondAlert ? "URGENT" : "WARNING";
  const ownerTitle = reassignment
    ? `${reassignment.previousAgentName} missed ${leadName}; reassigned to ${reassignment.nextAgentName}`
    : `${agentName} has not followed up with ${leadName}`;
  const ownerBody = reassignment
    ? `Consult was due at ${deadlineStr}. LeadHandler reassigned it to ${reassignment.nextAgentName}.`
    : `Consult was due at ${deadlineStr}. Please follow up.`;

  const escalationTarget = brokerage.escalationTarget;
  // The Settings "Escalation Policy" stores the recipient as an E.164 phone
  // number (validated by /api/settings/escalation). A legacy/email value may
  // still be present, so branch on the "@" to decide the channel.
  const escalationIsEmail = !!escalationTarget && escalationTarget.includes("@");
  const escalationIsPhone = !!escalationTarget && !escalationTarget.includes("@");

  const allOwners = await db.select().from(users)
    .where(and(eq(users.brokerageId, brokerage.id), eq(users.role, "owner")));

  const emailRecipients: string[] = [];
  if (escalationIsEmail && escalationTarget) {
    emailRecipients.push(escalationTarget);
  }
  for (const owner of allOwners) {
    if (!emailRecipients.includes(owner.email)) {
      emailRecipients.push(owner.email);
    }
  }

  for (const owner of allOwners) {
    await createInAppNotification({
      userId: owner.id,
      brokerageId: brokerage.id,
      type: "escalation",
      title: `${isSecondAlert ? "[URGENT] " : ""}${ownerTitle}`,
      body: ownerBody,
      leadId: task.leadId,
      metadata: {
        taskId: task.id,
        agentId: task.agentId,
        reassignedToAgentId: reassignment?.nextAgentId ?? null,
        deadline: task.deadline.toISOString(),
        isSecondAlert,
      },
    });
  }

  if (reassignment) {
    await createInAppNotification({
      userId: reassignment.nextAgentId,
      brokerageId: brokerage.id,
      type: "escalation",
      title: `Escalated callback assigned: ${leadName}`,
      body: `${reassignment.previousAgentName} missed the committed callback. Please follow up now.`,
      leadId: task.leadId,
      metadata: {
        taskId: task.id,
        previousAgentId: reassignment.previousAgentId,
        deadline: task.deadline.toISOString(),
      },
    });
  }

  const emailHtml = buildEscalationEmailHtml({
    leadName,
    leadPhone,
    agentName,
    deadlineStr,
    severity,
    isSecondAlert,
    commitmentDetail: task.commitmentDetail ?? "Scheduled callback",
    leadId: task.leadId,
  });

  for (const recipientEmail of emailRecipients) {
    await sendEmail({
      to: recipientEmail,
      subject: `[${severity}] ${ownerTitle}`,
      html: emailHtml,
      text: `${severity}: ${ownerTitle} (${leadPhone}). ${ownerBody} ${task.commitmentDetail ?? ""}`,
      replyTo: EMAIL_SUPPORT,
    }).catch((err) => {
      console.error(`[task-escalation] Failed to send escalation email to ${recipientEmail}:`, err);
    });
  }

  if (reassignment?.nextAgentEmail) {
    await sendEmail({
      to: reassignment.nextAgentEmail,
      subject: `[ESCALATED] Callback assigned: ${leadName}`,
      html: emailHtml,
      text: `Escalated callback assigned: ${leadName} (${leadPhone}). ${reassignment.previousAgentName} missed the committed callback due at ${deadlineStr}. Please follow up now.`,
      replyTo: EMAIL_SUPPORT,
    }).catch((err) => {
      console.error(`[task-escalation] Failed to send reassignment email to ${reassignment.nextAgentEmail}:`, err);
    });
  }

  // When the escalation recipient is a phone number, alert it by SMS. This is
  // additive: brokerage owners always still receive the email above. The send
  // goes through the outbound compliance gate (subscription/A2P/sender/paused/
  // opt-out) so escalations never bypass the same guardrails as lead messaging.
  // We intentionally omit `leadId` from `sendSms` so the broker alert does not
  // inherit the lead's first-message disclosure or opt-out backstop — this text
  // goes to the brokerage's own escalation line, not the lead.
  if (escalationIsPhone && escalationTarget) {
    const gate = await canSendOutbound({
      leadId: task.leadId,
      brokerageId: brokerage.id,
      skipHoursCheck: true,
    });
    if (gate.allowed) {
      const smsBody = `[${severity}] ${ownerTitle} (${formatPhone(leadPhone)}). ${ownerBody} ${task.commitmentDetail ?? ""}`.trim();
      await sendSms({ to: escalationTarget, body: smsBody }).catch((err) => {
        console.error(`[task-escalation] Failed to send escalation SMS to ${escalationTarget}:`, err);
      });
    } else {
      console.warn(`[task-escalation] Escalation SMS to escalation target blocked by compliance gate: ${gate.reason}`);
    }
  }

  console.info(`[task-escalation] ${isSecondAlert ? "2nd " : ""}Escalation sent for task ${task.id}, lead ${leadName}, agent ${agentName}`);
}

function buildEscalationEmailHtml(opts: {
  leadName: string;
  leadPhone: string;
  agentName: string;
  deadlineStr: string;
  severity: string;
  isSecondAlert: boolean;
  commitmentDetail: string;
  leadId: string;
}): string {
  const detailHtml = detailBox({
    accent: "ops",
    rows: [
      { label: "Lead", value: `${opts.leadName} · ${formatPhone(opts.leadPhone)}` },
      { label: "Commitment", value: opts.commitmentDetail },
      { label: "Was due at", value: opts.deadlineStr },
    ],
  });

  const urgentNote = opts.isSecondAlert
    ? `<p style="margin: 0 0 16px; color: #dc2626; font-size: 13px; font-weight: 600;">This is the second escalation alert. Immediate action required.</p>`
    : "";

  return renderEmailShell({
    variant: "ops",
    preheader: `${opts.agentName} has not followed up with ${opts.leadName}.`,
    headerLabel: opts.severity,
    eyebrow: "Missed follow-up",
    title: `${opts.agentName} has not followed up with ${opts.leadName}`,
    body: `${detailHtml}${urgentNote}`,
    cta: { label: "View Lead", href: leadDeepLink(opts.leadId) },
    footer: { kind: "note", text: "LeadHandler.ai · Escalation Alert" },
  });
}
