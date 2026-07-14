import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { resolveBrokerage, getAgentTeamPerformance, getBrokerageById } from "@/lib/db/queries";
import { getEffectivePolicy } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const url = new URL(request.url);
    const days = Math.max(1, Math.min(365, Number(url.searchParams.get("days")) || 30));

    const brokerage = await resolveBrokerage(session!.userId);
    const fullBrokerage = await getBrokerageById(brokerage.id);
    const policy = getEffectivePolicy(fullBrokerage ?? { policy: null });

    const data = await getAgentTeamPerformance(brokerage.id, {
      windowDays: days,
      callbackSlaMins: policy.callbackSlaMins,
    });

    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error("[agents/team-performance GET]", err);
    return NextResponse.json(
      { success: false, error: { message: "Internal error" } },
      { status: 500 }
    );
  }
}
