import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { resolveBrokerage } from "@/lib/db/queries";
import { db } from "@/lib/db/index";
import { leads, agentTasks, brokerages } from "@/lib/db/schema";
import { eq, and, sql, gte, desc } from "drizzle-orm";
import { computeLeadScore } from "@/lib/pipeline/scoring";
import { buildHandoffPacket } from "@/lib/handoff/packet";

export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const effectiveRole = session.effectiveRole ?? session.role;
    if (effectiveRole !== "agent") {
      return NextResponse.json({ error: "Agent access required" }, { status: 403 });
    }

    const agentId = session.dbUserId ?? session.agentId;
    if (!agentId) {
      return NextResponse.json({ error: "No agent ID found" }, { status: 400 });
    }

    let brokerageId = session.brokerageId;
    if (!brokerageId) {
      const brokerage = await resolveBrokerage(session.userId);
      brokerageId = brokerage.id;
    }
    const [pilotState] = await db
      .select({
        messagingPaused: brokerages.messagingPaused,
        routingPaused: brokerages.routingPaused,
      })
      .from(brokerages)
      .where(eq(brokerages.id, brokerageId))
      .limit(1);

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(todayStart);
    weekStart.setDate(weekStart.getDate() - 7);

    const [
      statsResult,
      activeLeadsRows,
      recentHandoffRows,
      newQualifiedRows,
    ] = await Promise.all([
      db
        .select({
          leads_this_week: sql<number>`count(*) filter (where ${leads.createdAt} >= ${weekStart})::int`,
          conversions: sql<number>`count(*) filter (where ${leads.status} in ('converted','closed'))::int`,
          total_assigned: sql<number>`count(*)::int`,
          active_count: sql<number>`count(*) filter (where ${leads.status} not in ('converted','dead','closed','lost','do_not_contact'))::int`,
        })
        .from(leads)
        .where(and(eq(leads.brokerageId, brokerageId), eq(leads.assignedAgentId, agentId), sql`(${leads.isTest} = false OR ${leads.metadata}->>'isDemo' = 'true')`)),

      db
        .select({
          id: leads.id,
          name: leads.name,
          phone: leads.phone,
          status: leads.status,
          aiScore: leads.aiScore,
          aiSummary: leads.aiSummary,
          budget: leads.budget,
          timeline: leads.timeline,
          propertyInterest: leads.propertyInterest,
          nbaReason: leads.nbaReason,
          nbaAction: leads.nbaAction,
          riskLevel: leads.riskLevel,
          missingFields: leads.missingFields,
          lastContactAt: leads.lastContactAt,
          createdAt: leads.createdAt,
          needsActionReason: leads.needsActionReason,
          ownershipState: leads.ownershipState,
          ownershipChangedAt: leads.ownershipChangedAt,
          agentFirstReplyAt: leads.agentFirstReplyAt,
          agentOutcomeReported: leads.agentOutcomeReported,
          outcomeType: leads.outcomeType,
          qualificationPct: leads.qualificationPct,
          metadata: leads.metadata,
          conversationState: leads.conversationState,
          qualificationSummary: leads.qualificationSummary,
          email: leads.email,
          source: leads.source,
          sourceDetail: leads.sourceDetail,
          brokerageId: leads.brokerageId,
          assignedAgentId: leads.assignedAgentId,
          updatedAt: leads.updatedAt,
          handoffPacketSnapshot: leads.handoffPacketSnapshot,
          isTest: leads.isTest,
        })
        .from(leads)
        .where(
          and(
            eq(leads.brokerageId, brokerageId),
            eq(leads.assignedAgentId, agentId),
            sql`${leads.status} not in ('converted','dead','closed','lost','do_not_contact')`,
          )
        )
        .orderBy(desc(leads.aiScore))
        .limit(20),

      db
        .select({
          id: leads.id,
          name: leads.name,
          aiSummary: leads.aiSummary,
          aiScore: leads.aiScore,
          assignedAt: leads.assignedAt,
          autoAssigned: leads.autoAssigned,
          status: leads.status,
        })
        .from(leads)
        .where(
          and(
            eq(leads.brokerageId, brokerageId),
            eq(leads.assignedAgentId, agentId),
            eq(leads.autoAssigned, true),
          )
        )
        .orderBy(desc(leads.assignedAt))
        .limit(5),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(leads)
        .where(
          and(
            eq(leads.brokerageId, brokerageId),
            eq(leads.assignedAgentId, agentId),
            sql`(${leads.isTest} = false OR ${leads.metadata}->>'isDemo' = 'true')`,
            sql`${leads.status} in ('qualified','assigned')`,
            gte(leads.updatedAt, todayStart),
          )
        ),
    ]);

    const [avgResponseResult, committedTaskRows] = await Promise.all([
      db
        .select({
          avg_seconds: sql<number>`coalesce(avg(extract(epoch from (${leads.lastContactAt} - ${leads.createdAt})))::int, 0)`,
        })
        .from(leads)
        .where(
          and(
            eq(leads.brokerageId, brokerageId),
            eq(leads.assignedAgentId, agentId),
            sql`(${leads.isTest} = false OR ${leads.metadata}->>'isDemo' = 'true')`,
            sql`${leads.status} in ('qualified','assigned','converted')`,
            gte(leads.createdAt, weekStart),
          )
        ),

      db
        .select({
          taskId: agentTasks.id,
          leadId: agentTasks.leadId,
          leadName: leads.name,
          taskType: agentTasks.taskType,
          commitmentDetail: agentTasks.commitmentDetail,
          deadline: agentTasks.deadline,
          status: agentTasks.status,
          escalated: agentTasks.escalated,
          secondEscalation: agentTasks.secondEscalation,
          createdAt: agentTasks.createdAt,
        })
        .from(agentTasks)
        .innerJoin(leads, eq(agentTasks.leadId, leads.id))
        .where(
          and(
            eq(agentTasks.brokerageId, brokerageId),
            eq(agentTasks.agentId, agentId),
            sql`${agentTasks.status} in ('pending', 'overdue')`,
          )
        )
        .orderBy(agentTasks.deadline)
        .limit(20),
    ]);

    const stats = statsResult[0] ?? { leads_this_week: 0, conversions: 0, total_assigned: 0, active_count: 0 };
    const newQualifiedCount = newQualifiedRows[0]?.count ?? 0;
    const avgResponseSeconds = avgResponseResult[0]?.avg_seconds ?? null;

    const activeTaskTypeByLeadId = new Map<string, string>();
    const activeTaskIdByLeadId = new Map<string, string>();
    for (const t of committedTaskRows) {
      if (t.leadId && t.taskType && !activeTaskTypeByLeadId.has(t.leadId)) {
        activeTaskTypeByLeadId.set(t.leadId, t.taskType);
      }
      if (t.leadId && t.taskId && !activeTaskIdByLeadId.has(t.leadId)) {
        activeTaskIdByLeadId.set(t.leadId, t.taskId);
      }
    }

    const activeMapped = activeLeadsRows.map((r) => {
      let confirmedFacts: Array<{ field: string; label: string; value: string }> = [];
      let promisedNextStep: string | null = null;
      let suggestedOpener: string | null = null;
      let qualificationSummary: string[] | null = null;

      if (r.ownershipState === "human_owned") {
        try {
          const snapshot = r.handoffPacketSnapshot as Record<string, unknown> | null;
          if (snapshot) {
            confirmedFacts = Array.isArray(snapshot.confirmedFacts)
              ? (snapshot.confirmedFacts as Array<{ field: string; label: string; value: string }>)
              : [];
            promisedNextStep = typeof snapshot.promisedNextStep === "string" ? snapshot.promisedNextStep : null;
            suggestedOpener = typeof snapshot.suggestedOpener === "string" ? snapshot.suggestedOpener : null;
            qualificationSummary = Array.isArray(snapshot.qualificationSummary)
              ? (snapshot.qualificationSummary as string[])
              : null;
          } else {
            const leadForPacket = {
              id: r.id,
              name: r.name ?? "Unknown",
              phone: r.phone ?? "",
              email: r.email ?? null,
              source: r.source ?? null,
              sourceDetail: r.sourceDetail ?? null,
              status: r.status,
              ownershipState: r.ownershipState,
              conversationState: r.conversationState ?? "ai_conversing",
              metadata: (r.metadata ?? {}) as Record<string, unknown>,
              propertyInterest: r.propertyInterest ?? undefined,
              brokerageId: r.brokerageId,
              assignedAgentId: r.assignedAgentId ?? null,
              missingFields: r.missingFields ?? null,
              qualificationPct: r.qualificationPct ?? null,
              nbaAction: r.nbaAction ?? null,
              nbaReason: r.nbaReason ?? null,
              nbaComputedAt: null as string | null,
              riskLevel: r.riskLevel ?? null,
              aiScore: r.aiScore ?? null,
              aiSummary: r.aiSummary ?? null,
              budget: r.budget ?? null,
              timeline: r.timeline ?? null,
              lastContactAt: r.lastContactAt?.toISOString() ?? null,
              needsActionReason: r.needsActionReason ?? null,
              ownershipChangedAt: r.ownershipChangedAt?.toISOString() ?? null,
              agentFirstReplyAt: r.agentFirstReplyAt?.toISOString() ?? null,
              agentOutcomeReported: r.agentOutcomeReported ?? null,
              createdAt: r.createdAt.toISOString(),
              updatedAt: r.updatedAt?.toISOString() ?? null,
              needsHumanReview: null as boolean | null,
              qualificationSummary: r.qualificationSummary ?? null,
            };
            const score = computeLeadScore(leadForPacket as unknown as Parameters<typeof computeLeadScore>[0]);
            const packet = buildHandoffPacket(
              leadForPacket as unknown as Parameters<typeof buildHandoffPacket>[0],
              score,
              [],
              null
            );
            confirmedFacts = packet.confirmedFacts;
            promisedNextStep = packet.promisedNextStep;
            suggestedOpener = packet.suggestedOpener ?? null;
            qualificationSummary = packet.qualificationSummary;
          }
        } catch {
        }
      }

      return {
        id: r.id,
        name: r.name ?? "Unknown",
        phone: r.phone ?? null,
        status: r.status,
        aiScore: r.aiScore,
        aiSummary: r.aiSummary ?? null,
        budget: r.budget ?? null,
        timeline: r.timeline ?? null,
        propertyInterest: r.propertyInterest ?? null,
        nbaReason: r.nbaReason ?? null,
        lastActivity: r.lastContactAt?.toISOString?.() ?? r.createdAt?.toISOString?.() ?? null,
        needsActionReason: r.needsActionReason,
        ownershipState: r.ownershipState ?? null,
        ownershipChangedAt: r.ownershipChangedAt?.toISOString?.() ?? null,
        agentFirstReplyAt: r.agentFirstReplyAt?.toISOString?.() ?? null,
        agentOutcomeReported: r.agentOutcomeReported ?? null,
        outcomeType: r.outcomeType ?? null,
        nbaAction: r.nbaAction ?? null,
        activeTaskType: activeTaskTypeByLeadId.get(r.id) ?? null,
        activeTaskId: activeTaskIdByLeadId.get(r.id) ?? null,
        metadata: (r.metadata ?? null) as Record<string, unknown> | null,
        confirmedFacts,
        promisedNextStep,
        suggestedOpener,
        qualificationSummary,
        isTest: r.isTest ?? false,
      };
    });

    return NextResponse.json({
      pilot_paused: !!pilotState?.messagingPaused || !!pilotState?.routingPaused,
      stats: {
        leads_this_week: stats.leads_this_week,
        conversions: stats.conversions,
        total_assigned: stats.total_assigned,
        active_count: stats.active_count,
        new_qualified: newQualifiedCount,
        avg_response_seconds: avgResponseSeconds,
      },
      active_leads: activeMapped,
      recent_handoffs: recentHandoffRows.map((r) => ({
        id: r.id,
        name: r.name ?? "Unknown",
        aiSummary: r.aiSummary ? (r.aiSummary.length > 120 ? r.aiSummary.slice(0, 120) + "..." : r.aiSummary) : null,
        aiScore: r.aiScore,
        assignedAt: r.assignedAt?.toISOString?.() ?? null,
        status: r.status,
      })),
      committed_tasks: committedTaskRows.map((r) => ({
        taskId: r.taskId,
        leadId: r.leadId,
        leadName: r.leadName ?? "Unknown",
        taskType: r.taskType,
        commitmentDetail: r.commitmentDetail ?? "Scheduled callback",
        deadline: r.deadline?.toISOString?.() ?? null,
        status: r.status,
        escalated: r.escalated ?? false,
        secondEscalation: r.secondEscalation ?? false,
        createdAt: r.createdAt?.toISOString?.() ?? null,
      })),
    });
  } catch (err) {
    console.error("[agent-dashboard]", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
