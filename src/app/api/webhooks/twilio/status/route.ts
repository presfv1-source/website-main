import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  leads,
  smsQueue,
  messages,
  notificationLogs,
  brokerages,
  users,
  processedSmsSids,
} from "@/lib/db/schema";
import { eq, and, or, sql } from "drizzle-orm";
import { validateTwilioSignature } from "@/lib/twilio-validate";
import { rateLimitByIp } from "@/lib/rate-limit";
import { recordLeadEvent } from "@/lib/events/lead-events";
import { sendNotificationSms } from "@/lib/notifications/sms-delivery-log";

const COMMITTED_OR_WORKING_STATES = new Set([
  "committed",
  "awaiting_commitment",
  "awaiting_agent_contact",
  "reschedule_requested",
  "human_owned",
  "handed_off",
]);

const COMMITTED_OR_WORKING_OWNERSHIP = new Set([
  "human_owned",
]);

export type StatusResolveSource =
  | "messages_sid"
  | "notification_sid"
  | "metadata_sid"
  | "phone_fallback"
  | "none";

export interface StatusResolveResult {
  leadId: string | null;
  brokerageId: string | null;
  matchedVia: StatusResolveSource;
}

export async function resolveOwners(
  messageSid: string,
  toNumber: string | undefined,
): Promise<StatusResolveResult> {
  // Priority 1: messages.twilioSid
  const [msgRow] = await db
    .select({ leadId: messages.leadId, brokerageId: messages.brokerageId })
    .from(messages)
    .where(eq(messages.twilioSid, messageSid))
    .limit(1);
  if (msgRow) {
    return {
      leadId: msgRow.leadId,
      brokerageId: msgRow.brokerageId,
      matchedVia: "messages_sid",
    };
  }

  // Priority 2: notification_logs.twilioSid (carries leadId/brokerageId)
  const [notifRow] = await db
    .select({ leadId: notificationLogs.leadId, brokerageId: notificationLogs.brokerageId })
    .from(notificationLogs)
    .where(eq(notificationLogs.twilioSid, messageSid))
    .limit(1);
  if (notifRow) {
    return {
      leadId: notifRow.leadId,
      brokerageId: notifRow.brokerageId,
      matchedVia: "notification_sid",
    };
  }

  // Priority 3: metadata-based — some legacy paths stored the Twilio SID
  // inside messages.metadata.twilioSid (or .sid) instead of the dedicated
  // twilioSid column. Match on either key so we never lose attribution.
  const [metaRow] = await db
    .select({ leadId: messages.leadId, brokerageId: messages.brokerageId })
    .from(messages)
    .where(
      or(
        sql`${messages.metadata}->>'twilioSid' = ${messageSid}`,
        sql`${messages.metadata}->>'sid' = ${messageSid}`,
      )!,
    )
    .limit(1);
  if (metaRow) {
    return {
      leadId: metaRow.leadId,
      brokerageId: metaRow.brokerageId,
      matchedVia: "metadata_sid",
    };
  }

  // Priority 4: phone fallback. ONLY safe if we can also identify the brokerage
  // by the From number on the callback (i.e. the brokerage's twilioFromNumber).
  // We use the brokerage to scope the lead lookup so we never cross tenants.
  if (toNumber) {
    // The status callback fires with To = the lead's phone (since this was
    // outbound). To find the brokerage, we use the From which Twilio includes
    // as the Twilio sender; status callbacks include both From and To.
    return { leadId: null, brokerageId: null, matchedVia: "phone_fallback" };
  }

  return { leadId: null, brokerageId: null, matchedVia: "none" };
}

async function resolveBrokerageByFrom(fromNumber: string | undefined): Promise<string | null> {
  if (!fromNumber) return null;
  const [b] = await db
    .select({ id: brokerages.id })
    .from(brokerages)
    .where(eq(brokerages.twilioFromNumber, fromNumber))
    .limit(1);
  return b?.id ?? null;
}

