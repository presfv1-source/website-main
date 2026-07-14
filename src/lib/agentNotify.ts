import { db } from "@/lib/db";
import {
  leads as leadsTable,
  brokerages as brokeragesTable,
  agentTasks as agentTasksTable,
} from "@/lib/db/schema";
import { and, desc, eq } from "drizzle-orm";
import { sendAgentSms } from "@/lib/notifications/agent-sms-send";
import { buildAgentNudgeReminderSms } from "@/lib/notifications/agent-sms-templates";

/** Minimal agent shape for SMS notification (e.g. AgentForRouting). */
export interface AgentForNotify {
  id: string;
  phone: string;
  receiveSmsAlerts?: boolean;
}

/** Minimal lead shape for the nudge body. Only `id` is required; everything
 * else is best-effort enrichment from the lead row when missing. */
export interface LeadForNotify {
  id: string;
  name?: string | null;
  phone?: string | null;
  intent?: string | null;
  area?: string | null;
  timeline?: string | null;
  budget?: string | null;
  aiSummary?: string | null;
}

/**
 * Send the manual "agent nudge reminder" SMS to the assigned agent.
 * Uses the shared `agentNudgeReminder` template (Task #176): one tappable
 * link, lead name + formatted phone, no internal plumbing.
 *
 * Idempotent within 60s via `sendAgentSms`. Only sends if the agent has a
 * phone on file and has SMS alerts enabled (default true).
 */
export async function notifyAgent(
  agent: AgentForNotify,
  lead: LeadForNotify,
): Promise<boolean> {
  const receiveSms = agent.receiveSmsAlerts ?? true;
  if (!receiveSms || !agent.phone?.trim()) {
    return false;
  }

  const [row] = await db
    .select({
      id: leadsTable.id,
      brokerageId: leadsTable.brokerageId,
      name: leadsTable.name,
      phone: leadsTable.phone,
    })
    .from(leadsTable)
    .where(eq(leadsTable.id, lead.id))
    .limit(1);

  if (!row) {
    console.warn("[agentNotify] lead not found, skipping nudge", { leadId: lead.id });
    return false;
  }

  const [brokerage] = await db
    .select({
      id: brokeragesTable.id,
      twilioFromNumber: brokeragesTable.twilioFromNumber,
      twilioMessagingServiceSid: brokeragesTable.twilioMessagingServiceSid,
      timezone: brokeragesTable.timezone,
    })
    .from(brokeragesTable)
    .where(eq(brokeragesTable.id, row.brokerageId))
    .limit(1);

  // Best-effort: pull the most recent open commitment_followup task so the
  // nudge can include the committed datetime and the next-step short copy
  // the spec calls for. Missing values are simply omitted from the body.
  const [task] = await db
    .select({
      deadline: agentTasksTable.deadline,
      commitmentDetail: agentTasksTable.commitmentDetail,
    })
    .from(agentTasksTable)
    .where(
      and(
        eq(agentTasksTable.leadId, row.id),
        eq(agentTasksTable.taskType, "callback"),
      ),
    )
    .orderBy(desc(agentTasksTable.deadline))
    .limit(1);

  const body = buildAgentNudgeReminderSms({
    lead: {
      id: row.id,
      name: lead.name ?? row.name,
      phone: lead.phone ?? row.phone,
    },
    committedAtIso: task?.deadline ?? null,
    timezone: brokerage?.timezone ?? null,
    nextStepShort: task?.commitmentDetail ?? null,
  });

  const result = await sendAgentSms({
    template: "agentNudgeReminder",
    leadId: row.id,
    brokerageId: row.brokerageId,
    agentId: agent.id,
    agentPhone: agent.phone,
    body,
    from: brokerage?.twilioFromNumber ?? null,
    messagingServiceSid: brokerage?.twilioMessagingServiceSid ?? null,
  });

  if (!result.sent) {
    console.warn("[agentNotify] nudge not sent", {
      fn: "notifyAgent",
      agentId: agent.id,
      leadId: lead.id,
      reason: result.reason,
    });
  }
  return result.sent;
}
