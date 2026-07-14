import { db } from "@/lib/db";
import { brokerages, leads as leadsTable, processedSmsSids, getEffectivePolicy } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import {
  getLeadById,
  updateLead,
  getLeadMessages,
  createOwnershipAuditEntry,
} from "@/lib/db/queries";
import { routeLead } from "./routing";
import { computeLeadScore } from "./scoring";
import { computeNba } from "@/lib/nba/engine";
import { appendNbaHistory, buildNbaHistoryEntry } from "@/lib/nba/history";
import { fireWebhook } from "@/lib/webhooks";
import { sendQualificationNotifications } from "./notification-service";
import { sendClaimNotifications } from "@/lib/notifications/claim";
import { createInAppNotificationForBrokerage } from "@/lib/notifications/in-app";
import { notifyAgentNeedsAction, notifyOwnerNewLeadSummary } from "./notify";
import { pushLeadToCrm } from "@/lib/integrations/crm-sync";
import { buildHandoffPacketWithAiOpener } from "@/lib/handoff/packet";
import type { Lead, Message } from "@/lib/types";

type DbLead = NonNullable<Awaited<ReturnType<typeof getLeadById>>>;

function toHandoffPacketLead(
  dbLead: DbLead,
  overrides: Partial<{
    conversationState: string;
    ownershipState: Lead["ownershipState"];
    metadata: Record<string, unknown>;
    propertyInterest: string | undefined;
  }> = {}
): Lead & { metadata?: Record<string, unknown>; propertyInterest?: string; conversationState?: string } {
  return {
    id: dbLead.id,
    name: dbLead.name ?? "Unknown",
    phone: dbLead.phone,
    email: dbLead.email ?? "",
    status: (dbLead.status ?? "qualifying") as Lead["status"],
    source: dbLead.source ?? "unknown",
    assignedAgentId: dbLead.assignedAgentId ?? null,
    brokerageId: dbLead.brokerageId ?? undefined,
    aiSummary: dbLead.aiSummary ?? null,
    intent: (typeof (dbLead.metadata as Record<string, unknown> | null)?.intent === "string"
      ? (dbLead.metadata as Record<string, unknown>).intent as string
      : null),
    area: dbLead.propertyInterest ?? null,
    budget: dbLead.budget ?? null,
    timeline: dbLead.timeline ?? null,
    nbaAction: dbLead.nbaAction ?? null,
    nbaReason: dbLead.nbaReason ?? null,
    nbaComputedAt: dbLead.nbaComputedAt instanceof Date ? dbLead.nbaComputedAt.toISOString() : (dbLead.nbaComputedAt ?? null),
    missingFields: dbLead.missingFields ?? null,
    riskLevel: dbLead.riskLevel ?? null,
    qualificationPct: dbLead.qualificationPct ?? null,
    ownershipState: (overrides.ownershipState ?? (dbLead.ownershipState ?? "ai_owned")) as Lead["ownershipState"],
    createdAt: dbLead.createdAt instanceof Date ? dbLead.createdAt.toISOString() : (dbLead.createdAt ?? undefined),
    updatedAt: dbLead.updatedAt instanceof Date ? dbLead.updatedAt.toISOString() : (dbLead.updatedAt ?? undefined),
    metadata: overrides.metadata ?? ((dbLead.metadata ?? {}) as Record<string, unknown>),
    propertyInterest: overrides.propertyInterest ?? (dbLead.propertyInterest ?? undefined),
    conversationState: overrides.conversationState,
  };
}

export interface DownstreamInput {
  leadId: string;
  brokerageId: string;
  channel: "sms" | "voice";
  committed: boolean;
  commitmentDetail?: string;
  aiSummary?: string;
  score?: ReturnType<typeof computeLeadScore>;
  messageCountHint?: number;
  disconnectionReason?: string;
  transcriptText?: string;
  wasShortCall?: boolean;
  downstreamToken?: string;
  escalated?: boolean;
  humanReason?: string;
  urgency?: boolean;
}

export interface DownstreamResult {
  routedAgentId: string | null;
  nbaAction: string | null;
}

