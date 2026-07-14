import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { messages, processedSmsSids, brokerages } from "@/lib/db/schema";
import {
  getLeadById,
  logWebhookEvent,
  markWebhookProcessed,
  updateLead,
  getAgentsForBrokerage,
  matchPlaybookForLead,
  getPlaybookById,
  createOwnershipAuditEntry,
} from "@/lib/db/queries";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import { env } from "@/lib/env.mjs";
import { verifyRetellWebhookSignature } from "@/lib/retell";
import { computeLeadScore } from "@/lib/pipeline/scoring";
import { runConversationEngine } from "@/lib/conversation-engine";
import { runPostQualificationDownstream } from "@/lib/pipeline/downstream";
import { eq } from "drizzle-orm";
import type { Lead, Message } from "@/lib/types";
import type { BrokerageAiConfig, PlaybookOverrides } from "@/lib/llm";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-retell-signature") ?? "";

    const apiKey = env.server.RETELL_API_KEY;
    if (!apiKey) {
      console.warn("[retell-webhook] RETELL_API_KEY not configured, rejecting");
      return NextResponse.json({ error: "Not configured" }, { status: 503 });
    }

    let signatureValid = false;
    if (signature) {
      try {
        signatureValid = verifyRetellWebhookSignature(rawBody, apiKey, signature);
      } catch (sigErr) {
        console.warn("[retell-webhook] Signature verification error:", sigErr);
      }
    }

    if (!signatureValid) {
      console.warn("[retell-webhook] Signature verification failed — rejecting request");
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);

    const eventType = payload.event ?? "";
    const callData = payload.call ?? payload.data ?? {};

    console.log(`[retell-webhook] event=${eventType} callId=${callData.call_id ?? "?"}`);

    const event = await logWebhookEvent({
      source: "retell",
      eventType: `retell.${eventType}`,
      payload: payload as Record<string, unknown>,
    });

    if (eventType === "call_started") {
      await markWebhookProcessed(event.id, `call_started:${callData.call_id ?? "?"}`);
      return NextResponse.json({ received: true });
    }

    if (eventType !== "call_ended" && eventType !== "call_analyzed") {
      await markWebhookProcessed(event.id, `ignored_event:${eventType}`);
      return NextResponse.json({ received: true });
    }

    const retellCallId = callData.call_id ?? "";

    const metadata = callData.metadata ?? {};
    const leadId = metadata.leadId as string | undefined;
    const brokerageId = metadata.brokerageId as string | undefined;
    const callSid = (metadata.callSid as string) ?? "";

    if (!leadId || !brokerageId) {
      console.warn(`[retell-webhook] Missing leadId or brokerageId in metadata`);
      await markWebhookProcessed(event.id, "missing_metadata");
      return NextResponse.json({ received: true });
    }

    const dedupeKey = `retell:${retellCallId}:${leadId}:${eventType}`;
    try {
      const claimed = await db
        .insert(processedSmsSids)
        .values({ sid: dedupeKey })
        .onConflictDoNothing();
      if ((claimed.rowCount ?? 0) === 0) {
        console.log(`[retell-webhook] Duplicate ${eventType} for call=${retellCallId} lead=${leadId}, skipping`);
        await markWebhookProcessed(event.id, `duplicate:${retellCallId}:${eventType}`);
        return NextResponse.json({ received: true });
      }
    } catch (dedupErr) {
      console.warn(`[retell-webhook] Dedup check failed, proceeding:`, dedupErr);
    }

    const transcript = callData.transcript ?? "";
    const callAnalysis = callData.call_analysis ?? {};
    const callSummary = callAnalysis.call_summary ?? "";
    const userSentiment = callAnalysis.user_sentiment ?? "";
    const disconnectionReason = callData.disconnection_reason ?? "";
    const durationMs = (callData.end_timestamp ?? 0) - (callData.start_timestamp ?? 0);

    const transcriptText = typeof transcript === "string"
      ? transcript
      : Array.isArray(transcript)
        ? transcript.map((t: { role?: string; content?: string }) => `${t.role ?? "?"}: ${t.content ?? ""}`).join("\n")
        : JSON.stringify(transcript);

    const transcriptTurns: Array<{ role: "agent" | "user"; content: string }> = Array.isArray(transcript)
      ? transcript.map((t: { role?: string; content?: string }) => ({
          role: (t.role === "user" ? "user" : "agent") as "agent" | "user",
          content: t.content ?? "",
        }))
      : [];

    const transcriptDedupeKey = `retell:${retellCallId}:transcript`;
    let shouldInsertTranscript = true;
    try {
      const transcriptClaimed = await db
        .insert(processedSmsSids)
        .values({ sid: transcriptDedupeKey })
        .onConflictDoNothing();
      shouldInsertTranscript = (transcriptClaimed.rowCount ?? 0) > 0;
    } catch { shouldInsertTranscript = true; }

    if (shouldInsertTranscript && transcriptText.length > 0) {
      await db.insert(messages).values({
        leadId,
        brokerageId,
        direction: "inbound",
        body: transcriptText.slice(0, 4000),
        fromNumber: callData.from_number ?? "",
        toNumber: callData.to_number ?? "",
        twilioSid: callSid,
        isAiGenerated: false,
        metadata: {
          type: "voice.transcript",
          callId: callSid || retellCallId,
          retellCallId,
          callSid,
          durationMs,
          disconnectionReason,
          userSentiment,
        },
      });
    }

    let existingLead: Awaited<ReturnType<typeof getLeadById>> = null;
    try {
      existingLead = await getLeadById(leadId);
    } catch { }

    const existingMeta = (existingLead?.metadata ?? {}) as Record<string, unknown>;

    const wasShortCall = durationMs > 0 && durationMs < 15000;
    const isNegativeSentiment = userSentiment === "Negative" || userSentiment === "negative";

    const isUsingCustomLlm = !!(env.server.RETELL_CUSTOM_LLM_AGENT_ID);
    const perTurnAlreadyProcessed = isUsingCustomLlm
      && typeof existingMeta.voiceSource === "string"
      && existingMeta.voiceSource === "retell_custom_llm";

    const priorCallIds = Array.isArray(existingMeta.retellCallIds)
      ? (existingMeta.retellCallIds as string[])
      : [];
    const mergedCallIds = priorCallIds.includes(retellCallId)
      ? priorCallIds
      : [...priorCallIds, retellCallId];

    if (perTurnAlreadyProcessed) {
      console.log(`[retell-webhook] Custom-LLM mode: reconciling end-of-call state for lead=${leadId}`);

      const finalizerMeta: Record<string, unknown> = {
        ...existingMeta,
        retellCallIds: mergedCallIds,
        callSid,
        durationMs,
        disconnectionReason,
        userSentiment,
        retellCallSummary: callSummary || (existingMeta.retellCallSummary as string) || undefined,
      };

      const finalSummary = callSummary || existingLead?.aiSummary || undefined;
      await updateLead(leadId, {
        aiSummary: finalSummary,
        metadata: finalizerMeta,
      });

      const alreadyQualified = ["qualified", "committed", "assigned", "converted", "closed", "appointment"].includes(existingLead?.status ?? "");
      const alreadyCommitted = existingLead?.status === "committed" || !!(existingMeta.committedAt);

      if (alreadyQualified) {
        const reconcilDedupeKey = `retell:${retellCallId}:downstream`;
        let shouldRunDownstream = true;
        try {
          const claimed = await db.insert(processedSmsSids).values({ sid: reconcilDedupeKey }).onConflictDoNothing();
          shouldRunDownstream = (claimed.rowCount ?? 0) > 0;
        } catch { shouldRunDownstream = true; }

        if (shouldRunDownstream) {
          runPostQualificationDownstream({
            leadId,
            brokerageId,
            channel: "voice",
            committed: alreadyCommitted,
            commitmentDetail: alreadyCommitted ? (existingMeta.commitmentDetail as string | undefined) : undefined,
            aiSummary: finalSummary ?? undefined,
            disconnectionReason,
            transcriptText,
            wasShortCall,
          }).catch(err => console.error("[retell-webhook] Reconcil downstream failed:", err));
        }
      }

      await markWebhookProcessed(event.id);
      return NextResponse.json({ received: true, leadId, mode: "custom_llm_reconcile", alreadyQualified });
    }

    console.log(`[retell-webhook] Standard mode: running full qualification pipeline for lead=${leadId}`);

    const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
    if (!brokerage) {
      console.warn(`[retell-webhook] Brokerage ${brokerageId} not found`);
      await markWebhookProcessed(event.id, "brokerage_not_found");
      return NextResponse.json({ received: true });
    }

    const isPro = brokerage.plan === "pro";

    const voiceMessages: Message[] = transcriptTurns.map((turn, i) => ({
      id: `retell-turn-${i}`,
      leadId,
      direction: turn.role === "user" ? "inbound" : "outbound",
      body: turn.content,
      createdAt: new Date(Date.now() - (transcriptTurns.length - i) * 2000).toISOString(),
    }));

    const leadMeta = (existingLead?.metadata ?? {}) as Record<string, unknown>;
    const typedLead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string } = {
      id: leadId,
      name: existingLead?.name ?? "Unknown",
      phone: existingLead?.phone ?? callData.from_number ?? "",
      email: existingLead?.email ?? "",
      status: (existingLead?.status ?? "new") as Lead["status"],
      source: existingLead?.source ?? "voice",
      intent: typeof leadMeta.intent === "string" ? leadMeta.intent : undefined,
      area: existingLead?.propertyInterest ?? undefined,
      budget: existingLead?.budget ?? undefined,
      timeline: existingLead?.timeline ?? undefined,
      metadata: leadMeta,
      propertyInterest: existingLead?.propertyInterest ?? undefined,
    };

    const agents = await getAgentsForBrokerage(brokerageId);
    const activeAgentNames = agents
      .filter(a => a.isActive && a.role !== "owner" && a.name)
      .map(a => a.name!.split(" ")[0]);

    let playbookOverrides: PlaybookOverrides | null = null;
    try {
      let matchedPlaybook: Awaited<ReturnType<typeof matchPlaybookForLead>> = null;
      if (existingLead?.playbookId) {
        matchedPlaybook = await getPlaybookById(existingLead.playbookId);
      }
      if (!matchedPlaybook) {
        const intentForMatch = typeof leadMeta.intent === "string" ? leadMeta.intent : undefined;
        matchedPlaybook = await matchPlaybookForLead(brokerageId, existingLead?.source, intentForMatch);
      }
      if (matchedPlaybook) {
        playbookOverrides = {
          tone: matchedPlaybook.tone,
          urgency: matchedPlaybook.urgency,
          maxFollowUps: matchedPlaybook.maxFollowUps,
          qualificationFocus: matchedPlaybook.qualificationFocus as string[] | null,
          ctaStyle: matchedPlaybook.ctaStyle,
          handoffThreshold: matchedPlaybook.handoffThreshold,
          displayName: matchedPlaybook.displayName,
        };
      }
    } catch (err) {
      console.warn("[retell-webhook] Playbook matching failed:", err instanceof Error ? err.message : err);
    }

    const brokerageConfig: BrokerageAiConfig = {
      name: brokerage.name,
      aiProvider: brokerage.aiProvider,
      aiModel: brokerage.aiModel,
      aiSystemPrompt: brokerage.aiSystemPrompt,
      qualificationPrompt: brokerage.qualificationPrompt,
      market: brokerage.marketArea,
      cta: brokerage.cta,
      businessHours: brokerage.businessHours,
      specialties: brokerage.specialties,
      timezone: brokerage.timezone,
      agentNames: activeAgentNames,
      conversationStyle: (brokerage as any).conversationStyle ?? "conversational",
      playbook: playbookOverrides,
    };

    let engineResult: Awaited<ReturnType<typeof runConversationEngine>> | null = null;

    if (voiceMessages.length >= 2) {
      try {
        engineResult = await runConversationEngine({
          lead: typedLead,
          messages: voiceMessages,
          brokerageConfig,
          channel: "voice",
        });
        console.log(`[retell-webhook] Engine extracted: intent=${engineResult.extracted.intent} budget=${engineResult.extracted.budget} area=${engineResult.extracted.area} complete=${engineResult.flags.is_complete}`);
      } catch (engineErr) {
        console.error("[retell-webhook] Conversation engine failed, falling back to call analysis:", engineErr);
      }
    }

    const extracted = engineResult?.extracted ?? {};
    const isComplete = engineResult?.flags.is_complete ?? false;
    const needsHuman = engineResult?.flags.needs_human ?? false;
    const aiSummaryFromEngine = engineResult?.summary ?? "";
    const commitmentDetail = (engineResult?.flags.commitment_detected && engineResult.flags.human_reason)
      ? engineResult.flags.human_reason
      : (existingMeta.commitmentDetail as string | undefined);

    const customAnalysis = callAnalysis.custom_analysis_data as Record<string, unknown> | undefined;
    if (customAnalysis) {
      if (!extracted.intent && customAnalysis.intent) extracted.intent = customAnalysis.intent as string;
      if (!extracted.budget && customAnalysis.budget) extracted.budget = customAnalysis.budget as string;
      if (!extracted.timeline && customAnalysis.timeline) extracted.timeline = customAnalysis.timeline as string;
      if (!extracted.area && customAnalysis.area) extracted.area = customAnalysis.area as string;
    }

    const aiSummary = callSummary || aiSummaryFromEngine
      || [
        extracted.intent ? `${extracted.intent} intent` : null,
        extracted.area ? `Area: ${extracted.area}` : null,
        extracted.budget ? `Budget: ${extracted.budget}` : null,
        extracted.timeline ? `Timeline: ${extracted.timeline}` : null,
      ].filter(Boolean).join(" | ")
      || `Voice call — ${transcriptText.slice(0, 120)}`;

    const statusRank: Record<string, number> = {
      new: 0, contacted: 1, qualifying: 2, qualified: 3,
      needs_action: 3, assigned: 4, committed: 5, appointment: 5,
      converted: 6, closed: 6,
    };

    const existingStatus = existingLead?.status ?? "new";
    const existingRank = statusRank[existingStatus] ?? 0;

    type LeadStatus = "new" | "contacted" | "qualified" | "assigned" | "needs_action" | "human_review" | "converted" | "dead" | "appointment" | "closed" | "handed_off" | "lost" | "qualifying" | "do_not_contact" | "committed";

    let newStatus: LeadStatus;
    const isCommitted = !!(commitmentDetail);

    if (isCommitted) {
      newStatus = "committed";
    } else if (isComplete || (extracted.intent && extracted.intent !== "other" && (extracted.budget || extracted.area || extracted.timeline))) {
      newStatus = "qualified";
    } else if (isNegativeSentiment || (disconnectionReason === "user_hangup" && wasShortCall)) {
      newStatus = "needs_action";
    } else if (extracted.intent && extracted.intent !== "other") {
      newStatus = "contacted";
    } else {
      newStatus = existingStatus as LeadStatus;
    }

    const newRank = statusRank[newStatus] ?? 0;
    const finalStatus = newRank >= existingRank ? newStatus : existingStatus as LeadStatus;

    const mergedMetadata: Record<string, unknown> = {
      ...leadMeta,
      voiceSource: "retell",
      retellCallId,
      retellCallIds: mergedCallIds,
      callSid,
      durationMs,
      disconnectionReason,
      userSentiment,
      isReturningLead: metadata.isReturningLead === true || metadata.isReturningLead === "true",
      retellCallSummary: callSummary || (existingMeta.retellCallSummary as string) || undefined,
      customAnalysisData: customAnalysis || existingMeta.customAnalysisData || undefined,
    };

    if (extracted.intent) mergedMetadata.intent = extracted.intent;
    if (extracted.financing) mergedMetadata.financing = extracted.financing;
    if (extracted.preapproval_amount) mergedMetadata.preapproval_amount = extracted.preapproval_amount;
    if (extracted.lender_name) mergedMetadata.lender_name = extracted.lender_name;
    if (extracted.has_agent) mergedMetadata.has_agent = extracted.has_agent;
    if (extracted.motivation) mergedMetadata.motivation = extracted.motivation;
    if (extracted.property_address) mergedMetadata.property_address = extracted.property_address;
    if (extracted.price_expectation) mergedMetadata.price_expectation = extracted.price_expectation;
    if (extracted.listing_timeline) mergedMetadata.listing_timeline = extracted.listing_timeline;
    if (commitmentDetail) {
      mergedMetadata.commitmentDetail = commitmentDetail;
      mergedMetadata.committedAt = new Date().toISOString();
    }

    const scoreLead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string } = {
      ...typedLead,
      budget: extracted.budget ?? typedLead.budget,
      timeline: extracted.timeline ?? typedLead.timeline,
      area: extracted.area ?? typedLead.area,
      intent: extracted.intent ?? typedLead.intent,
      metadata: mergedMetadata,
      propertyInterest: extracted.property ?? extracted.property_address ?? typedLead.propertyInterest,
    };

    const score = computeLeadScore(scoreLead);

    // Pass voice-extracted qualification data through the unified ingest layer.
    // targetLeadId is set to the call's leadId so ingest updates the correct
    // row deterministically — bypassing the 10-minute soft-dedup window and
    // preventing duplicate-lead creation for calls on older leads.
    // allowOverwrite: true — fresh voice-extracted data is authoritative.
    if (existingLead?.phone) {
      await ingestLeadFromImport({
        brokerageId,
        phone: existingLead.phone,
        targetLeadId: leadId,
        name: extracted.name || undefined,
        source: existingLead.source ?? "voice",
        budget: extracted.budget || undefined,
        timeline: extracted.timeline || undefined,
        area: extracted.area || undefined,
        notes: aiSummary || undefined,
        consentStatus: "implied",
        consentSource: "voice_inbound",
        sendingPhoneNumber: callData.to_number || undefined,
        allowOverwrite: true,
        triggerAi: false,
      });
    }

    // Task #93: when isCommitted, do NOT set status='committed',
    // conversationState='committed', or appointmentBookedAt here. The downstream
    // runPostQualificationDownstream → runPostCommitmentFlow →
    // ensureCommittedLeadAccountability is the single source of truth for
    // committed transitions. We still persist the call-derived fields (score,
    // sentiment, conversation state) and any non-committed status flips.
    await updateLead(leadId, {
      status: isCommitted ? (existingLead?.status ?? finalStatus) : finalStatus,
      aiSummary: aiSummary || existingLead?.aiSummary || undefined,
      aiScore: score.total,
      aiConfidence: score.confidence,
      ...(isCommitted ? {} : {
        conversationState: finalStatus === "qualified" ? "qualified"
          : needsHuman ? "handed_off"
          : "active",
        conversationStateReason: finalStatus === "qualified"
          ? "retell_voice: qualified via conversation engine"
          : needsHuman
            ? `retell_voice: needs human — ${engineResult?.flags.human_reason ?? "escalated"}`
            : "retell_voice: call ended",
      }),
      ...(needsHuman && !isCommitted ? { ownershipState: "human_owned", ownershipChangedAt: new Date() } : {}),
      metadata: mergedMetadata,
    });

    if (isCommitted) {
      const { notifyAppointmentBooked } = await import("@/lib/notifications/appointment-booked");
      notifyAppointmentBooked({ leadId, commitmentDetail }).catch((err) =>
        console.error("[retell webhook] notifyAppointmentBooked failed:", err)
      );
    }

    if (needsHuman && !isCommitted) {
      await createOwnershipAuditEntry({
        leadId,
        changedBy: null,
        changedByName: "Voice AI System (Retell)",
        fromState: existingLead?.ownershipState ?? "ai_owned",
        toState: "human_owned",
        notes: engineResult?.flags.human_reason ?? "Voice call escalation",
      });
    }

    const summaryDedupeKey = `retell:${retellCallId}:summary`;
    let shouldInsertSummary = true;
    try {
      const summaryClaimed = await db
        .insert(processedSmsSids)
        .values({ sid: summaryDedupeKey })
        .onConflictDoNothing();
      shouldInsertSummary = (summaryClaimed.rowCount ?? 0) > 0;
    } catch { shouldInsertSummary = true; }

    if (shouldInsertSummary) {
      const summaryMessage = isCommitted
        ? `${aiSummary}\nNext Step: ${commitmentDetail}`
        : aiSummary;

      await db.insert(messages).values({
        leadId,
        brokerageId,
        direction: "outbound",
        body: (summaryMessage ?? "").slice(0, 4000),
        fromNumber: callData.to_number ?? "",
        toNumber: callData.from_number ?? "",
        twilioSid: callSid,
        isAiGenerated: true,
        metadata: {
          type: "voice.summary",
          callId: callSid || retellCallId,
          retellCallId,
          callSid,
          status: finalStatus,
          committed: isCommitted,
          commitmentDetail,
          aiScore: score.total,
          userSentiment,
          durationMs,
        },
      });
    }

    let downstreamResult: Awaited<ReturnType<typeof runPostQualificationDownstream>> | null = null;
    if (finalStatus === "qualified" || isCommitted) {
      downstreamResult = await runPostQualificationDownstream({
        leadId,
        brokerageId,
        channel: "voice",
        committed: isCommitted,
        commitmentDetail: commitmentDetail ?? undefined,
        aiSummary: aiSummary ?? undefined,
        score,
        disconnectionReason,
        transcriptText,
        wasShortCall,
      });
      console.log(`[retell-webhook] Downstream complete: agent=${downstreamResult.routedAgentId ?? "none"} nba=${downstreamResult.nbaAction}`);
    }

    await markWebhookProcessed(event.id);
    console.log(`[retell-webhook] Processed call: lead=${leadId} status=${finalStatus} committed=${isCommitted} score=${score.total} sentiment=${userSentiment || "n/a"}`);
    return NextResponse.json({ received: true, leadId, status: finalStatus, score: score.total });
  } catch (err) {
    console.error("[retell-webhook] Error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
