/**
 * Lead-event recorder — Task #93.
 *
 * Lightweight per-lead activity stream for the timeline UI and dashboard
 * surfacing. Existing logs (ownership_audit_log, override_logs,
 * notification_logs, messages) remain authoritative for their domains;
 * this is the unified human-readable feed.
 *
 * Failures are logged, never thrown — event recording must never block
 * the originating business action.
 */

import { db } from "@/lib/db";
import { leadEvents } from "@/lib/db/schema";

export type LeadEventActor = "ai" | "system" | "agent" | "broker" | "owner" | "lead";

export type LeadEventType =
  | "lead.created"
  | "ingest.warning"
  | "sms.received"
  | "sms.sent"
  | "sms.failed"
  // T103: Distinct outbound-send-failure surface emitted from SMS dispatch
  // sites (commitment confirmation, agent handoff SMS, cron rescue, etc.).
  // `sms.failed` historically covered Twilio status webhook failures
  // (delivery-side), while `sms.send_failed` covers our-side dispatch
  // exceptions (network, gate denial that should retry, Twilio API 4xx).
  // Keeping them distinct lets the timeline UI render the right copy and
  // lets ops dashboards count send-side vs delivery-side failures
  // independently.
  | "sms.send_failed"
  | "ai.replied"
  | "qualification.updated"
  | "commitment.offered"
  | "commitment.accepted"
  | "commitment.rescheduled"
  | "commitment.canceled"
  | "routed"
  | "agent.notified"
  // T103: Emitted when the assigned agent's handoff notification (SMS +
  // in-app + email) cannot be delivered or there is no reachable agent
  // post-commit. Drives the "no_agent_response" needsActionReason and the
  // owner-escalation paths in ensure-accountability + commitment-timeout
  // cron. Distinct from `agent.notified` (success) and from `sms.failed`
  // (which is delivery-status only).
  | "agent_handoff.failed"
  | "task.created"
  | "task.overdue"
  | "owner.escalated"
  | "outcome.recorded"
  | "crm.synced"
  | "human_review.required"
  | "calendar.error"
  // Booking projection moved between agent calendars on reassignment/escalation.
  | "calendar.moved";

export interface RecordLeadEventInput {
  leadId: string;
  brokerageId: string;
  type: LeadEventType;
  actor: LeadEventActor;
  metadata?: Record<string, unknown>;
}

export async function recordLeadEvent(input: RecordLeadEventInput): Promise<void> {
  try {
    await db.insert(leadEvents).values({
      leadId: input.leadId,
      brokerageId: input.brokerageId,
      type: input.type,
      actor: input.actor,
      metadata: input.metadata ?? {},
    });
  } catch (err) {
    console.warn(
      `[lead-events] Failed to record ${input.type} for lead ${input.leadId}:`,
      err instanceof Error ? err.message : err,
    );
  }
}

/** Display tone for a given event type (used by Timeline UI). */
export function getEventDisplayCategory(type: LeadEventType): {
  category: "message" | "commitment" | "escalation" | "routing" | "system" | "outcome" | "qualification";
  label: string;
} {
  switch (type) {
    case "sms.received":
    case "sms.sent":
    case "sms.failed":
    case "ai.replied":
      return { category: "message", label: typeLabel(type) };
    case "commitment.offered":
    case "commitment.accepted":
    case "commitment.rescheduled":
    case "commitment.canceled":
      return { category: "commitment", label: typeLabel(type) };
    case "task.created":
    case "task.overdue":
    case "agent.notified":
    case "owner.escalated":
    case "human_review.required":
      return { category: "escalation", label: typeLabel(type) };
    case "routed":
      return { category: "routing", label: typeLabel(type) };
    case "outcome.recorded":
      return { category: "outcome", label: typeLabel(type) };
    case "qualification.updated":
      return { category: "qualification", label: typeLabel(type) };
    case "lead.created":
    case "ingest.warning":
    case "crm.synced":
    default:
      return { category: "system", label: typeLabel(type) };
  }
}

function typeLabel(type: LeadEventType): string {
  return type
    .split(".")
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(" — ");
}