export async function runPostQualificationDownstream(
  opts: DownstreamInput
): Promise<DownstreamResult> {
  const {
    leadId,
    brokerageId,
    channel,
    committed,
    commitmentDetail,
    aiSummary,
    disconnectionReason,
    transcriptText,
    wasShortCall,
    downstreamToken,
    escalated,
    humanReason,
    urgency,
  } = opts;

  if (downstreamToken) {
    try {
      const claimed = await db.insert(processedSmsSids).values({ sid: downstreamToken }).onConflictDoNothing();
      if ((claimed.rowCount ?? 0) === 0) {
        console.log(`[downstream] Downstream already ran for token=${downstreamToken}, skipping`);
        return { routedAgentId: null, nbaAction: null };
      }
    } catch {
    }
  }

  const lead = await getLeadById(leadId);
  if (!lead) {
    console.warn(`[downstream] Lead ${leadId} not found`);
    return { routedAgentId: null, nbaAction: null };
  }

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
  if (!brokerage) {
    console.warn(`[downstream] Brokerage ${brokerageId} not found`);
    return { routedAgentId: null, nbaAction: null };
  }

  const isPro = brokerage.plan === "pro";
  const dbMessages = await getLeadMessages(leadId);

  const leadMeta = (lead.metadata ?? {}) as Record<string, unknown>;
  const scoreLead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string } = {
    id: lead.id,
    name: lead.name ?? "Unknown",
    phone: lead.phone,
    email: lead.email ?? "",
    status: lead.status as Lead["status"],
    source: lead.source ?? channel,
    intent: (typeof leadMeta.intent === "string" ? leadMeta.intent : undefined) ?? undefined,
    area: lead.propertyInterest ?? undefined,
    budget: lead.budget ?? undefined,
    timeline: lead.timeline ?? undefined,
    metadata: leadMeta,
    propertyInterest: lead.propertyInterest ?? undefined,
  };

  const score = opts.score ?? computeLeadScore(scoreLead);

  const inboundMessages = dbMessages.filter(m => m.direction === "inbound");
  const lastInbound = inboundMessages[inboundMessages.length - 1];
  const lastInboundMinutesAgo = lastInbound
    ? Math.round((Date.now() - new Date(lastInbound.createdAt).getTime()) / 60000)
    : null;

  const nbaCtx = {
    lead: {
      ...scoreLead,
      ownershipState: lead.ownershipState ?? "ai_owned",
      conversationState: lead.conversationState ?? "ai_conversing",
      ownershipChangedAt: lead.ownershipChangedAt ?? null,
      consentedAt: lead.consentedAt ?? null,
      consentStatus: lead.consentStatus ?? null,
    },
    messageCount: dbMessages.length,
    inboundCount: inboundMessages.length,
    lastInboundMinutesAgo,
    lastAgentActivityMinutesAgo: null,
    handoffThreshold: 60,
    escalationMinutes: brokerage.escalationMinutes ?? 30,
    hasPendingTask: false,
  };

  const nbaResult = computeNba(nbaCtx);

  await updateLead(leadId, {
    nbaAction: nbaResult.action,
    nbaReason: nbaResult.reason,
    nbaComputedAt: new Date(),
    missingFields: nbaResult.missingFields,
    blockers: nbaResult.blockers,
    riskLevel: nbaResult.riskLevel,
    riskLevelReason: nbaResult.riskLevelReason,
    qualificationPct: nbaResult.qualificationPct,
  });

  appendNbaHistory(
    leadId,
    buildNbaHistoryEntry(nbaResult.action, nbaResult.reason, nbaResult.riskLevel, nbaResult.qualificationPct)
  ).catch(() => {});

  if (escalated) {
    const handoffLabel = urgency ? "NEEDS ATTENTION" : "QUESTION PENDING — AI still qualifying";
    const brokeragePhone = brokerage.twilioFromNumber ?? "";

    notifyAgentNeedsAction({
      agentId: lead.assignedAgentId ?? null,
      leadName: lead.name ?? "Unknown",
      leadPhone: lead.phone,
      reason: `[${handoffLabel}] ${humanReason ?? "Lead needs human help"}`,
      brokeragePhone,
      brokerageId,
      score: score.total,
      leadId,
    }).catch(() => {});

    notifyOwnerNewLeadSummary({
      brokerageId,
      brokeragePhone,
      leadName: lead.name ?? "Unknown",
      leadPhone: lead.phone,
      source: channel === "voice" ? "Voice" : "SMS",
      summary: `[${handoffLabel}] ${humanReason ?? "Lead needs human help"}. ${aiSummary ?? ""}`.trim(),
      leadId,
    }).catch(() => {});

    createInAppNotificationForBrokerage({
      brokerageId,
      type: "escalation",
      title: `${handoffLabel}: ${lead.name ?? lead.phone}`,
      body: humanReason ?? "Lead needs human help",
      leadId,
    }).catch(() => {});

    try {
      const freshLead = await getLeadById(leadId);
      if (freshLead) {
        const packetLead = toHandoffPacketLead(freshLead, {
          ownershipState: "human_owned",
          conversationState: "handed_off",
        });
        const packetMessages: Message[] = dbMessages.map(m => ({
          id: m.id,
          leadId: m.leadId,
          direction: m.direction as Message["direction"],
          body: m.body,
          isAiGenerated: m.isAiGenerated ?? false,
          sentByUserId: m.sentByUserId ?? null,
          createdAt: m.createdAt.toISOString(),
        }));
        const packet = await buildHandoffPacketWithAiOpener(packetLead, score, packetMessages);
        await db.update(leadsTable)
          .set({ handoffPacketSnapshot: { ...(packet as unknown as Record<string, unknown>), snapshotAt: new Date().toISOString() }, updatedAt: new Date() })
          .where(eq(leadsTable.id, leadId));
      }
    } catch (err) {
      console.error("[downstream] Escalation handoff packet failed:", err);
    }

    fireWebhook(brokerageId, "lead.escalated", {
      leadId,
      phone: lead.phone,
      humanReason,
      urgency: urgency ?? false,
      channel,
    }).catch(() => {});

    console.info(`[downstream] Escalation complete: lead=${leadId} channel=${channel} urgency=${urgency ?? false} agent=${lead.assignedAgentId ?? "none"}`);
    return { routedAgentId: lead.assignedAgentId ?? null, nbaAction: nbaResult.action };
  }

  fireWebhook(brokerageId, "lead.qualified", {
    leadId,
    phone: lead.phone,
    score: score.total,
    summary: aiSummary,
    channel,
    committed,
  }).catch(() => {});

  const qualPolicy = getEffectivePolicy(brokerage);
  const claimModeActive = isPro && (brokerage.claimTimeoutMinutes ?? 10) > 0;
  const commitmentRequired = qualPolicy.requireCommitmentBeforeAssignment;

  let routedAgentId: string | null = lead.assignedAgentId ?? null;
  if (qualPolicy.autoRoutingEnabled && !commitmentRequired && !claimModeActive) {
    try {
      const routeResult = await routeLead(brokerageId, leadId);
      routedAgentId = routeResult.agentId ?? routedAgentId;
      if (routeResult.agentId) {
        fireWebhook(brokerageId, "lead.assigned", {
          leadId,
          agentId: routeResult.agentId,
          mode: routeResult.mode,
          channel,
        }).catch(() => {});
      }
    } catch (err) {
      console.error(`[downstream] Routing failed for lead=${leadId}:`, err);
    }
  } else if (commitmentRequired) {
    console.info(`[downstream] Assignment blocked for lead ${leadId}: requireCommitmentBeforeAssignment=true`);
  } else if (!qualPolicy.autoRoutingEnabled) {
    console.info(`[downstream] Auto-routing disabled by policy for lead ${leadId}`);
  }

  sendQualificationNotifications(leadId).catch(err =>
    console.error("[downstream] Qualification notifications failed:", err)
  );

  // Sacred product rule: claim exists ONLY before commitment. A committed lead
  // already has a concrete next step (a callback/consult), so it must never be
  // broadcast to the agent pool with a "reply CLAIM" text — that would collide
  // with the commitment handoff ("Callback locked — …") the lead's agent gets
  // and ask agents to claim something that is already a booked appointment.
  // Committed leads are handled exclusively by the commitment flow below
  // (runPostCommitmentFlow → ensureCommittedLeadAccountability), which assigns
  // the agent (or escalates to the owner when assignment isn't possible).
  if (isPro && !committed) {
    sendClaimNotifications({
      leadId,
      brokerageId,
      leadName: lead.name ?? "Unknown",
      leadPhone: lead.phone,
      score: score.total,
      source: channel,
    }).catch(err =>
      console.error("[downstream] Claim notifications failed:", err)
    );
  }

  createInAppNotificationForBrokerage({
    brokerageId,
    type: "qualified_lead",
    title: committed
      ? `COMMITTED ${channel} lead: ${lead.name ?? lead.phone} (Score: ${score.total}/100)`
      : `Qualified ${channel} lead: ${lead.name ?? lead.phone} (Score: ${score.total}/100)`,
    body: aiSummary ?? undefined,
    leadId,
  }).catch(() => {});

  pushLeadToCrm(brokerageId, {
    leadId,
    name: lead.name,
    phone: lead.phone,
    email: lead.email,
    source: lead.source,
    intent: typeof leadMeta.intent === "string" ? leadMeta.intent : undefined,
    budget: lead.budget,
    timeline: lead.timeline,
    area: lead.propertyInterest,
    notes: aiSummary,
    metadata: leadMeta,
    channel,
    committed,
  } as Record<string, unknown>).then(async r => {
    if (r.pushed) {
      console.info(`[downstream] CRM push for lead ${leadId} (${r.provider})`);
      const { writeQualificationSummary, writeStatusTransition } = await import("@/lib/integrations/crm-writeback");
      await writeQualificationSummary(leadId);
      await writeStatusTransition(leadId, committed ? "committed" : "qualified");
    }
  }).catch(err =>
    console.warn("[downstream] CRM push failed:", err instanceof Error ? err.message : err)
  );

  try {
    const freshLead = await getLeadById(leadId);
    if (freshLead) {
      const packetLead = toHandoffPacketLead(freshLead, {
        ownershipState: (freshLead.ownershipState ?? "ai_owned") as Lead["ownershipState"],
        conversationState: committed ? "committed" : "qualified",
      });
      const packetMessages: Message[] = dbMessages.map(m => ({
        id: m.id,
        leadId: m.leadId,
        direction: m.direction as Message["direction"],
        body: m.body,
        isAiGenerated: m.isAiGenerated ?? false,
        sentByUserId: m.sentByUserId ?? null,
        createdAt: m.createdAt.toISOString(),
      }));
      const packet = await buildHandoffPacketWithAiOpener(packetLead, score, packetMessages);
      await db.update(leadsTable)
        .set({ handoffPacketSnapshot: { ...(packet as unknown as Record<string, unknown>), snapshotAt: new Date().toISOString() }, updatedAt: new Date() })
        .where(eq(leadsTable.id, leadId));
    }
  } catch (err) {
    console.error("[downstream] Handoff packet snapshot failed:", err);
  }

  if (committed && commitmentDetail) {
    // Always run accountability for committed leads — even when routing failed
    // or the brokerage uses claim/manual mode. ensureCommittedLeadAccountability
    // handles the unassigned branch (creates ASSIGNMENT_REQUIRED/CLAIM_REQUIRED
    // task and notifies the owner).
    try {
      const { runPostCommitmentFlow } = await import("@/lib/commitment/confirmation");
      await runPostCommitmentFlow({
        leadId,
        brokerageId,
        agentId: routedAgentId,
        commitmentDetail,
        commitmentSource: channel === "voice" ? "voice" : channel === "sms" ? "sms" : "system",
      });
      console.log(`[downstream] Post-commitment flow complete for lead=${leadId} (agent=${routedAgentId ?? "unassigned"})`);
    } catch (err) {
      console.error("[downstream] Post-commitment flow failed:", err);
    }
  } else if (!committed && routedAgentId) {
    try {
      const { runNonCommittalFallbackFlow } = await import("@/lib/commitment/confirmation");
      let fallbackType: "just_text_me" | "think_about_it" | "silence_timeout" | "general" = "general";
      if (transcriptText) {
        const lower = transcriptText.toLowerCase();
        if (/just\s*text|text\s*me|send\s*(me\s*)?a\s*text|sms/.test(lower)) {
          fallbackType = "just_text_me";
        } else if (/think\s*about\s*it|not\s*sure|maybe|i['']ll\s*let\s*you\s*know/.test(lower)) {
          fallbackType = "think_about_it";
        }
      }
      if (fallbackType === "general" && (disconnectionReason === "silence_timeout" || disconnectionReason === "voicemail_reached" || wasShortCall)) {
        fallbackType = "silence_timeout";
      }
      await runNonCommittalFallbackFlow({ leadId, brokerageId, agentId: routedAgentId, fallbackType, aiSummary: aiSummary ?? undefined });
      console.log(`[downstream] Non-committal fallback (${fallbackType}) for lead=${leadId}`);
    } catch (err) {
      console.error("[downstream] Non-committal fallback failed:", err);
    }
  }

  console.info(`[downstream] Complete: lead=${leadId} channel=${channel} score=${score.total} committed=${committed} agent=${routedAgentId ?? "none"} nba=${nbaResult.action}`);
  return { routedAgentId, nbaAction: nbaResult.action };
}
