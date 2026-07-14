import { NextRequest, NextResponse } from "next/server";
import { getDemoEnabled, getSession } from "@/lib/auth";
import { getDemoLeadById, getDemoMessages } from "@/lib/demo/data";
import { getLeadNotes, getLeadWithMessages, matchPlaybookForLead } from "@/lib/db/queries";
import { getEntitlements, stripProFieldsFromLead } from "@/lib/entitlements";
import { isBrokerOwner, isSuperAdmin, requireAgentLeadAccess } from "@/lib/guards";
import { buildHandoffPacket } from "@/lib/handoff/packet";
import { computeLeadScore } from "@/lib/pipeline/scoring";
import { computeNba } from "@/lib/nba/engine";
import { db } from "@/lib/db";
import { agentTasks, users, brokerages, leadEvents } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";
import { getCanonicalLeadState } from "@/lib/leads/canonical-state";
import type { Lead, Message } from "@/lib/types";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    if (await getDemoEnabled(session)) {
      const demoLead = getDemoLeadById(id);
      if (!demoLead) {
        return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
      }
      const demoMessages = getDemoMessages(id);
      const canonicalState = getCanonicalLeadState(demoLead);
      return NextResponse.json({
        success: true,
        data: {
          lead: demoLead,
          messages: demoMessages,
          tasks: [],
          agent_task: null,
          events: [],
          notes: [],
          canonicalState,
          ownershipState: demoLead.ownershipState ?? "ai_owned",
          conversationState: demoLead.conversationState ?? "active",
          nbaAction: demoLead.nbaAction ?? null,
          nbaReason: demoLead.nbaReason ?? null,
          riskLevel: demoLead.riskLevel ?? null,
          qualificationPct: demoLead.qualificationPct ?? null,
          missingFields: demoLead.missingFields ?? [],
          blockers: [],
          scoreBreakdown: computeLeadScore(demoLead),
          handoffPacket: null,
          meta: {
            messageCount: demoMessages.length,
            taskCount: 0,
            activeTaskCount: 0,
            hasPendingTask: false,
          },
          brokerage: { messagingPaused: false, smsConfigured: true },
          viewer: { canManageBrokerage: true, demoEnabled: true },
        },
      });
    }
    const leadWithMessages = await getLeadWithMessages(id);
    if (!leadWithMessages) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(leadWithMessages, session);
    if (accessDeny) return accessDeny;

    const entitlements = getEntitlements(session.effectiveRole ?? session.role);

    const tasks = await db
      .select({
        id: agentTasks.id,
        leadId: agentTasks.leadId,
        agentId: agentTasks.agentId,
        taskType: agentTasks.taskType,
        commitmentDetail: agentTasks.commitmentDetail,
        deadline: agentTasks.deadline,
        status: agentTasks.status,
        escalated: agentTasks.escalated,
        escalatedAt: agentTasks.escalatedAt,
        completionNotes: agentTasks.completionNotes,
        completedAt: agentTasks.completedAt,
        createdAt: agentTasks.createdAt,
        updatedAt: agentTasks.updatedAt,
        agentName: users.name,
      })
      .from(agentTasks)
      .leftJoin(users, eq(agentTasks.agentId, users.id))
      .where(eq(agentTasks.leadId, id))
      .orderBy(desc(agentTasks.createdAt));

    const primaryTask = tasks.find((t) => t.status === "pending" || t.status === "overdue") ?? tasks[0] ?? null;

    const leadForPacket: Lead & {
      metadata?: Record<string, unknown>;
      propertyInterest?: string;
      conversationState?: string;
      ownershipChangedAt?: string | null;
      assignedAgentName?: string | null;
      qualificationSummary?: string[] | null;
      nbaAction?: string | null;
      nbaReason?: string | null;
      nbaComputedAt?: string | null;
      missingFields?: string[] | null;
      riskLevel?: string | null;
      qualificationPct?: number | null;
    } = {
      id: leadWithMessages.id,
      name: leadWithMessages.name ?? "",
      phone: leadWithMessages.phone,
      email: leadWithMessages.email ?? "",
      status: leadWithMessages.status as Lead["status"],
      source: leadWithMessages.source ?? "",
      assignedAgentId: leadWithMessages.assignedAgentId ?? null,
      assignedToName: leadWithMessages.agent?.name ?? undefined,
      assignedAgentName: leadWithMessages.agent?.name ?? null,
      brokerageId: leadWithMessages.brokerageId,
      aiSummary: leadWithMessages.aiSummary ?? null,
      intent: (leadWithMessages.metadata as Record<string, unknown>)?.intent as string | null ?? null,
      area: leadWithMessages.propertyInterest ?? null,
      timeline: leadWithMessages.timeline ?? null,
      budget: leadWithMessages.budget ?? null,
      ownershipState: leadWithMessages.ownershipState as Lead["ownershipState"],
      ownershipChangedAt: leadWithMessages.ownershipChangedAt?.toISOString() ?? null,
      conversationState: leadWithMessages.conversationState ?? "ai_conversing",
      metadata: (leadWithMessages.metadata as Record<string, unknown>) ?? {},
      propertyInterest: leadWithMessages.propertyInterest ?? undefined,
      nbaAction: leadWithMessages.nbaAction ?? null,
      nbaReason: leadWithMessages.nbaReason ?? null,
      nbaComputedAt: leadWithMessages.nbaComputedAt?.toISOString() ?? null,
      missingFields: (leadWithMessages.missingFields as string[] | null) ?? [],
      riskLevel: leadWithMessages.riskLevel ?? null,
      qualificationPct: leadWithMessages.qualificationPct ?? null,
      qualificationSummary: (leadWithMessages.qualificationSummary as string[] | null) ?? null,
      createdAt: leadWithMessages.createdAt.toISOString(),
      updatedAt: leadWithMessages.updatedAt.toISOString(),
      agentFeedback: leadWithMessages.agentFeedback as "good" | "bad" | null ?? null,
    };

    const scoreBreakdown = computeLeadScore(leadForPacket);

    const hasPendingTask = tasks.some((t) => t.status === "pending" || t.status === "overdue");

    const msgList = leadWithMessages.messages;
    const inboundMsgs = msgList.filter((m) => m.direction === "inbound");
    const agentMsgs = msgList.filter((m) => m.direction === "outbound" && !m.isAiGenerated && m.sentByUserId);
    const lastInbound = inboundMsgs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    const lastAgentMsg = agentMsgs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    const lastInboundMinutesAgo = lastInbound
      ? Math.round((Date.now() - lastInbound.createdAt.getTime()) / 60000)
      : null;
    const lastAgentActivityMinutesAgo = lastAgentMsg
      ? Math.round((Date.now() - lastAgentMsg.createdAt.getTime()) / 60000)
      : null;

    const [brokerageRow] = await db
      .select({
        escalationMinutes: brokerages.escalationMinutes,
        messagingPaused: brokerages.messagingPaused,
        twilioFromNumber: brokerages.twilioFromNumber,
        twilioMessagingServiceSid: brokerages.twilioMessagingServiceSid,
      })
      .from(brokerages)
      .where(eq(brokerages.id, leadWithMessages.brokerageId))
      .limit(1);

    const playbook = await matchPlaybookForLead(
      leadWithMessages.brokerageId,
      leadWithMessages.source ?? null,
      (leadWithMessages.metadata as Record<string, unknown> | null)?.leadType as string ?? null,
    ).catch(() => null);
    const handoffThreshold = playbook?.handoffThreshold ?? 60;
    const escalationMinutes = brokerageRow?.escalationMinutes ?? 30;

    const nbaResult = computeNba({
      lead: {
        ...leadForPacket,
        consentedAt: leadWithMessages.consentedAt ?? null,
        consentStatus: leadWithMessages.consentStatus ?? null,
        ownershipChangedAt: leadWithMessages.ownershipChangedAt ?? null,
      },
      messageCount: msgList.length,
      inboundCount: inboundMsgs.length,
      lastInboundMinutesAgo,
      lastAgentActivityMinutesAgo,
      handoffThreshold,
      escalationMinutes,
      hasPendingTask,
    });

    const messages: Message[] = leadWithMessages.messages.map((m) => ({
      id: m.id,
      leadId: m.leadId,
      direction: m.direction as Message["direction"],
      body: m.body,
      isAiGenerated: m.isAiGenerated ?? false,
      sentByUserId: m.sentByUserId ?? null,
      createdAt: m.createdAt.toISOString(),
      // Required for MessageThread/buildThread to classify voice events
      // and group them into a single CallCard.
      metadata: (m.metadata ?? null) as Message["metadata"],
      twilioSid: m.twilioSid ?? null,
      deliveryStatus: m.deliveryStatus ?? null,
      deliveryError: m.deliveryError ?? null,
      deliveryUpdatedAt: m.deliveryUpdatedAt?.toISOString() ?? null,
    }));

    const agentTaskForPacket = primaryTask
      ? {
          id: primaryTask.id,
          taskType: primaryTask.taskType ?? undefined,
          commitmentDetail: primaryTask.commitmentDetail,
          deadline: primaryTask.deadline?.toISOString() ?? null,
          status: primaryTask.status,
          agentId: primaryTask.agentId,
          agentName: primaryTask.agentName,
        }
      : null;

    const snapshotRaw = leadWithMessages.handoffPacketSnapshot;
    const handoffPacket = (leadWithMessages.ownershipState === "human_owned" && snapshotRaw)
      ? (snapshotRaw as unknown as import("@/lib/handoff/packet").HandoffPacket)
      : buildHandoffPacket(leadForPacket, scoreBreakdown, messages, agentTaskForPacket);

    const gatedLead = stripProFieldsFromLead(leadWithMessages as unknown as Record<string, unknown>, entitlements);

    const serializedTasks = tasks.map((t) => ({
      ...t,
      deadline: t.deadline?.toISOString() ?? null,
      escalatedAt: t.escalatedAt?.toISOString() ?? null,
      completedAt: t.completedAt?.toISOString() ?? null,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    }));

    const agentTask = serializedTasks.find((t) => t.status === "pending" || t.status === "overdue") ?? null;

    const [eventsRows, noteRows] = await Promise.all([
      db
        .select({
          id: leadEvents.id,
          type: leadEvents.type,
          actor: leadEvents.actor,
          metadata: leadEvents.metadata,
          createdAt: leadEvents.createdAt,
        })
        .from(leadEvents)
        .where(eq(leadEvents.leadId, id))
        .orderBy(desc(leadEvents.createdAt))
        .limit(100),
      getLeadNotes(id),
    ]);

    const events = eventsRows.map((e) => ({
      id: e.id,
      type: e.type,
      actor: e.actor,
      metadata: (e.metadata ?? {}) as Record<string, unknown>,
      createdAt: e.createdAt.toISOString(),
    }));
    const notes = noteRows.map((note) => ({
      id: note.id,
      content: note.content,
      createdAt: note.createdAt.toISOString(),
      userName: note.userName,
    }));

    const canonicalState = getCanonicalLeadState(
      {
        status: leadWithMessages.status as string,
        ownershipState: leadWithMessages.ownershipState as string | null,
        conversationState: leadWithMessages.conversationState as string | null,
        assignedAgentId: leadWithMessages.assignedAgentId ?? null,
        optedOut: leadWithMessages.optedOut ?? null,
        consentStatus: leadWithMessages.consentStatus ?? null,
        nbaAction: leadWithMessages.nbaAction ?? null,
        metadata: (leadWithMessages.metadata as Record<string, unknown> | null) ?? null,
      },
      {
        hasActiveCommitmentTask: hasPendingTask,
        taskOverdue: tasks.some((t) => t.status === "overdue"),
      },
    );

    return NextResponse.json({
      success: true,
      data: {
        lead: gatedLead,
        messages,
        tasks: serializedTasks,
        agent_task: agentTask,
        events,
        notes,
        canonicalState,
        ownershipState: leadWithMessages.ownershipState ?? "ai_owned",
        conversationState: leadWithMessages.conversationState ?? "active",
        nba_action: nbaResult.action,
        risk_level: nbaResult.riskLevel,
        nbaAction: nbaResult.action,
        nbaReason: nbaResult.reason,
        riskLevel: nbaResult.riskLevel,
        riskLevelReason: nbaResult.riskLevelReason,
        qualificationPct: nbaResult.qualificationPct,
        blockers: nbaResult.blockers,
        suggestedQuestion: nbaResult.suggestedQuestion,
        nextPriorityGate: nbaResult.nextPriorityGate,
        missingFields: nbaResult.missingFields,
        scoreBreakdown,
        handoffPacket,
        meta: {
          messageCount: messages.length,
          taskCount: tasks.length,
          activeTaskCount: tasks.filter((t) => t.status === "pending" || t.status === "overdue").length,
          hasPendingTask,
        },
        brokerage: {
          messagingPaused: brokerageRow?.messagingPaused ?? false,
          smsConfigured: !!(brokerageRow?.twilioMessagingServiceSid || brokerageRow?.twilioFromNumber),
        },
        viewer: {
          canManageBrokerage: isSuperAdmin(session) || isBrokerOwner(session),
          demoEnabled: false,
        },
      },
    });
  } catch (err) {
    console.error("[leads/:id/state GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