async function tryClaimOwnerNotify(messageSid: string): Promise<boolean> {
  const key = `status-notify:${messageSid}`;
  try {
    const result = await db
      .insert(processedSmsSids)
      .values({ sid: key })
      .onConflictDoNothing();
    return (result.rowCount ?? 0) > 0;
  } catch (err) {
    console.error("[twilio-status] owner-notify claim failed:", err);
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimitByIp(req, 200, 60_000);
    if (!rl.allowed) {
      console.warn("[twilio-status] Rate limited");
      return NextResponse.json({ ok: true, rateLimited: true }, { status: 200 });
    }

    const formData = await req.formData();
    const payload: Record<string, string> = {};
    formData.forEach((value, key) => {
      payload[key] = String(value);
    });

    const twilioSignature = req.headers.get("x-twilio-signature");
    const proto = req.headers.get("x-forwarded-proto") ?? "https";
    const host =
      req.headers.get("x-forwarded-host") ??
      req.headers.get("host") ??
      req.nextUrl.host;
    const webhookUrl = `${proto}://${host}/api/webhooks/twilio/status`;

    const isValid = await validateTwilioSignature(
      webhookUrl,
      payload,
      twilioSignature,
    );
    if (!isValid) {
      console.warn("[twilio-status] Invalid signature — rejecting request");
      return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
    }

    const messageSid = payload.MessageSid;
    const messageStatus = payload.MessageStatus;

    if (!messageSid || !messageStatus) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    console.info(
      `[twilio-status] MessageSid=${messageSid} Status=${messageStatus}`,
    );

    const now = new Date();

    const deliveryFailed =
      messageStatus === "failed" || messageStatus === "undelivered";
    const errorCode = payload.ErrorCode ?? "unknown";
    const errorMessage = payload.ErrorMessage ?? `Delivery ${messageStatus}`;
    const deliveryErrorText = deliveryFailed
      ? `${errorCode} - ${errorMessage}`
      : null;

    // Always update messages + notification_logs that match the SID.
    await db
      .update(messages)
      .set({
        deliveryStatus: messageStatus,
        deliveryUpdatedAt: now,
        ...(deliveryFailed ? { deliveryError: deliveryErrorText! } : {}),
      })
      .where(eq(messages.twilioSid, messageSid));

    await db
      .update(notificationLogs)
      .set({
        deliveryStatus: messageStatus,
        deliveryUpdatedAt: now,
        ...(deliveryFailed
          ? {
              deliveryError: deliveryErrorText!,
              status: "failed",
              errorMessage: deliveryErrorText!,
            }
          : {}),
      })
      .where(eq(notificationLogs.twilioSid, messageSid));

    if (messageStatus === "sent" || messageStatus === "delivered") {
      await db
        .update(smsQueue)
        .set({ status: "sent", updatedAt: now })
        .where(eq(smsQueue.twilioSid, messageSid));
    }

    if (!deliveryFailed) {
      return NextResponse.json({ received: true });
    }

    // Failure path — strict resolution order before owner notify.
    await db
      .update(smsQueue)
      .set({
        status: "failed",
        errorMessage: `${messageStatus}: ${errorCode} - ${errorMessage}`,
        updatedAt: now,
      })
      .where(eq(smsQueue.twilioSid, messageSid));

    let resolved = await resolveOwners(messageSid, payload.To);

    // Phone fallback path — must be scoped by brokerage (matched by From sender).
    if (resolved.matchedVia === "phone_fallback") {
      const brokerageId = await resolveBrokerageByFrom(payload.From);
      if (brokerageId && payload.To) {
        const [phoneLead] = await db
          .select({ id: leads.id, brokerageId: leads.brokerageId })
          .from(leads)
          .where(and(eq(leads.brokerageId, brokerageId), eq(leads.phone, payload.To)))
          .limit(1);
        if (phoneLead) {
          resolved = {
            leadId: phoneLead.id,
            brokerageId: phoneLead.brokerageId,
            matchedVia: "phone_fallback",
          };
        }
      }
    }

    if (!resolved.leadId || !resolved.brokerageId) {
      console.info(
        `[twilio-status] Could not resolve lead for failed sid=${messageSid} to=${payload.To ?? "?"}`,
      );
      try {
        const { sendInternalAlert } = await import("@/lib/email");
        await sendInternalAlert(
          "Twilio SMS Delivery Failed",
          `MessageSid: ${messageSid}\nTo: ${payload.To ?? "unknown"}\nFrom: ${payload.From ?? "unknown"}\nStatus: ${messageStatus}\nError: ${errorCode} - ${errorMessage}\nLead: unresolved`,
          { immediate: true, twilioErrorCode: errorCode },
        );
      } catch {
        /* non-blocking */
      }
      return NextResponse.json({ received: true, unresolved: true });
    }

    // Update lead metadata + emit event.
    const [leadRow] = await db
      .select()
      .from(leads)
      .where(eq(leads.id, resolved.leadId))
      .limit(1);

    if (!leadRow) {
      return NextResponse.json({ received: true, unresolved: true });
    }

    const existingMetadata = (leadRow.metadata as Record<string, unknown>) ?? {};
    const lastDeliveryFailure = {
      messageSid,
      status: messageStatus,
      errorCode,
      errorMessage,
      timestamp: now.toISOString(),
      matchedVia: resolved.matchedVia,
    };

    // Only set needsActionReason for committed / agent-working leads, leaving
    // ai_owned conversations to handle their own retry logic.
    const isCommittedOrWorking =
      COMMITTED_OR_WORKING_STATES.has(leadRow.conversationState ?? "") ||
      COMMITTED_OR_WORKING_OWNERSHIP.has(leadRow.ownershipState);

    const updates: Record<string, unknown> = {
      metadata: { ...existingMetadata, lastDeliveryFailure },
      updatedAt: now,
    };
    if (isCommittedOrWorking) {
      updates.needsActionReason = "failed_sms_delivery";
    }

    await db.update(leads).set(updates).where(eq(leads.id, leadRow.id));

    try {
      const { sendInternalAlert } = await import("@/lib/email");
      await sendInternalAlert(
        "Twilio SMS Delivery Failed",
        `MessageSid: ${messageSid}\nTo: ${payload.To ?? "unknown"}\nFrom: ${payload.From ?? "unknown"}\nStatus: ${messageStatus}\nError: ${errorCode} - ${errorMessage}\nLead: ${leadRow.name ?? leadRow.phone}`,
        { immediate: true, twilioErrorCode: errorCode, leadId: leadRow.id },
      );
    } catch {
      /* non-blocking */
    }

    await recordLeadEvent({
      leadId: leadRow.id,
      brokerageId: leadRow.brokerageId,
      type: "sms.failed",
      actor: "system",
      metadata: { ...lastDeliveryFailure, conversationState: leadRow.conversationState ?? null },
    });

    // Owner notification — only for COMMITTED/AGENT_WORKING leads, deduped per MessageSid.
    if (isCommittedOrWorking) {
      const claimed = await tryClaimOwnerNotify(messageSid);
      if (!claimed) {
        console.info(
          `[twilio-status] owner-notify already sent for sid=${messageSid}, skipping`,
        );
      } else {
        const [brokerage] = await db
          .select()
          .from(brokerages)
          .where(eq(brokerages.id, leadRow.brokerageId))
          .limit(1);
        const ownerCandidates = await db
          .select({ id: users.id, phone: users.phone, role: users.role })
          .from(users)
          .where(
            and(eq(users.brokerageId, leadRow.brokerageId), eq(users.isActive, true)),
          );
        const owner =
          ownerCandidates.find((u) => u.role === "owner" && u.phone) ??
          ownerCandidates.find((u) => u.role === "broker_pro" && u.phone) ??
          ownerCandidates.find((u) => u.role === "broker" && u.phone);

        if (owner?.phone && brokerage?.twilioFromNumber) {
          const leadName = leadRow.name ?? leadRow.phone;
          const body = `LeadHandler alert: SMS to ${leadName} could not be delivered (${errorCode}). The lead is committed/working with an agent — please follow up directly.`;
          try {
            await sendNotificationSms({
              purpose: "agent_needs_action",
              to: owner.phone,
              body,
              from: brokerage.twilioFromNumber,
              brokerageId: leadRow.brokerageId,
              leadId: leadRow.id,
              recipientUserId: owner.id,
            });
          } catch (err) {
            console.warn(
              "[twilio-status] owner notify failed:",
              err instanceof Error ? err.message : err,
            );
          }
        }
      }
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error(
      "[twilio-status]",
      err instanceof Error ? err.message : err,
    );
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
