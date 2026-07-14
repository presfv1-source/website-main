import { db } from "@/lib/db";
import { notificationLogs } from "@/lib/db/schema";
import { sendSms } from "@/lib/twilio";

export type NotificationSmsPurpose =
  | "agent_needs_action"
  | "agent_qualified_lead"
  | "owner_lead_summary"
  | "escalation"
  | "claim_offer"
  | "claim_confirmed_agent"
  | "claim_confirmed_owner"
  | "claim_lost"
  | "claim_timeout_owner"
  | "claim_timeout_agent"
  | "committed_unassigned_owner"
  | "daily_summary"
  | "agent_welcome"
  | "broker_launch"
  | "launch_announcement"
  | "qualification_notification"
  | "appointment_booked";

export interface SendNotificationSmsInput {
  purpose: NotificationSmsPurpose;
  to: string;
  body: string;
  from?: string | null;
  messagingServiceSid?: string | null;
  brokerageId?: string | null;
  leadId?: string | null;
  recipientUserId?: string | null;
}

export interface SendNotificationSmsResult {
  queued: boolean;
  sid?: string;
  logId?: string;
}

/**
 * Send an internal notification SMS (to agents, owners, escalation targets) and
 * persist a row in `notification_logs` so the Twilio status webhook can later
 * stamp it with the final delivery state. On Twilio send failure the original
 * error is rethrown to preserve existing caller behavior, but the failure is
 * still logged first.
 */
export async function sendNotificationSms(
  opts: SendNotificationSmsInput,
): Promise<SendNotificationSmsResult> {
  let queued = false;
  let sid: string | undefined;
  let sendError: unknown;

  try {
    const result = await sendSms({
      to: opts.to,
      body: opts.body,
      from: opts.from ?? undefined,
      messagingServiceSid: opts.messagingServiceSid ?? null,
    });
    queued = result.queued;
    sid = result.sid;
  } catch (err) {
    sendError = err;
  }

  let logId: string | undefined;
  try {
    const errorMessage = sendError
      ? sendError instanceof Error
        ? sendError.message
        : String(sendError)
      : queued
        ? null
        : "SMS not queued (Twilio not configured)";

    const [row] = await db
      .insert(notificationLogs)
      .values({
        leadId: opts.leadId ?? null,
        brokerageId: opts.brokerageId ?? null,
        recipientUserId: opts.recipientUserId ?? null,
        recipientPhone: opts.to,
        purpose: opts.purpose,
        channel: "sms",
        status: queued ? "sent" : "failed",
        twilioSid: sid ?? null,
        errorMessage,
        deliveryStatus: queued ? "queued" : null,
        deliveryUpdatedAt: queued ? new Date() : null,
      })
      .returning({ id: notificationLogs.id });
    logId = row?.id;
  } catch (logErr) {
    console.error(
      "[notification-sms-log] Failed to record delivery row:",
      logErr instanceof Error ? logErr.message : logErr,
    );
  }

  if (sendError) throw sendError;
  return { queued, sid, logId };
}
