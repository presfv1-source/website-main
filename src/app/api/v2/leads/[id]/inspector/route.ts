import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { getLeadById, getOwnershipHistory } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { overrideLogs } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const { id } = await params;

    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    if (lead.brokerageId !== session!.brokerageId) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const [ownershipHistory, overrideHistory] = await Promise.all([
      getOwnershipHistory(id),
      db
        .select()
        .from(overrideLogs)
        .where(eq(overrideLogs.leadId, id))
        .orderBy(desc(overrideLogs.createdAt))
        .limit(50),
    ]);

    const stateSnapshot = {
      id: lead.id,
      name: lead.name,
      phone: lead.phone,
      status: lead.status,
      ownershipState: lead.ownershipState,
      conversationState: lead.conversationState,
      nbaAction: lead.nbaAction,
      nbaReason: lead.nbaReason,
      nbaComputedAt: lead.nbaComputedAt?.toISOString() ?? null,
      riskLevel: lead.riskLevel,
      riskLevelReason: lead.riskLevelReason,
      qualificationPct: lead.qualificationPct,
      blockers: lead.blockers,
      aiScore: lead.aiScore,
      aiSummary: lead.aiSummary,
      outcomeType: lead.outcomeType,
      outcomeNote: lead.outcomeNote,
      assignedAgentId: lead.assignedAgentId,
      assignedAgentName: lead.agent?.name ?? null,
      playbookName: lead.playbookName,
      createdAt: lead.createdAt.toISOString(),
      updatedAt: lead.updatedAt.toISOString(),
    };

    return NextResponse.json({
      success: true,
      data: {
        stateSnapshot,
        nbaHistory: lead.nbaHistory ?? [],
        decisionOutcomes: lead.decisionOutcomes ?? [],
        handoffSnapshot: lead.handoffPacketSnapshot ?? null,
        ownershipHistory: ownershipHistory.map((h) => ({
          id: h.id,
          fromState: h.fromState,
          toState: h.toState,
          changedByName: h.changedByName,
          notes: h.notes,
          createdAt: h.createdAt?.toISOString() ?? null,
        })),
        overrideLogs: overrideHistory.map((o) => ({
          id: o.id,
          humanAction: o.humanAction,
          humanActionDetail: o.humanActionDetail,
          overriddenNbaAction: o.overriddenNbaAction,
          overriddenNbaReason: o.overriddenNbaReason,
          leadSource: o.leadSource,
          createdAt: o.createdAt.toISOString(),
        })),
      },
    });
  } catch (err) {
    console.error("[inspector GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
