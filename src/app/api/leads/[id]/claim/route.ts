import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getLeadById } from "@/lib/db/queries";
import { claimLeadAtomic } from "@/lib/notifications/claim";

/**
 * One-click lead claim. The owner-notification SMS links here (via the
 * `/app/claim` page). Whoever taps it — and is signed in — is assigned the
 * lead: first-clicker-wins, ownership flips to human_owned, and the calendar
 * hold is booked onto their calendar. No agent-picker, no extra steps.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session?.dbUserId) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }
    if (lead.brokerageId !== session.brokerageId) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const me = session.dbUserId;

    // Idempotent: already mine → success without re-doing side effects.
    if (lead.assignedAgentId === me) {
      return NextResponse.json({ success: true, data: { leadId: id, alreadyMine: true } });
    }

    const claimed = await claimLeadAtomic({ leadId: id, agentId: me });
    if (!claimed.claimed) {
      if (claimed.error === "unauthorized") {
        return NextResponse.json(
          { success: false, error: "You are no longer eligible to claim this lead." },
          { status: 403 },
        );
      }
      return NextResponse.json(
        { success: false, error: "already_claimed", data: { leadId: id, claimerName: claimed.claimerName ?? null } },
        { status: 409 }
      );
    }

    return NextResponse.json({ success: true, data: { leadId: id, claimed: !claimed.alreadyMine, alreadyMine: claimed.alreadyMine === true } });
  } catch (err) {
    console.error("[leads/:id/claim]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
