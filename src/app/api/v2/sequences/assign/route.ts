import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  getSequenceById,
  getLeadById,
  assignLeadToSequence,
  getActiveLeadSequence,
  cancelLeadSequences,
  resolveBrokerage,
} from "@/lib/db/queries";

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (!body || !body.leadId || !body.sequenceId) {
      return NextResponse.json(
        { success: false, error: "leadId and sequenceId are required" },
        { status: 400 }
      );
    }

    const brokerage = await resolveBrokerage(session.userId);

    const sequence = await getSequenceById(body.sequenceId);
    if (!sequence || sequence.brokerageId !== brokerage.id) {
      return NextResponse.json({ success: false, error: "Sequence not found" }, { status: 404 });
    }

    if (!sequence.isActive) {
      return NextResponse.json({ success: false, error: "Sequence is inactive" }, { status: 400 });
    }

    const lead = await getLeadById(body.leadId);
    if (!lead || lead.brokerageId !== brokerage.id) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const existingActive = await getActiveLeadSequence(body.leadId);
    if (existingActive) {
      await cancelLeadSequences(body.leadId);
    }

    const steps = (sequence.steps ?? []) as { delayMinutes: number; messageTemplate: string }[];
    const firstDelay = steps.length > 0 ? steps[0].delayMinutes : 1440;

    const leadSequence = await assignLeadToSequence(body.leadId, body.sequenceId, firstDelay);

    return NextResponse.json({ success: true, data: leadSequence }, { status: 201 });
  } catch (err) {
    console.error("[sequences/assign POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
