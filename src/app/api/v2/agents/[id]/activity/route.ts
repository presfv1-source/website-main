import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole, requireUserInBrokerage } from "@/lib/guards";
import { getUserById, getAgentActivity } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const { id } = await params;
    const agent = await getUserById(id);
    if (!agent) {
      return NextResponse.json(
        { success: false, error: { message: "Agent not found" } },
        { status: 404 }
      );
    }
    const brokerageDeny = requireUserInBrokerage(agent, session!);
    if (brokerageDeny) return brokerageDeny;
    if (!agent.brokerageId) {
      return NextResponse.json(
        { success: false, error: { message: "Agent has no brokerage" } },
        { status: 400 }
      );
    }

    const url = new URL(request.url);
    const days = Math.max(1, Math.min(365, Number(url.searchParams.get("days")) || 30));

    const data = await getAgentActivity(agent.brokerageId, agent.id, { windowDays: days });
    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error("[agents/:id/activity GET]", err);
    return NextResponse.json(
      { success: false, error: { message: "Internal error" } },
      { status: 500 }
    );
  }
}
