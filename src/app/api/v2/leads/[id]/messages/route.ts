import { NextRequest, NextResponse } from "next/server";
import { getSession, getDemoEnabled } from "@/lib/auth";
import { appendDemoOutboundMessage, getDemoLeadById, getDemoMessages } from "@/lib/demo/data";
import { getLeadMessages, getLeadById, insertMessage, getBrokerageById } from "@/lib/db/queries";
import { requireAuth, requireAgentLeadAccess } from "@/lib/guards";
import { sendSms } from "@/lib/sms";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    // Demo mode — serve the in-memory demo thread, no DB.
    if (await getDemoEnabled(session)) {
      if (!getDemoLeadById(id)) {
        return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
      }
      return NextResponse.json({ success: true, data: getDemoMessages(id) });
    }

    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session);
    if (accessDeny) return accessDeny;

    const limit = Math.min(200, Math.max(1, parseInt(new URL(request.url).searchParams.get("limit") || "50", 10)));
    const messages = await getLeadMessages(id, limit);

    return NextResponse.json({ success: true, data: messages });
  } catch (err) {
    console.error("[messages GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || !body.body) {
      return NextResponse.json({ success: false, error: "body is required" }, { status: 400 });
    }

    // Demo mode — append to the in-memory demo thread, no SMS, no DB.
    if (await getDemoEnabled(session)) {
      if (!getDemoLeadById(id)) {
        return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
      }
      const demoMsg = appendDemoOutboundMessage(id, String(body.body));
      return NextResponse.json({ success: true, data: demoMsg }, { status: 201 });
    }

    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session);
    if (accessDeny) return accessDeny;

    const brokerage = await getBrokerageById(lead.brokerageId);

    if (brokerage?.messagingPaused) {
      return NextResponse.json(
        { success: false, error: "Messaging is paused for this brokerage" },
        { status: 403 }
      );
    }

    const fromNumber = brokerage?.twilioFromNumber;
    const messagingServiceSid = brokerage?.twilioMessagingServiceSid ?? null;

    if (!lead.phone) {
      return NextResponse.json(
        { success: false, error: "OUTBOUND_BLOCKED", reason: "no_destination" },
        { status: 422 },
      );
    }

    // Manual sends go through the SAME outbound gate as the AI. It enforces
    // tenant opt-outs, global suppression, consent state, messaging hours AND
    // that a usable sender exists (brokerage number / messaging service /
    // platform env fallback). Gating unconditionally — rather than only when a
    // brokerage-level number is set — closes a hole where a brokerage relying
    // on the env-level sender skipped the gate entirely, and prevents recording
    // a phantom "sent" message when nothing could actually go out.
    const gate = await canSendOutbound({
      leadId: lead.id,
      brokerageId: lead.brokerageId,
      sendingNumber: fromNumber ?? null,
    });
    if (!gate.allowed) {
      console.warn(
        `[messages POST] gate_drop reason=${gate.reason} brokerageId=${lead.brokerageId} leadId=${lead.id}`,
      );
      return NextResponse.json(
        {
          success: false,
          error: "OUTBOUND_BLOCKED",
          reason: gate.reason,
          detail: gate.detail,
        },
        { status: 422 },
      );
    }

    const smsResult = await sendSms({
      to: lead.phone,
      from: fromNumber ?? undefined,
      messagingServiceSid,
      body: body.body,
      leadId: lead.id,
    });

    // sendSms returns null when the provider isn't actually configured. Record
    // the honest delivery state so the timeline never shows a phantom "sent".
    const twilioSid = smsResult?.sid;
    const message = await insertMessage({
      leadId: id,
      brokerageId: lead.brokerageId,
      direction: "outbound",
      body: body.body,
      fromNumber: fromNumber ?? undefined,
      toNumber: lead.phone,
      twilioSid,
      deliveryStatus: twilioSid ? "sent" : "failed",
      isAiGenerated: body.isAiGenerated ?? false,
      sentByUserId: session.dbUserId ?? body.sentByUserId,
    });

    return NextResponse.json({ success: true, data: message }, { status: 201 });
  } catch (err) {
    console.error("[messages POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
