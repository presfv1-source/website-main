import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionToken } from "@/lib/auth";
import { requireAuth, requireActiveSubscription, requireAgentLeadAccess } from "@/lib/guards";
import { isBrokerOrAbove } from "@/lib/roles";
import { sendSms } from "@/lib/sms";
import { canSendOutbound, type CanSendOutboundReason } from "@/lib/sms/can-send-outbound";
import { getLeadById, getBrokerageById, insertMessage, updateLead } from "@/lib/db/queries";

function blockedMessage(reason: CanSendOutboundReason): string {
  switch (reason) {
    case "messaging_paused":
      return "Messaging is paused for this brokerage.";
    case "lead_opted_out":
    case "tenant_opted_out":
      return "This lead has opted out of SMS messages.";
    case "consent_opted_out":
      return "This lead's consent status is opted-out.";
    case "consent_unknown_no_override":
      return "Imported lead has unknown SMS consent. Enable the import-consent override in Settings or capture explicit consent before texting.";
    default:
      return "Outbound message blocked by compliance gate.";
  }
}

const postSchema = z.object({
  leadId: z.string().uuid(),
  body: z.string().min(1),
  brokerApprovedAi: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionToken(request);
    const deny = requireAuth(session);
    if (deny) return deny;
    const subDeny = requireActiveSubscription(session);
    if (subDeny) return subDeny;

    const parsed = postSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: { code: "VALIDATION_ERROR", message: parsed.error.message } },
        { status: 400 }
      );
    }

    const { leadId, body, brokerApprovedAi } = parsed.data;

    const lead = await getLeadById(leadId);
    if (!lead) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Lead not found" } },
        { status: 404 }
      );
    }

    const accessDeny = requireAgentLeadAccess(lead, session!);
    if (accessDeny) return accessDeny;

    if (lead.optedOut) {
      return NextResponse.json(
        { success: false, error: { code: "OPTED_OUT", message: "Lead has opted out of messages. They must reply START to re-subscribe." } },
        { status: 422 }
      );
    }

    const brokerage = await getBrokerageById(lead.brokerageId);
    if (!brokerage) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Brokerage not found" } },
        { status: 404 }
      );
    }

    if (brokerage.messagingPaused) {
      return NextResponse.json(
        { success: false, error: { code: "MESSAGING_PAUSED", message: "Messaging is paused for this brokerage. Contact your platform admin." } },
        { status: 422 }
      );
    }

    const messagingServiceSid = brokerage.twilioMessagingServiceSid ?? null;
    if (!brokerage.twilioFromNumber && !messagingServiceSid) {
      return NextResponse.json(
        { success: false, error: { code: "CONFIG_ERROR", message: "Business texting is not set up for this brokerage yet." } },
        { status: 422 }
      );
    }

    const sendGate = await canSendOutbound({
      leadId,
      brokerageId: lead.brokerageId,
      sendingNumber: brokerage.twilioFromNumber ?? null,
    });
    if (!sendGate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "OUTBOUND_BLOCKED",
            message: blockedMessage(sendGate.reason),
            reason: sendGate.reason,
          },
        },
        { status: 422 }
      );
    }

    // Production-only: legacy test leads are never permitted to send.
    if (lead.isTest) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "TEST_LEAD_BLOCKED",
            message: "This lead is flagged as a test lead and cannot be messaged in production.",
          },
        },
        { status: 422 },
      );
    }

    const smsResult = await sendSms({
      to: lead.phone,
      from: brokerage.twilioFromNumber ?? undefined,
      messagingServiceSid: messagingServiceSid ?? undefined,
      body,
      leadId: lead.id,
    });

    // If the central sender refused the send (null result = provider block), surface
    // an explicit error rather than inserting a phantom "sent" message record.
    if (!smsResult) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "SEND_FAILED",
            message: "Message could not be delivered. Check business texting setup, sender approval, and billing status.",
          },
        },
        { status: 422 },
      );
    }

    const message = await insertMessage({
      leadId,
      brokerageId: lead.brokerageId,
      direction: "outbound",
      body,
      fromNumber: brokerage.twilioFromNumber ?? undefined,
      toNumber: lead.phone,
      twilioSid: smsResult?.sid,
      sentByUserId: session!.dbUserId,
      metadata: (brokerApprovedAi && isBrokerOrAbove(session!.effectiveRole ?? session!.role)) ? { broker_approved_ai: true, broker_user_id: session!.dbUserId ?? null } : {},
    });

    const meta = (lead.metadata ?? {}) as Record<string, unknown>;
    const pending = Array.isArray(meta.pendingHumanQuestions) ? meta.pendingHumanQuestions : [];

    const isHumanOwned = lead.ownershipState === "human_owned";
    const isFirstAgentReply = isHumanOwned && !lead.agentFirstReplyAt;

    if (pending.length > 0) {
      const { pendingHumanQuestions: _, ...cleanMeta } = meta;
      const criticalUpdates: Parameters<typeof updateLead>[1] = {
        metadata: cleanMeta,
        lastContactAt: new Date(),
      };
      if (lead.needsActionReason === "agent_question_pending") {
        criticalUpdates.needsActionReason = null;
      }
      await updateLead(leadId, criticalUpdates);

      if (isFirstAgentReply) {
        updateLead(leadId, { agentFirstReplyAt: new Date(), agentReplyCount: 1 })
          .catch((err) => console.error("[messages/send] agentFirstReplyAt update failed:", err));
      } else if (isHumanOwned && lead.agentFirstReplyAt) {
        updateLead(leadId, { agentReplyCount: (lead.agentReplyCount ?? 0) + 1 })
          .catch((err) => console.error("[messages/send] agentReplyCount update failed:", err));
      }
    } else {
      if (isFirstAgentReply) {
        updateLead(leadId, {
          agentFirstReplyAt: new Date(),
          agentReplyCount: 1,
          lastContactAt: new Date(),
        }).catch((err) => console.error("[messages/send] agentFirstReplyAt update failed:", err));
      } else if (isHumanOwned && lead.agentFirstReplyAt) {
        updateLead(leadId, {
          agentReplyCount: (lead.agentReplyCount ?? 0) + 1,
          lastContactAt: new Date(),
        }).catch((err) => console.error("[messages/send] agentReplyCount update failed:", err));
      }
    }

    return NextResponse.json({ success: true, data: message });
  } catch (err) {
    console.error("[messages/send POST]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to send message" } },
      { status: 500 }
    );
  }
}
