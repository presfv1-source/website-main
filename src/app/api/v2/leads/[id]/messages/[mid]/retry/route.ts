import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { getLeadById, getBrokerageById } from "@/lib/db/queries";
import { requireAgentLeadAccess } from "@/lib/guards";
import { sendSms } from "@/lib/sms";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; mid: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id: leadId, mid } = await params;

    const lead = await getLeadById(leadId);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session);
    if (accessDeny) return accessDeny;

    if (!mid) {
      return NextResponse.json({ success: false, error: "Invalid message id" }, { status: 400 });
    }
    const messageId = mid;

    const [message] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
    if (!message || message.leadId !== leadId) {
      return NextResponse.json({ success: false, error: "Message not found" }, { status: 404 });
    }
    if (message.direction !== "outbound") {
      return NextResponse.json({ success: false, error: "Only outbound messages can be retried" }, { status: 400 });
    }
    const status = (message.deliveryStatus ?? "").toLowerCase();
    if (status !== "failed" && status !== "undelivered") {
      return NextResponse.json(
        { success: false, error: "Only failed or undelivered messages can be retried" },
        { status: 400 }
      );
    }

    const brokerage = await getBrokerageById(lead.brokerageId);
    if (brokerage?.messagingPaused) {
      return NextResponse.json(
        { success: false, error: "Messaging is paused for this brokerage" },
        { status: 403 }
      );
    }

    if (!lead.phone) {
      return NextResponse.json({ success: false, error: "Lead has no phone number" }, { status: 400 });
    }

    const fromNumber = brokerage?.twilioFromNumber;
    const messagingServiceSid = brokerage?.twilioMessagingServiceSid ?? null;
    if (!fromNumber && !messagingServiceSid) {
      return NextResponse.json(
        { success: false, error: "No Twilio sender configured for this brokerage" },
        { status: 400 }
      );
    }

    const retryGate = await canSendOutbound({
      leadId: lead.id,
      brokerageId: lead.brokerageId,
      sendingNumber: fromNumber ?? null,
    });
    if (!retryGate.allowed) {
      return NextResponse.json(
        { success: false, error: `Outbound blocked: ${retryGate.reason}` },
        { status: 422 }
      );
    }

    const smsResult = await sendSms({
      to: lead.phone,
      from: fromNumber ?? undefined,
      messagingServiceSid,
      body: message.body,
      leadId: lead.id,
    });

    if (!smsResult) {
      return NextResponse.json({ success: false, error: "Failed to send SMS" }, { status: 500 });
    }

    const [updated] = await db
      .update(messages)
      .set({
        twilioSid: smsResult.sid,
        deliveryStatus: smsResult.status,
        deliveryError: null,
      })
      .where(eq(messages.id, messageId))
      .returning();

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[messages retry POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
