import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireAuth } from "@/lib/guards";
import { getDashboardStats, getLeadsByDay, getRecentActivity, getLeadsForBrokerage, getAgentsForBrokerage, resolveBrokerage, NO_MATCH_AGENT_ID } from "@/lib/db/queries";

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireAuth(session);
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    const brokerageId = brokerage.id;

    // Agent role: scope to assigned leads only. Broker/owner: brokerage-wide.
    const effectiveRole = session!.effectiveRole ?? session!.role;
    const agentId =
      effectiveRole === "agent"
        ? session!.dbUserId ?? session!.agentId ?? NO_MATCH_AGENT_ID
        : null;
    const agentScopedOpts = agentId ? { agentId } : undefined;

    const [stats, leadsByDay, activity, recentLeads, agents] = await Promise.all([
      getDashboardStats(brokerageId, agentScopedOpts),
      getLeadsByDay(brokerageId, 7, agentScopedOpts),
      getRecentActivity(brokerageId, 10, agentScopedOpts),
      getLeadsForBrokerage(brokerageId, { limit: 10, ...(agentId ? { agentId } : {}) }),
      getAgentsForBrokerage(brokerageId),
    ]);

    return NextResponse.json({
      success: true,
      data: { stats, leadsByDay, activity: activity ?? [], recentLeads, agents },
    });
  } catch (err) {
    console.error("[dashboard]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
