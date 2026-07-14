import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireAuth, requireAgentLeadAccess } from "@/lib/guards";
import { getLeadWithMessages } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { leads, ownershipAuditLog, messages } from "@/lib/db/schema";
import { eq, asc } from "drizzle-orm";
import { computeNba } from "@/lib/nba/engine";
import { appendNbaHistory, buildNbaHistoryEntry } from "@/lib/nba/history";
import { computeLeadScore } from "@/lib/pipeline/scoring";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const deny = requireAuth(session);
    if (deny) return deny;

    const { id } = await params;
    const leadWithMessages = await getLeadWithMessages(id);
    if (!leadWithMessages) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(leadWithMessages, session!);
    if (accessDeny) return accessDeny;

    if (leadWithMessages.ownershipState === "ai_owned") {
      return NextResponse.json({ success: true, message: "Lead already AI-owned" });
    }

    const prevOwnership = leadWithMessages.ownershipState ?? "human_owned";

    await db
      .update(leads)
      .set({
        ownershipState: "ai_owned",
        conversationState: "ai_conversing",
        needsActionReason: null,
        ownershipChangedAt: new Date(),
        ownershipChangedBy: session!.dbUserId ?? null,
        updatedAt: new Date(),
      })
      .where(eq(leads.id, id));

    await db.insert(ownershipAuditLog).values({
      leadId: id,
      changedBy: session!.dbUserId ?? null,
      changedByName: session!.name ?? null,
      fromState: prevOwnership,
      toState: "ai_owned",
      notes: "agent_returned_to_ai",
    });

    const leadMessages = leadWithMessages.messages ?? [];
    const inboundMessages = leadMessages.filter((m) => m.direction === "inbound");

    const lastInbound = inboundMessages[inboundMessages.length - 1];
    const lastInboundMinutesAgo = lastInbound?.createdAt
      ? Math.round((Date.now() - new Date(lastInbound.createdAt).getTime()) / 60000)
      : null;

    const leadForNba = {
      ...leadWithMessages,
      name: leadWithMessages.name ?? "Unknown",
      ownershipState: "ai_owned" as const,
      conversationState: "ai_conversing",
      ownershipChangedAt: new Date(),
      metadata: (leadWithMessages.metadata ?? {}) as Record<string, unknown>,
      propertyInterest: leadWithMessages.propertyInterest ?? undefined,
    };
    const score = computeLeadScore(leadForNba as unknown as Parameters<typeof computeLeadScore>[0]);
    const nbaResult = computeNba({
      lead: leadForNba as unknown as Parameters<typeof computeNba>[0]["lead"],
      messageCount: leadMessages.length,
      inboundCount: inboundMessages.length,
      lastInboundMinutesAgo,
      lastAgentActivityMinutesAgo: null,
      handoffThreshold: 60,
      escalationMinutes: 30,
    });

    await db
      .update(leads)
      .set({
        nbaAction: nbaResult.action,
        nbaReason: nbaResult.reason,
        nbaComputedAt: new Date(),
        missingFields: score.missingFields,
        riskLevel: nbaResult.riskLevel,
        qualificationPct: nbaResult.qualificationPct,
        updatedAt: new Date(),
      })
      .where(eq(leads.id, id));

    await appendNbaHistory(id, buildNbaHistoryEntry(nbaResult.action, nbaResult.reason, nbaResult.riskLevel, nbaResult.qualificationPct));

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[return-to-ai POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
