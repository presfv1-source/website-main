import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireAuth, requireAgentLeadAccess } from "@/lib/guards";
import { getLeadById, getBrokerageById } from "@/lib/db/queries";
import { runAiFollowUp } from "@/lib/leads/ai-follow-up";

/**
 * POST /api/v2/leads/:id/ai-follow-up
 *
 * Runs the AI follow-up action for the lead. The server picks the right
 * action based on canonical state (commitment nudge, qualifying question,
 * re-engagement, etc) and either sends a contextual SMS or returns a
 * structured `{ sent:false, reason, reasonCode }`.
 */
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getSession();
    const deny = requireAuth(session);
    if (deny) return deny;

    const { id } = await params;
    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json(
        { success: false, error: "Lead not found" },
        { status: 404 },
      );
    }

    const accessDeny = requireAgentLeadAccess(lead, session!);
    if (accessDeny) return accessDeny;

    const brokerage = await getBrokerageById(lead.brokerageId);
    if (!brokerage) {
      return NextResponse.json(
        { success: false, error: "Brokerage not found" },
        { status: 404 },
      );
    }

    const result = await runAiFollowUp(lead, brokerage);
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    console.error("[ai-follow-up POST]", err);
    return NextResponse.json(
      {
        success: false,
        error: "Internal error",
        data: {
          sent: false,
          reason: "Internal error — please retry.",
          reasonCode: "internal_error",
        },
      },
      { status: 500 },
    );
  }
}
