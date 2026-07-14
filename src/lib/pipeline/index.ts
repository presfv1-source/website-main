import {
  findOrCreateLead,
  insertMessage,
  getActiveRoutingRules,
  getLeadMessages,
  logWebhookEvent,
  markWebhookProcessed,
  updateLead,
  getAgentsForBrokerage,
  createOwnershipAuditEntry,
  matchPlaybookForLead,
  getPlaybookById,
  hasLeadPendingOrOverdueTask,
  getLeadById,
} from "@/lib/db/queries";
import { ingestLeadFromImport } from "./ingest";
import { routeLead } from "./routing";
import { validateAiResponse } from "@/lib/llm";
import { handleConversationTurn } from "@/lib/conversation-orchestrator";
import { sendSms } from "@/lib/twilio";
import { canSendOutbound, persistLeadOptOut } from "@/lib/sms/can-send-outbound";
import { sanitizeIncomingConsent } from "@/lib/sms/consent-policy";
import { notifyAgentNeedsAction, notifyOwnerNewLeadSummary } from "./notify";
import { pauseSequencesOnReply } from "./sequences";
import { isTrustModePeriod } from "@/lib/notifications/comms";
import { createInAppNotificationForBrokerage, createInAppNotification } from "@/lib/notifications/in-app";
import { computeLeadScore } from "./scoring";
import { appendNbaHistory, buildNbaHistoryEntry } from "@/lib/nba/history";
import { getEffectivePolicy } from "@/lib/db/schema";
import { fireWebhook } from "@/lib/webhooks";
import { buildHandoffPacketWithAiOpener } from "@/lib/handoff/packet";
import { db, withDbRetry } from "@/lib/db";
import { leads as leadsTable } from "@/lib/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { messages as messagesTable } from "@/lib/db/schema";
import { enqueueSms, sendSmsWithRetry } from "@/lib/sms-queue";
import { validatePhoneNumber } from "@/lib/phone-validation";
import { runPostQualificationDownstream } from "./downstream";
import { parseSchedulingIntent, isWithinBusinessHours, resolveContextualHourCommit } from "@/lib/commitment/scheduling-parser";
import { mergeAgentAvailability, formatSlotForSms, getNextAvailableSlots } from "@/lib/commitment/business-hours";
import {
  resolveBrokerageForTwilioInbound,
  summarizeTwilioRouteFailure,
} from "@/lib/twilio-inbound-routing";
import type { Lead, Message } from "@/lib/types";
import { compactConversationTrace } from "@/lib/conversation/trace";

export interface InboundSmsPayload {
  From: string;
  To: string;
  Body: string;
  MessageSid: string;
  AccountSid?: string;
  MessagingServiceSid?: string;
  NumMedia?: string;
  [key: string]: string | undefined;
}

/**
 * Insert an inbound message exactly once per Twilio MessageSid. Inbound
 * processing can legitimately re-run the same payload (durable inbound-job
 * retry after a mid-processing failure), so every inbound persist must be
 * idempotent on the provider SID or retries would duplicate timeline rows.
 */
async function insertInboundMessageOnce(data: {
  leadId: string;
  brokerageId: string;
  direction: "inbound";
  body: string;
  fromNumber: string;
  toNumber: string;
  twilioSid?: string;
}) {
  if (data.twilioSid) {
    // Best-effort dedupe: a failed lookup must never block persisting the
    // inbound message — worst case a retry writes a duplicate row, which is
    // strictly better than dropping the message.
    try {
      const existing = await db
        .select({ id: messagesTable.id })
        .from(messagesTable)
        .where(and(eq(messagesTable.twilioSid, data.twilioSid), eq(messagesTable.direction, "inbound")))
        .limit(1);
      if (existing.length > 0) {
        console.info(`[pipeline] Inbound message ${data.twilioSid} already persisted — skipping duplicate insert`);
        return;
      }
    } catch (err) {
      console.warn("[pipeline] Inbound dedupe lookup failed — inserting anyway:", err instanceof Error ? err.message : err);
    }
  }
  await insertMessage(data);
}

function slotIsExcludedByNegativeWindow(
  slotIso: string,
  excludes: { day?: string; range?: { before?: number; after?: number } } | null,
  tz: string,
): boolean {
  if (!excludes) return false;
  const slot = new Date(slotIso);
  if (Number.isNaN(slot.getTime())) return false;

  const slotParts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  })
    .formatToParts(slot)
    .reduce<Record<string, string>>((acc, part) => {
      if (part.type !== "literal") acc[part.type] = part.value;
      return acc;
    }, {});

  if (excludes.day) {
    const excluded = new Date(excludes.day);
    const excludedParts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(excluded)
      .reduce<Record<string, string>>((acc, part) => {
        if (part.type !== "literal") acc[part.type] = part.value;
        return acc;
      }, {});
    const slotDay = `${slotParts.year}-${slotParts.month}-${slotParts.day}`;
    const excludedDay = `${excludedParts.year}-${excludedParts.month}-${excludedParts.day}`;
    if (slotDay === excludedDay) return true;
  }

  const hour = Number(slotParts.hour);
  if (excludes.range?.before != null && hour < excludes.range.before) return true;
  if (excludes.range?.after != null && hour >= excludes.range.after) return true;
  return false;
}

/**
 * Has a previous run of this payload already produced an outbound reply (or an
 * honest gate-drop/send-failure record) for this inbound MessageSid? Used by
 * the retry path so a job that crashed AFTER the Twilio send never texts the
 * lead twice.
 */
async function hasOutboundForSourceSid(messageSid: string | undefined): Promise<boolean> {
  if (!messageSid) return false;
  try {
    const existing = await db
      .select({ id: messagesTable.id })
      .from(messagesTable)
      .where(
        and(
          eq(messagesTable.direction, "outbound"),
          sql`${messagesTable.metadata} ->> 'sourceMessageSid' = ${messageSid}`,
        ),
      )
      .limit(1);
    return existing.length > 0;
  } catch (err) {
    // Fail open toward normal processing: this guard only optimizes the retry
    // path; if the DB is unreachable the run will fail (and retry) anyway.
    console.warn("[pipeline] sourceMessageSid guard lookup failed:", err instanceof Error ? err.message : err);
    return false;
  }
}

export async function processInboundSms(payload: InboundSmsPayload) {
  const event = await logWebhookEvent({
    source: "twilio",
    eventType: "sms.inbound",
    payload: payload as unknown as Record<string, unknown>,
  });

  try {
    const route = await resolveBrokerageForTwilioInbound({
      to: payload.To,
      from: payload.From,
      messagingServiceSid: payload.MessagingServiceSid ?? null,
      // Fail closed: a text to an unrecognized `To` number must NOT be attached
      // to whatever brokerage the sender happens to already be a lead in. That
      // lead-phone fallback let demo/company-number traffic contaminate real
      // brokerage pipelines. Configured-number and Messaging-Service matches
      // (the A2P path) still resolve normally.
      allowLeadPhoneFallback: false,
      requireConfiguredNumber: false,
    });
    if (!route.ok || !route.brokerage) {
      const failSummary = summarizeTwilioRouteFailure(route);
      console.warn(
        `[pipeline] gate_drop reason=route_failed:${route.reason ?? "no_match"} brokerageId=null leadId=null leadPhone=${payload.From} toNumber=${payload.To} detail="${failSummary}"`,
      );
      await markWebhookProcessed(event.id, `route_failed:${route.reason ?? "no_match"}`);
      return { success: false, error: `Could not resolve brokerage: ${failSummary}`, routeFailure: route.reason ?? "no_match" };
    }
    const brokerage = route.brokerage;

    const subStatus = brokerage.subscriptionStatus ?? "inactive";
    const subInactive = subStatus === "canceled" || subStatus === "inactive" || subStatus === "past_due";

    if (subInactive || brokerage.messagingPaused) {
      const { leadId: gateLeadId } = await ingestLeadFromImport({
        brokerageId: brokerage.id,
        phone: payload.From,
        source: "sms",
        sourceDetail: `Inbound SMS to ${payload.To}`,
        sendingPhoneNumber: payload.To,
        consentStatus: "implied",
        consentSource: "sms_inbound",
        phoneDedupScope: "global",
        triggerAi: false,
      });
      await insertInboundMessageOnce({
        leadId: gateLeadId,
        brokerageId: brokerage.id,
        direction: "inbound",
        body: payload.Body,
        fromNumber: payload.From,
        toNumber: payload.To,
        twilioSid: payload.MessageSid,
      });
      const reason = subInactive ? `subscription_${subStatus}` : "messaging_paused";
      const note = subInactive
        ? `Skipped: brokerage subscription is ${subStatus}. AI did not reply to this lead — restart the subscription to resume outbound messaging.`
        : `Skipped: messaging is paused for this brokerage. AI did not reply — toggle messaging back on in Settings to resume.`;
      await insertMessage({
        leadId: gateLeadId,
        brokerageId: brokerage.id,
        direction: "outbound",
        body: note,
        fromNumber: payload.To,
        toNumber: payload.From,
        metadata: { type: "system.gate_drop", reason, simulated: true },
      });
      console.warn(
        `[pipeline] gate_drop reason=${reason} brokerageId=${brokerage.id} leadId=${gateLeadId} leadPhone=${payload.From} toNumber=${payload.To}`,
      );
      await markWebhookProcessed(event.id, reason);
      return {
        success: true,
        leadId: gateLeadId,
        brokerageId: brokerage.id,
        gated: reason,
      };
    }

    const { leadId: smsLeadId } = await ingestLeadFromImport({
      brokerageId: brokerage.id,
      phone: payload.From,
      source: "sms",
      sourceDetail: `Inbound SMS to ${payload.To}`,
      sendingPhoneNumber: payload.To,
      consentStatus: "implied",
      consentSource: "sms_inbound",
      phoneDedupScope: "global",
      triggerAi: false,
    });
    const lead = await getLeadById(smsLeadId);
    if (!lead) {
      console.error(`[pipeline] Lead not found after SMS ingest: ${smsLeadId}`);
      await markWebhookProcessed(event.id, "lead_not_found_after_ingest");
      return { success: false, error: "Lead not found after ingest" };
    }

    if (lead.optedOut) {
      console.info(`[pipeline] Lead ${lead.id} (${payload.From}) is opted out — skipping AI reply`);
      await markWebhookProcessed(event.id);
      return { success: true, leadId: lead.id, brokerageId: brokerage.id, optedOut: true };
    }

    const convState = lead.conversationState ?? "ai_conversing";
    const ownership = lead.ownershipState ?? "ai_owned";

    // Task #94: when a lead has been parked in `human_review` (typically via
    // contradictory/unparseable scheduling reply) the AI must NOT keep texting
    // back. Persist the inbound for the teammate's context, then bail. A human
    // takes over from here; outbound SMS only resumes once they explicitly
    // re-engage the AI by changing the lead state.
    if (convState === "human_review") {
      await insertInboundMessageOnce({
        leadId: lead.id,
        brokerageId: brokerage.id,
        direction: "inbound",
        body: payload.Body,
        fromNumber: payload.From,
        toNumber: payload.To,
        twilioSid: payload.MessageSid,
      });
      console.info(`[pipeline] Lead ${lead.id} is in human_review — inbound recorded, AI suppressed`);
      await markWebhookProcessed(event.id);
      return { success: true, leadId: lead.id, brokerageId: brokerage.id, humanReview: true };
    }

    const { isCommittedState, handleCommittedLeadSms, handleRescheduleSlotSelection } = await import("@/lib/commitment/confirmation-sms");
    if (isCommittedState(convState)) {
      const normalizedBody = payload.Body.trim();
      const isSlotSelection = (convState === "reschedule_requested" || convState === "awaiting_commitment") && /^[12]$/.test(normalizedBody);

      if (isSlotSelection) {
        await insertInboundMessageOnce({
          leadId: lead.id,
          brokerageId: brokerage.id,
          direction: "inbound",
          body: payload.Body,
          fromNumber: payload.From,
          toNumber: payload.To,
          twilioSid: payload.MessageSid,
        });
        const result = await handleRescheduleSlotSelection({
          leadId: lead.id,
          brokerageId: brokerage.id,
          slotChoice: parseInt(normalizedBody),
          fromNumber: payload.From,
          toNumber: payload.To,
        });
        // CRITICAL: when handleRescheduleSlotSelection successfully commits a
        // slot, it delegates to runPostCommitmentFlow which is the single
        // owner of the official lead-facing confirmation SMS. In that case
        // `outboundAlreadySent: true` is set and we MUST NOT send `result.reply`
        // here as a duplicate — runPostCommitmentFlow already sent the rich
        // confirmation (with RESCHEDULE/CANCEL footer) and inserted the
        // outbound `messages` row with metadata.type = "commitment_confirmation".
        // Sending again would deliver two confirmations to the lead and
        // duplicate the timeline. We only send (and log) the reply for
        // early-exit error paths where outboundAlreadySent is undefined.
        const replyText = result.reply ?? "";
        if (!result.outboundAlreadySent && replyText) {
          if (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid) {
            const gate = await canSendOutbound({
              leadId: lead.id,
              brokerageId: brokerage.id,
              sendingNumber: brokerage.twilioFromNumber ?? null,
            });
            if (gate.allowed) {
              await sendSms({
                to: payload.From,
                body: replyText,
                from: brokerage.twilioFromNumber ?? undefined,
                messagingServiceSid: brokerage.twilioMessagingServiceSid,
                leadId: lead.id,
              }).catch((e) => console.warn("[pipeline] SMS send failed in committed state handler:", e instanceof Error ? e.message : e));
            } else {
              console.warn(`[pipeline] gate_drop reason=${gate.reason} brokerageId=${brokerage.id} leadId=${lead.id} site=committed_state_reply`);
            }
          }
          await insertMessage({
            leadId: lead.id,
            brokerageId: brokerage.id,
            direction: "outbound",
            body: replyText,
            fromNumber: payload.To,
            toNumber: payload.From,
            isAiGenerated: true,
          });
        } else {
          console.info(`[pipeline] slot-pick committed via runPostCommitmentFlow — skipped duplicate confirmation send (lead=${lead.id})`);
        }
      } else {
        await handleCommittedLeadSms({
          leadId: lead.id,
          brokerageId: brokerage.id,
          body: payload.Body,
          fromNumber: payload.From,
          toNumber: payload.To,
          messageSid: payload.MessageSid,
        });
      }
      console.info(`[pipeline] Lead ${lead.id} is in committed state "${convState}" — handled via confirmation-only mode`);
      await markWebhookProcessed(event.id);
      return { success: true, leadId: lead.id, brokerageId: brokerage.id, committedMode: true };
    }

    let inboundInserted = false;
    if (ownership === "human_owned" || ownership === "team_queue" || convState === "handed_off") {
      await insertInboundMessageOnce({
        leadId: lead.id,
        brokerageId: brokerage.id,
        direction: "inbound",
        body: payload.Body,
        fromNumber: payload.From,
        toNumber: payload.To,
        twilioSid: payload.MessageSid,
      });
      inboundInserted = true;
      const assignedAgent = lead.assignedAgentId ?? null;
      if (assignedAgent) {
        notifyAgentNeedsAction({
          agentId: assignedAgent,
          leadName: lead.name ?? "Unknown",
          leadPhone: payload.From,
          reason: `[REPLY] Handed-off lead replied: "${payload.Body.slice(0, 80)}"`,
          brokeragePhone: payload.To,
          brokerageId: brokerage.id,
          score: lead.aiScore ?? 0,
          leadId: lead.id,
        }).catch((e) => console.warn("[pipeline] Agent handoff-reply notification failed:", e instanceof Error ? e.message : e));
      }

      let aiReEngage = false;
      if (ownership === "human_owned") {
        const handoffPolicy = getEffectivePolicy(brokerage);
        if (handoffPolicy.aiReEngageAfterHandoffAllowed) {
          const ownershipChangedAt = lead.ownershipChangedAt ? new Date(lead.ownershipChangedAt) : null;
          const minutesSinceHandoff = ownershipChangedAt
            ? (Date.now() - ownershipChangedAt.getTime()) / 60000
            : 0;
          if (minutesSinceHandoff >= handoffPolicy.callbackSlaMins) {
            aiReEngage = true;
            await updateLead(lead.id, {
              ownershipState: "ai_owned",
              conversationState: "ai_conversing",
              conversationStateReason: "policy_reengaged: agent silent beyond SLA",
              ownershipChangedAt: new Date(),
            });
            await createOwnershipAuditEntry({
              leadId: lead.id,
              changedBy: null,
              changedByName: "AI System (policy re-engage)",
              fromState: "human_owned",
              toState: "ai_owned",
              notes: "policy_reengaged",
            });
            console.info(`[pipeline] AI re-engaging lead ${lead.id} after ${Math.round(minutesSinceHandoff)}m of agent silence`);
          }
        }
      }

      if (!aiReEngage) {
        console.info(`[pipeline] Lead ${lead.id} is ${ownership}/handed_off — saved message, notified agent, no AI reply`);
        await markWebhookProcessed(event.id);
        return { success: true, leadId: lead.id, brokerageId: brokerage.id, handedOff: true };
      }

      console.info(`[pipeline] Lead ${lead.id} policy re-engaged — AI will respond`);
    }

    if (convState === "dead") {
      await updateLead(lead.id, { conversationState: "ai_conversing", conversationStateReason: "Lead replied after dead state — reactivated by AI" });
      console.info(`[pipeline] Lead ${lead.id} was dead but replied — reactivating to ai_conversing`);
    }

    const currentRescueStatus = (lead as any).rescueStatus ?? "not_rescued";
    if (currentRescueStatus === "rescue_sent" || currentRescueStatus === "reactivated" || currentRescueStatus === "no_response") {
      const { attributeRescueReply, attributeRescueReactivated } = await import("@/lib/rescue/attribution");
      await attributeRescueReply({ id: lead.id, rescueSentAt: (lead as { rescueSentAt?: Date | null }).rescueSentAt ?? null });
      if (currentRescueStatus === "rescue_sent") {
        await updateLead(lead.id, {
          rescueStatus: "reactivated",
          reactivatedAt: new Date(),
          rescueOutcome: "replied",
        });
        await attributeRescueReactivated({ id: lead.id });
        console.info(`[pipeline] Rescued lead ${lead.id} replied — marking as reactivated`);
      }
    }

    if (!inboundInserted) {
      await insertInboundMessageOnce({
        leadId: lead.id,
        brokerageId: brokerage.id,
        direction: "inbound",
        body: payload.Body,
        fromNumber: payload.From,
        toNumber: payload.To,
        twilioSid: payload.MessageSid,
      });
    }

    try {
      await pauseSequencesOnReply(lead.id);
    } catch (err) {
      console.warn("[pipeline] Failed to pause sequences on reply:", err instanceof Error ? err.message : err);
    }

    const existingMeta = (lead.metadata ?? {}) as Record<string, unknown>;
    if (typeof existingMeta.ghostRecoveryStep === "number" && existingMeta.ghostRecoveryStep > 0) {
      const { ghostRecoveryStep: _, ghostRecoveryLastSentAt: __, ...cleanMeta } = existingMeta;
      await updateLead(lead.id, {
        metadata: { ...cleanMeta, ghostRecoveryStep: 0 },
      });
      console.info(`[pipeline] Reset ghostRecoveryStep for lead ${lead.id} on inbound reply`);
    }

    let routingResult: { agentId: string | null; mode: string } | null = null;
    const isPro = brokerage.plan === "pro";

    const trustMode = isTrustModePeriod((brokerage as { launchedAt?: Date | null }).launchedAt ?? null);

    if (lead.status === "new") {
      fireWebhook(brokerage.id, "lead.created", {
        leadId: lead.id, phone: payload.From, source: "sms",
      }).catch((e) => console.warn("[pipeline] lead.created webhook failed:", e instanceof Error ? e.message : e));

      createInAppNotificationForBrokerage({
        brokerageId: brokerage.id,
        type: "new_lead",
        title: `New lead: ${lead.name ?? payload.From}`,
        body: `Source: SMS`,
        leadId: lead.id,
        roles: trustMode ? undefined : ["owner", "broker", "broker"],
      }).catch((e) => console.warn("[pipeline] new_lead in-app notification failed:", e instanceof Error ? e.message : e));

      if (trustMode) {
        await notifyOwnerNewLeadSummary({
          brokerageId: brokerage.id,
          brokeragePhone: payload.To,
          leadName: lead.name ?? "Unknown",
          leadPhone: payload.From,
          source: "SMS",
          sourceDetail: `Inbound SMS to ${payload.To}`,
          leadId: lead.id,
        });
      }

      const claimMode = isPro && ((brokerage as { claimTimeoutMinutes?: number }).claimTimeoutMinutes ?? 10) > 0;

      const initialPolicy = getEffectivePolicy(brokerage);
      if (isPro && !claimMode && initialPolicy.autoRoutingEnabled) {
        routingResult = await routeLead(brokerage.id, lead.id);

        if (routingResult?.agentId) {
          fireWebhook(brokerage.id, "lead.assigned", {
            leadId: lead.id, agentId: routingResult.agentId, mode: routingResult.mode,
          }).catch((e) => console.warn("[pipeline] lead.assigned webhook failed:", e instanceof Error ? e.message : e));
        }
      } else if (isPro && !claimMode && !initialPolicy.autoRoutingEnabled) {
        console.info(`[pipeline] Auto-routing disabled by brokerage policy for lead ${lead.id}`);
      } else if (!isPro && !trustMode) {
        await notifyOwnerNewLeadSummary({
          brokerageId: brokerage.id,
          brokeragePhone: payload.To,
          leadName: lead.name ?? "Unknown",
          leadPhone: payload.From,
          source: "SMS",
          sourceDetail: `Inbound SMS to ${payload.To}`,
          leadId: lead.id,
        });
      }
    }

    fireWebhook(brokerage.id, "message.received", {
      leadId: lead.id, from: payload.From, body: payload.Body,
    }).catch((e) => console.warn("[pipeline] message.received webhook failed:", e instanceof Error ? e.message : e));

    let aiReplyText: string | null = null;
    let aiSendOutcome: string | null = null;
    try {
      // Retry idempotency: a durable inbound-job retry re-enters this function
      // with the same MessageSid. If a previous run already produced an
      // outbound record for this inbound (sent, gate-dropped, or honestly
      // failed), the AI-reply work is done — never text the lead twice.
      if (await hasOutboundForSourceSid(payload.MessageSid)) {
        console.info(`[pipeline] Outbound already recorded for inbound ${payload.MessageSid} — skipping AI reply (retry)`);
        await markWebhookProcessed(event.id);
        return {
          success: true,
          leadId: lead.id,
          brokerageId: brokerage.id,
          isNewLead: false,
          routing: routingResult,
          aiReply: null,
          retrySkipped: true,
        };
      }

      const [dbMessages, brokerageAgents] = await withDbRetry(
        () =>
          Promise.all([
            getLeadMessages(lead.id),
            getAgentsForBrokerage(brokerage.id),
          ]),
        { label: "ai-reply reads" },
      );

      const leadMeta = (lead.metadata ?? {}) as Record<string, unknown>;
      const typedLead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string } = {
        id: lead.id,
        brokerageId: brokerage.id,
        name: lead.name ?? "Unknown",
        phone: lead.phone,
        email: lead.email ?? "",
        status: lead.status as Lead["status"],
        source: lead.source ?? "sms",
        intent: typeof leadMeta.intent === "string" ? leadMeta.intent : undefined,
        area: lead.propertyInterest ?? undefined,
        budget: lead.budget ?? undefined,
        timeline: lead.timeline ?? undefined,
        metadata: leadMeta,
        propertyInterest: lead.propertyInterest ?? undefined,
      };

      const typedMessages: Message[] = dbMessages.map((m) => ({
        id: m.id,
        direction: m.direction as Message["direction"],
        body: m.body,
        createdAt: m.createdAt?.toISOString() ?? new Date().toISOString(),
        leadId: m.leadId,
        from: m.fromNumber ?? undefined,
        to: m.toNumber ?? undefined,
      }));

      const activeAgentNames = brokerageAgents
        .filter(a => a.isActive && a.role !== "owner" && a.name)
        .map(a => a.name!.split(" ")[0]);

      let playbookOverrides: import("../llm").PlaybookOverrides | null = null;
      try {
        let matchedPlaybook: Awaited<ReturnType<typeof matchPlaybookForLead>> = null;
        if (lead.playbookId) {
          matchedPlaybook = await getPlaybookById(lead.playbookId);
        }
        if (!matchedPlaybook) {
          const intentForMatch = typeof leadMeta.intent === "string" ? leadMeta.intent : undefined;
          matchedPlaybook = await matchPlaybookForLead(brokerage.id, lead.source, intentForMatch);
          if (matchedPlaybook) {
            await updateLead(lead.id, { playbookId: matchedPlaybook.id });
            console.info(`[pipeline] Matched playbook "${matchedPlaybook.displayName}" for lead ${lead.id}`);
          }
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
        console.warn("[pipeline] Playbook matching failed:", err instanceof Error ? err.message : err);
      }

      let proposedSlotsForLlm: string[] | undefined;
      let proposedSlotDates: Date[] | undefined;
      let proposedSlotTimezone: string = brokerage.timezone ?? "America/New_York";
      try {
        const { mergeAgentAvailability, getNextAvailableSlots, formatSlotForSms } = await import("@/lib/commitment/business-hours");
        const assignedAgent = lead.assignedAgentId
          ? brokerageAgents.find(a => a.id === lead.assignedAgentId)
          : null;
        const agentAvail = assignedAgent ? {
          workingDays: assignedAgent.workingDays as number[] | null,
          workingHoursStart: assignedAgent.workingHoursStart,
          workingHoursEnd: assignedAgent.workingHoursEnd,
          timezone: assignedAgent.timezone,
        } : null;
        // Only use mergeAgentAvailability's timezone when an agent is actually
        // assigned. Otherwise mergeAgentAvailability falls back to America/New_York
        // for null agents — that would silently propose slots in the wrong tz for
        // brokerages outside ET. Keep the brokerage tz as the source of truth here.
        if (assignedAgent) {
          const merged = mergeAgentAvailability(brokerage.businessHours, agentAvail);
          proposedSlotTimezone = merged.timezone;
        }
        const slots = getNextAvailableSlots(brokerage.businessHours, proposedSlotTimezone, 2, undefined, agentAvail);
        if (slots.length >= 2) {
          proposedSlotDates = slots.slice(0, 2);
          proposedSlotsForLlm = proposedSlotDates.map(d => formatSlotForSms(d, proposedSlotTimezone));
        }
      } catch (err) {
        console.warn("[pipeline] Failed to compute proposed slots:", err instanceof Error ? err.message : err);
      }

      const inboundCount = typedMessages.filter(m => m.direction === "inbound").length;
      const lastInbound = typedMessages.filter(m => m.direction === "inbound").sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
      const lastInboundMinutesAgo = lastInbound
        ? Math.round((Date.now() - new Date(lastInbound.createdAt).getTime()) / 60000)
        : null;
      const hasPendingTask = await hasLeadPendingOrOverdueTask(lead.id);

      const orchestratorTurn = await handleConversationTurn({
        lead: typedLead,
        messages: typedMessages,
        channel: "sms",
        proposedSlots: proposedSlotsForLlm,
        brokerageConfig: {
          name: brokerage.name,
          aiProvider: brokerage.aiProvider,
          aiModel: brokerage.aiModel,
          aiSystemPrompt: brokerage.aiSystemPrompt,
          qualificationPrompt: brokerage.qualificationPrompt,
          firstMessageTemplate: brokerage.firstMessageTemplate,
          followUpTemplate: brokerage.followUpTemplate,
          market: brokerage.marketArea,
          cta: brokerage.cta,
          businessHours: brokerage.businessHours,
          specialties: brokerage.specialties,
          timezone: brokerage.timezone,
          agentNames: activeAgentNames,
          conversationStyle: (brokerage as any).conversationStyle ?? "conversational",
          playbook: playbookOverrides,
        },
        sourceEventId: payload.MessageSid,
        handoffThreshold: playbookOverrides?.handoffThreshold ?? 60,
        escalationMinutes: brokerage.escalationMinutes ?? 30,
        hasPendingTask,
        lastInboundMinutesAgo,
        lastAgentActivityMinutesAgo: null,
      });
      const llmResult = orchestratorTurn.llmResult;

      const validation = validateAiResponse(llmResult.replyText);
      if (!validation.valid && validation.reason === "empty_response") {
        console.warn(`[pipeline] AI generated empty/invalid response for lead ${lead.id} — flagging for review`);
        await updateLead(lead.id, { needsActionReason: "ai_review" });
        await markWebhookProcessed(event.id);
        return {
          success: true,
          leadId: lead.id,
          brokerageId: brokerage.id,
          isNewLead: lead.status === "new",
          routing: null,
          aiReply: null,
        };
      }
      if (validation.sanitized) {
        llmResult.replyText = validation.sanitized;
        console.info(`[pipeline] AI response truncated for lead ${lead.id} (was >300 chars)`);
      }

      const outboundMessages = typedMessages
        .filter(m => m.direction === "outbound")
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 3);

      if (outboundMessages.length >= 3) {
        const bodies = outboundMessages.map(m => m.body.toLowerCase().split(/\s+/));
        const getWords = (arr: string[]) => new Set(arr.filter(w => w.length > 3));
        const overlap = (a: Set<string>, b: Set<string>) => {
          let count = 0;
          for (const w of a) { if (b.has(w)) count++; }
          return a.size > 0 ? count / a.size : 0;
        };
        const w0 = getWords(bodies[0]);
        const w1 = getWords(bodies[1]);
        const w2 = getWords(bodies[2]);
        const sim01 = overlap(w0, w1);
        const sim12 = overlap(w1, w2);
        if (sim01 > 0.6 && sim12 > 0.6) {
          console.warn(`[pipeline] Loop detected for lead ${lead.id} — handing off to human`);
          llmResult.replyText = "Let me have someone from the team reach out to you directly — hang tight!";
          llmResult.needsHuman = true;
          llmResult.humanReason = "conversation_loop_detected";
          const prevOwnership = lead.ownershipState ?? "ai_owned";
          await updateLead(lead.id, { conversationState: "handed_off", conversationStateReason: "conversation_loop_detected: AI repeated similar message 3 times", ownershipState: "human_owned", ownershipChangedAt: new Date() });
          await createOwnershipAuditEntry({
            leadId: lead.id,
            changedBy: null,
            changedByName: "AI System",
            fromState: prevOwnership,
            toState: "human_owned",
            notes: "conversation_loop_detected",
          });
          try {
            const loopSnapLead = {
              ...lead,
              name: lead.name ?? "Unknown",
              ownershipState: "human_owned" as const,
              conversationState: "handed_off",
              metadata: (lead.metadata ?? {}) as Record<string, unknown>,
              propertyInterest: lead.propertyInterest ?? undefined,
            };
            const loopScore = computeLeadScore(loopSnapLead as unknown as Parameters<typeof computeLeadScore>[0]);
            const packet = await buildHandoffPacketWithAiOpener(
              loopSnapLead as unknown as Parameters<typeof buildHandoffPacketWithAiOpener>[0],
              loopScore,
              typedMessages as Parameters<typeof buildHandoffPacketWithAiOpener>[2]
            );
            const loopEnvelope = { ...packet as unknown as Record<string, unknown>, snapshotAt: new Date().toISOString() };
            await db.update(leadsTable).set({ handoffPacketSnapshot: loopEnvelope, updatedAt: new Date() }).where(eq(leadsTable.id, lead.id));
          } catch (e) {
            console.error("[pipeline] loop handoff snapshot error:", e);
          }
        }
      }

      aiReplyText = llmResult.replyText;

      // Hard opt-out via LLM intent: if the model classified this inbound as an
      // opt-out request, persist a permanent opt-out idempotently and stop. We
      // do NOT send the AI reply (that would be an outbound after opt-out). The
      // deterministic natural-language matcher in the webhook handles the common
      // phrases up-front; this catches anything the model recognizes beyond it.
      if (llmResult.extracted.intent === "opt_out") {
        await persistLeadOptOut({
          brokerageId: brokerage.id,
          leadId: lead.id,
          leadPhone: lead.phone,
          sendingNumber: payload.To,
          source: "llm_opt_out_intent",
        });
        console.info(`[pipeline] LLM opt_out intent — persisted hard opt-out for lead ${lead.id}`);
        await markWebhookProcessed(event.id);
        return {
          success: true,
          leadId: lead.id,
          brokerageId: brokerage.id,
          optedOut: true,
        };
      }

      const updateData: Parameters<typeof updateLead>[1] = {};
      // ISSUE 3 state: set when the lead volunteered a concrete time at
      // qualification and we committed directly (see gate below). Drives the
      // downstream dispatch to run the committed post-commitment flow.
      let committedFromAcceptedCommitment = false;
      let acceptedCommitmentDetail: string | undefined;
      if (llmResult.summary) updateData.aiSummary = llmResult.summary;
      if (llmResult.extracted.budget) updateData.budget = llmResult.extracted.budget;
      if (llmResult.extracted.timeline) updateData.timeline = llmResult.extracted.timeline;
      if (llmResult.extracted.area) updateData.propertyInterest = llmResult.extracted.area;
      if (llmResult.extracted.property) updateData.propertyInterest = llmResult.extracted.property;
      if (llmResult.extracted.name && llmResult.extracted.name !== lead.name) {
        updateData.name = llmResult.extracted.name;
        console.info(`[pipeline] AI captured lead name leadId=${lead.id} name="${llmResult.extracted.name}" prev="${lead.name ?? ""}"`);
      }

      const metaUpdates: Record<string, unknown> = { ...orchestratorTurn.metaUpdates };
      if (Object.keys(metaUpdates).length > 0) {
        updateData.metadata = { ...leadMeta, ...metaUpdates };
      }
      const scoreLead = orchestratorTurn.scoreLead;
      const score = orchestratorTurn.score;
      const humanReviewCheck = orchestratorTurn.humanReviewCheck;

      updateData.aiScore = score.total;
      updateData.aiConfidence = score.confidence;

      const nbaResult = orchestratorTurn.nbaResult;
      updateData.nbaAction = nbaResult.action;
      updateData.nbaReason = nbaResult.reason;
      updateData.nbaComputedAt = new Date();
      updateData.missingFields = nbaResult.missingFields;
      updateData.blockers = nbaResult.blockers;
      updateData.riskLevel = nbaResult.riskLevel;
      updateData.riskLevelReason = nbaResult.riskLevelReason;
      updateData.qualificationPct = nbaResult.qualificationPct;
      appendNbaHistory(lead.id, buildNbaHistoryEntry(nbaResult.action, nbaResult.reason, nbaResult.riskLevel, nbaResult.qualificationPct)).catch((e) => console.warn("[pipeline] Failed to append NBA history:", e instanceof Error ? e.message : e));

      const urgentHandoff = orchestratorTurn.urgentHandoff;

      const slotsForCommitment = proposedSlotDates && proposedSlotsForLlm
        ? proposedSlotDates.map((d, i) => ({ iso: d.toISOString(), label: proposedSlotsForLlm![i] }))
        : null;

      // SERVER-SIDE GATING: commitment-first is enforced regardless of LLM compliance.
      // If the orchestrator says commitment is eligible AND we have slots AND
      // the situation isn't urgent, the lead MUST go to
      // awaiting_commitment instead of straight-to-qualified handoff. If the LLM didn't
      // comply with the commitment-offer prompt, override its reply with a deterministic
      // two-slot offer so the lead still sees real choices.
      const qualReached =
        (orchestratorTurn.action === "offer_callback_slots" || orchestratorTurn.action === "commit_callback") &&
        lead.status !== "qualified" &&
        lead.status !== "converted";
      // Commitment-first gating: ONLY true NBA qualification (qualReached) may
      // promote a lead into awaiting_commitment. The LLM's `commitmentOffered`
      // flag is treated as corroboration — never as a standalone trigger — so
      // the model cannot prematurely qualify a lead by setting the flag early.
      const shouldEnforceCommitment =
        !urgentHandoff &&
        qualReached;

      // ISSUE 3: honor a time the lead VOLUNTEERS at the moment of
      // qualification. Previously, if the same inbound message that pushed a
      // lead over the qualification line also named a concrete time
      // ("sure — Tuesday at 2 works"), we ignored it and re-offered our own
      // two slots. Parse the inbound; if it's a specific/third-party future
      // time inside business hours AND the lead just qualified, commit to THAT
      // time instead of re-offering. Uses the same parser and in-hours gate as
      // the awaiting_commitment free-form commit, so behavior stays consistent.
      const commitTz = proposedSlotTimezone ?? brokerage.timezone ?? "America/New_York";
      const mergedCommitHours = mergeAgentAvailability(brokerage.businessHours, null);
      const commitHours = { days: mergedCommitHours.range.days, start: mergedCommitHours.range.start, end: mergedCommitHours.range.end };
      const currentSchedulingIntent = parseSchedulingIntent(payload.Body ?? "", {
        brokerageHours: commitHours,
        agentHours: commitHours,
        tz: commitTz,
      });
      const currentNegativeWindow =
        currentSchedulingIntent.kind === "negative_window" ? currentSchedulingIntent.excludes : null;

      // Latest day the lead has anchored anywhere in the recent conversation
      // (e.g. "anything on Tuesday" a couple turns ago). Used to (a) resolve a
      // bare clock hour in the CURRENT message against the right day ("12 works
      // for me" → Tuesday 12pm) instead of defaulting to the first proposed
      // slot, and (b) generate the commitment slots for the day the lead
      // actually asked about instead of the generic next business day.
      let contextDayHint: Date | null = null;
      // Most recent CONCRETE (day + clock time) commitment the lead volunteered
      // anywhere in the recent conversation. Distinct from `contextDayHint`
      // (which also captures vague day-only mentions): only a `specific` intent
      // carrying a full datetime sets this. Used to honor a time the lead
      // accepted a turn or two earlier while a hard qualification gate was still
      // open (e.g. "Monday at 3 works" → then "no" to "working with an agent?").
      let contextSpecificAt: Date | null = null;
      {
        const recentInbound = typedMessages
          .filter((m) => m.direction === "inbound" && m.body)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, 5);
        for (const m of recentInbound) {
          const di = parseSchedulingIntent(m.body, { brokerageHours: commitHours, tz: commitTz });
          if (di.kind === "specific" && di.at) {
            contextDayHint = new Date(di.at);
            contextSpecificAt = new Date(di.at);
            break;
          }
          if (di.kind === "vague" && di.day) { contextDayHint = new Date(di.day); break; }
        }
      }

      let acceptedCommitment: { iso: string; detail: string; formatted: string } | null = null;
      // Require an explicit scheduling cue before we trust a parsed time as a
      // volunteered commitment. This prevents an incidental numeric/clock-like
      // token (e.g. a price or "12.15") from auto-committing a lead. Only a
      // message that actually talks about scheduling (a day/time-of-day word,
      // am/pm, "at <time>", "works", "call", "book", etc.) can commit directly.
      const hasSchedulingCue =
        /\b(mon(day)?|tue(s|sday)?|wed(nesday)?|thu(r|rs|rsday)?|fri(day)?|sat(urday)?|sun(day)?|today|tonight|tomorrow|morning|afternoon|evening|noon|o'?clock|works?|sounds?\s+good|let'?s?\s+do|book|schedul|meet|appointment|available|free|call)\b|\b[ap]\.?m\.?\b|\bat\s+\d/i.test(
          payload.Body ?? "",
        );
      if (shouldEnforceCommitment && hasSchedulingCue) {
        const volunteeredIntent = parseSchedulingIntent(payload.Body, {
          brokerageHours: commitHours,
          agentHours: commitHours,
          tz: commitTz,
        });
        if (
          (volunteeredIntent.kind === "specific" ||
            (volunteeredIntent.kind === "third_party" && volunteeredIntent.at)) &&
          volunteeredIntent.at
        ) {
          const requested = new Date(volunteeredIntent.at);
          if (requested.getTime() > Date.now() && isWithinBusinessHours(requested, commitHours, commitTz)) {
            const formatted = formatSlotForSms(requested, commitTz);
            acceptedCommitment = {
              iso: requested.toISOString(),
              detail: `callback_window: ${formatted}`,
              formatted,
            };
          }
        }
        // Contextual clock hour: the current message names a time ("12 works for
        // me") but no day of its own — resolve it against the day the lead
        // anchored earlier so we commit the RIGHT day+time directly instead of
        // letting a later "yes/thanks" default to the first proposed slot.
        if (!acceptedCommitment && contextDayHint) {
          const ctxAt = resolveContextualHourCommit(payload.Body ?? "", {
            contextDay: contextDayHint,
            hours: commitHours,
            tz: commitTz,
          });
          if (ctxAt) {
            const formatted = formatSlotForSms(ctxAt, commitTz);
            acceptedCommitment = {
              iso: ctxAt.toISOString(),
              detail: `callback_window: ${formatted}`,
              formatted,
            };
            console.info(`[pipeline] Lead ${lead.id} named a contextual time (${formatted}) resolved against an earlier day hint — committing directly.`);
          }
        }
      }

      // Deferred-acceptance honor: the lead named a concrete time a turn or two
      // ago ("Monday at 3 works") but at that moment a hard qualification gate
      // (e.g. "are you working with an agent?") was still open, so we couldn't
      // commit yet. Now that qualification is satisfied and the CURRENT message
      // carries no scheduling cue of its own (it's the gate answer, e.g. "no"),
      // re-offering fresh slots would ask the scheduling question a second time.
      // Honor the earlier-volunteered time directly instead. Scoped to
      // `!hasSchedulingCue` so a current message that IS about scheduling
      // (accepting a different time, or rejecting/changing the earlier one) is
      // left to the parser / re-offer path above rather than auto-committing a
      // stale time.
      // Negative scheduling intent guard: an explicit rejection/change of the
      // earlier time must NOT be auto-committed. Most rejections ("doesn't
      // work", "not available") already set `hasSchedulingCue` and are excluded,
      // but cue-less rejections ("cancel", "different time", "no longer",
      // "never mind") would otherwise slip through. A bare "no" is intentionally
      // NOT matched here — it's the expected answer to the final qualification
      // gate ("working with an agent?") and must still commit the earlier time.
      const hasNegativeSchedulingIntent =
        /\b(cancel|reschedul|never\s?mind|changed?\s+my\s+mind|different\s+time|another\s+time|no\s+longer|not\s+work|doesn'?t\s+work|does\s+not\s+work|won'?t\s+work|can'?t\s+(make|do)|too\s+(early|late)|busy\s+then)\b/i.test(
          payload.Body ?? "",
        );
      if (
        shouldEnforceCommitment &&
        !acceptedCommitment &&
        !hasSchedulingCue &&
        !hasNegativeSchedulingIntent &&
        contextSpecificAt
      ) {
        const requested = contextSpecificAt;
        if (requested.getTime() > Date.now() && isWithinBusinessHours(requested, commitHours, commitTz)) {
          const formatted = formatSlotForSms(requested, commitTz);
          acceptedCommitment = {
            iso: requested.toISOString(),
            detail: `callback_window: ${formatted}`,
            formatted,
          };
          console.info(`[pipeline] Lead ${lead.id} volunteered a concrete time (${formatted}) before clearing the final qualification gate — committing directly instead of re-offering slots.`);
        }
      }

      // No-slot fallback: if qualified but slot generation failed, we must NOT
      // fall through to the standard handoff — that would violate the
      // commitment-first contract. Instead, keep the lead in
      // awaiting_commitment with an open scheduling prompt; the timeout cron
      // will escalate if no reply comes back within the policy window.
      if (acceptedCommitment) {
        // Direct commit to the lead's volunteered time — no slot re-offer.
        updateData.status = "qualified";
        updateData.conversationState = "committed";
        updateData.conversationStateReason = "Lead volunteered a specific time at qualification — committed directly";
        updateData.ownershipState = "ai_owned";
        updateData.needsActionReason = null;
        const meta = { ...leadMeta, ...metaUpdates } as Record<string, unknown>;
        meta.commitmentSlotIso = acceptedCommitment.iso;
        meta.committedAt = new Date().toISOString();
        meta.commitmentDetail = acceptedCommitment.detail;
        meta.commitmentVerified = false;
        meta.commitmentLanguage = "callback_window";
        meta.commitmentSourceDetail = "sms_qualification";
        if (meta.pendingHumanQuestions) delete meta.pendingHumanQuestions;
        updateData.metadata = meta;
        committedFromAcceptedCommitment = true;
        acceptedCommitmentDetail = acceptedCommitment.detail;
        llmResult.replyText = `You're all set — one of our agents will call you around ${acceptedCommitment.formatted}.`;
        llmResult.needsHuman = false;
        llmResult.commitmentOffered = false;
        console.info(`[pipeline] Lead ${lead.id} volunteered a concrete time (${acceptedCommitment.formatted}) at qualification — committing directly instead of re-offering slots.`);
      } else if (shouldEnforceCommitment && !slotsForCommitment) {
        updateData.status = "qualified";
        updateData.conversationState = "awaiting_commitment";
        updateData.conversationStateReason = "Qualified — slot generation unavailable, awaiting lead-proposed time";
        updateData.ownershipState = "ai_owned";
        updateData.needsActionReason = null;
        const meta = { ...leadMeta, ...metaUpdates } as Record<string, unknown>;
        // Mark the SLA window starting point so commitment-timeout cron escalates.
        meta.proposedSlotsAt = new Date().toISOString();
        meta.proposedSlots = []; // explicit empty — cancel-recovery still cleans these
        if (meta.pendingHumanQuestions) delete meta.pendingHumanQuestions;
        updateData.metadata = meta;

        const fallbackReply = `Got it — let's lock in a quick call. What day and time window works for you (e.g. "tomorrow afternoon" or "Friday 4pm")?`;
        llmResult.replyText = fallbackReply;
        llmResult.needsHuman = false;
        llmResult.commitmentOffered = true;
        console.warn(`[pipeline] Lead ${lead.id} qualified but no slots available — awaiting_commitment with open prompt.`);
      } else if (shouldEnforceCommitment && slotsForCommitment) {
        updateData.status = "qualified";
        updateData.conversationState = "awaiting_commitment";
        updateData.conversationStateReason = llmResult.commitmentOffered
          ? "AI offered two slots — awaiting lead pick"
          : "Qualification reached — server enforced commitment offer";
        updateData.ownershipState = "ai_owned";
        updateData.needsActionReason = null;
        const meta = { ...leadMeta, ...metaUpdates } as Record<string, unknown>;
        const filterRejectedSlots = (slots: { iso: string; label: string }[]) =>
          slots.filter((slot) => !slotIsExcludedByNegativeWindow(slot.iso, currentNegativeWindow, commitTz));
        let finalSlots = filterRejectedSlots(slotsForCommitment);
        // Honor a day the lead already asked about: regenerate the two offered
        // slots starting from that day so the concrete offer matches the request
        // (lead said "Tuesday" → offer Tuesday times, not the default Monday).
        if (contextDayHint) {
          try {
            const assignedForSlots = lead.assignedAgentId
              ? brokerageAgents.find((a) => a.id === lead.assignedAgentId)
              : null;
            const avForSlots = assignedForSlots ? {
              workingDays: assignedForSlots.workingDays as number[] | null,
              workingHoursStart: assignedForSlots.workingHoursStart,
              workingHoursEnd: assignedForSlots.workingHoursEnd,
              timezone: assignedForSlots.timezone,
            } : null;
            const startFrom = new Date(contextDayHint.getTime() - 60 * 60 * 1000);
            const regen = getNextAvailableSlots(brokerage.businessHours, proposedSlotTimezone, 8, startFrom, avForSlots);
            if (regen.length >= 2) {
              const clean = filterRejectedSlots(
                regen.map((d) => ({ iso: d.toISOString(), label: formatSlotForSms(d, proposedSlotTimezone) })),
              );
              if (clean.length >= 2) finalSlots = clean.slice(0, 2);
            }
          } catch (err) {
            console.warn("[pipeline] Failed to regenerate slots around day hint:", err instanceof Error ? err.message : err);
          }
        }
        if (finalSlots.length < 2 && currentNegativeWindow) {
          try {
            const assignedForSlots = lead.assignedAgentId
              ? brokerageAgents.find((a) => a.id === lead.assignedAgentId)
              : null;
            const avForSlots = assignedForSlots ? {
              workingDays: assignedForSlots.workingDays as number[] | null,
              workingHoursStart: assignedForSlots.workingHoursStart,
              workingHoursEnd: assignedForSlots.workingHoursEnd,
              timezone: assignedForSlots.timezone,
            } : null;
            const startFrom = currentNegativeWindow.day
              ? new Date(new Date(currentNegativeWindow.day).getTime() + 26 * 60 * 60 * 1000)
              : new Date();
            const regen = getNextAvailableSlots(brokerage.businessHours, proposedSlotTimezone, 8, startFrom, avForSlots);
            const clean = filterRejectedSlots(
              regen.map((d) => ({ iso: d.toISOString(), label: formatSlotForSms(d, proposedSlotTimezone) })),
            );
            if (clean.length >= 2) finalSlots = clean.slice(0, 2);
          } catch (err) {
            console.warn("[pipeline] Failed to regenerate slots after negative scheduling window:", err instanceof Error ? err.message : err);
          }
        }
        if (finalSlots.length < 2) {
          finalSlots = slotsForCommitment.slice(0, 2);
        }
        meta.proposedSlots = finalSlots;
        meta.proposedSlotsTimezone = proposedSlotTimezone;
        meta.proposedSlotsAt = new Date().toISOString();
        if (meta.pendingHumanQuestions) delete meta.pendingHumanQuestions;
        updateData.metadata = meta;

        // ALWAYS present the exact concrete slots we stored, so the lead-facing
        // offer, the stored proposedSlots, and the eventually-booked slot are
        // the SAME (single source of truth). Previously, when the LLM set
        // commitment_offered we kept its free-text offer ("what time works on
        // Tuesday?") while storing our own default slots — a desync that let a
        // later "yes/thanks" book a time the lead never actually saw. The
        // deterministic offer below cannot drift from what gets booked.
        const [s1, s2] = finalSlots;
        const concreteOffer = `Got it — let's lock in a quick call. Would ${s1.label} work, or is ${s2.label} better? Or just text a time that works for you.`;
        if (!llmResult.commitmentOffered) {
          console.warn(`[pipeline] LLM did NOT set commitment_offered for lead ${lead.id} despite qualification; using deterministic slot offer.`);
        } else if (llmResult.replyText !== concreteOffer) {
          console.info(`[pipeline] Overriding LLM free-text offer with deterministic concrete slots for lead ${lead.id} (offered==stored==bookable).`);
        }
        llmResult.replyText = concreteOffer;
        llmResult.needsHuman = false;
        llmResult.commitmentOffered = true;

        console.info(`[pipeline] Lead ${lead.id} entered awaiting_commitment with slots: ${finalSlots.map((s) => s.label).join(" | ")}`);
      } else if (llmResult.needsHuman && urgentHandoff) {
        updateData.status = "needs_action";
        updateData.conversationState = "handed_off";
        updateData.conversationStateReason = llmResult.humanReason ?? "Urgent handoff triggered by AI";
        updateData.ownershipState = "human_owned";
        updateData.ownershipChangedAt = new Date();
        updateData.aiSummary = `[NEEDS AGENT] ${llmResult.humanReason ?? "Lead asked a question requiring human help"}. ${llmResult.summary}`;
        const prevOwnershipState = lead.ownershipState ?? "ai_owned";
        await createOwnershipAuditEntry({
          leadId: lead.id,
          changedBy: null,
          changedByName: "AI System",
          fromState: prevOwnershipState,
          toState: "human_owned",
          notes: llmResult.humanReason ?? "Urgent handoff triggered by AI",
        });
        console.info(`[pipeline] Handoff triggered for lead ${lead.id}: ${llmResult.humanReason}`);
      } else if (llmResult.needsHuman && !urgentHandoff) {
        const pendingQuestions = (leadMeta.pendingHumanQuestions as string[] | undefined) ?? [];
        const newQuestion = llmResult.humanReason ?? "Lead asked a question requiring human help";
        if (!pendingQuestions.includes(newQuestion)) {
          pendingQuestions.push(newQuestion);
        }
        metaUpdates.pendingHumanQuestions = pendingQuestions;
        updateData.metadata = { ...leadMeta, ...metaUpdates };
        updateData.needsActionReason = "agent_question_pending";
        updateData.aiSummary = `[AGENT Q PENDING] ${newQuestion}. AI continuing qualification. ${llmResult.summary}`;
        console.info(`[pipeline] Soft handoff for lead ${lead.id}: "${newQuestion}" — AI continues qualifying`);
      } else if (!orchestratorTurn.policyBoundary && humanReviewCheck.trigger && lead.status !== "qualified" && lead.status !== "converted" && lead.status !== "needs_action") {
        updateData.status = "human_review";
        updateData.needsActionReason = "other";
        updateData.aiSummary = `[NEEDS REVIEW] ${humanReviewCheck.reason}. ${llmResult.summary}`;
        console.info(`[pipeline] Human review triggered for lead ${lead.id}: ${humanReviewCheck.reason}`);
      } else if (!orchestratorTurn.policyBoundary && nbaResult.action === "route_now" && lead.status !== "qualified" && lead.status !== "converted") {
        updateData.status = "qualified";
        updateData.conversationState = "qualified";
        updateData.conversationStateReason = nbaResult.reason;
        updateData.needsActionReason = null;
        if (leadMeta.pendingHumanQuestions) {
          const { pendingHumanQuestions: _, ...cleanMeta } = { ...leadMeta, ...metaUpdates };
          updateData.metadata = cleanMeta;
        }
        console.info(`[pipeline] Lead ${lead.id} qualified via NBA route_now: ${nbaResult.reason}`);
      }

      if (llmResult.extracted.intent === "declined_interest") {
        updateData.status = "dead";
        updateData.conversationState = "dead";
        updateData.conversationStateReason = "Lead explicitly declined interest";
        console.info(`[pipeline] Lead ${lead.id} declined interest — setting status to dead`);
      }

      if (orchestratorTurn.policyBoundary?.terminal) {
        updateData.status = "dead";
        updateData.conversationState = "dead";
        updateData.conversationStateReason = `Policy boundary: ${orchestratorTurn.policyBoundary.kind}`;
        updateData.ownershipState = "ai_owned";
        updateData.needsActionReason = null;
        console.info(`[pipeline] Lead ${lead.id} closed by deterministic policy boundary: ${orchestratorTurn.policyBoundary.kind}`);
      }

      if (!orchestratorTurn.policyBoundary && llmResult.humanReason === "requested_call") {
        updateData.needsActionReason = "requested_call";
        console.info(`[pipeline] Lead ${lead.id} requested a call — notifying agent`);
      }

      const currentMeta = (updateData.metadata ?? { ...leadMeta, ...metaUpdates }) as Record<string, unknown>;
      currentMeta.orchestratorState = orchestratorTurn.policyBoundary?.terminal
        ? "dead"
        : orchestratorTurn.stateTransition.nextState;
      currentMeta.lastOrchestratorTrace = compactConversationTrace(orchestratorTurn.trace);
      const prevMessageCount = typeof currentMeta.messageCount === "number" ? currentMeta.messageCount : 0;
      currentMeta.messageCount = prevMessageCount + 1;

      const fieldsAnswered: string[] = [];
      if (llmResult.extracted.budget || lead.budget) fieldsAnswered.push("budget");
      if (llmResult.extracted.timeline || lead.timeline) fieldsAnswered.push("timeline");
      if (llmResult.extracted.area || lead.propertyInterest) fieldsAnswered.push("area");
      if (llmResult.extracted.intent && llmResult.extracted.intent !== "unknown") fieldsAnswered.push("intent");
      if (llmResult.extracted.name || lead.name) fieldsAnswered.push("name");
      if (llmResult.extracted.financing) fieldsAnswered.push("financing");
      if (llmResult.extracted.property || llmResult.extracted.property_address) fieldsAnswered.push("property");
      if (llmResult.extracted.motivation) fieldsAnswered.push("motivation");
      if (llmResult.extracted.has_agent) fieldsAnswered.push("has_agent");
      if (llmResult.extracted.price_expectation) fieldsAnswered.push("price_expectation");
      if (llmResult.extracted.listing_timeline) fieldsAnswered.push("listing_timeline");
      currentMeta.fieldsAnswered = [...new Set(fieldsAnswered)];

      if (updateData.status === "qualified" && lead.status !== "qualified") {
        const createdTime = lead.createdAt ? new Date(lead.createdAt).getTime() : Date.now();
        currentMeta.timeToQualificationMinutes = Math.round((Date.now() - createdTime) / 60000);

        if (currentRescueStatus === "rescue_sent" || currentRescueStatus === "reactivated") {
          updateData.rescueOutcome = "qualified";
          updateData.rescueStatus = "reactivated";
          if (!lead.reactivatedAt) {
            updateData.reactivatedAt = new Date();
          }
        }
      }

      if (updateData.status === "dead" || updateData.status === "converted") {
        currentMeta.finalOutcome = updateData.status;
        if (updateData.status === "converted") {
          try {
            const { attributeRescueClosed } = await import("@/lib/rescue/attribution");
            await attributeRescueClosed({ id: lead.id });
          } catch (err) {
            console.warn("[pipeline] rescue closed attribution failed:", err instanceof Error ? err.message : err);
          }
        }
      }

      updateData.metadata = currentMeta;

      if (Object.keys(updateData).length > 0) {
        await updateLead(lead.id, updateData);
      }

      if (!orchestratorTurn.policyBoundary && llmResult.humanReason === "requested_call") {
        const assignedAgent = routingResult?.agentId ?? lead.assignedAgentId ?? null;
        if (isPro) {
          notifyAgentNeedsAction({
            agentId: assignedAgent,
            leadName: lead.name ?? "Unknown",
            leadPhone: payload.From,
            reason: `[CALL REQUESTED] Lead asked to be called`,
            brokeragePhone: payload.To,
            brokerageId: brokerage.id,
            score: score.total,
            leadId: lead.id,
            intent: llmResult.extracted.intent !== "unknown" ? llmResult.extracted.intent : undefined,
            area: llmResult.extracted.area,
            budget: llmResult.extracted.budget,
            timeline: llmResult.extracted.timeline,
          }).catch((e) => console.warn("[pipeline] Call-requested agent notification failed:", e instanceof Error ? e.message : e));
        } else {
          await notifyOwnerNewLeadSummary({
            brokerageId: brokerage.id,
            brokeragePhone: payload.To,
            leadName: lead.name ?? "Unknown",
            leadPhone: payload.From,
            source: "SMS",
            summary: `[CALL REQUESTED] Lead asked to be called. ${llmResult.summary ?? ""}`.trim(),
            leadId: lead.id,
          });
        }
      }

      if (committedFromAcceptedCommitment) {
        // Lead volunteered a time at qualification → run the committed
        // post-commitment flow (agent handoff, calendar hold, accountability).
        // The lead-facing confirmation is llmResult.replyText, sent below.
        runPostQualificationDownstream({
          leadId: lead.id,
          brokerageId: brokerage.id,
          channel: "sms",
          committed: true,
          commitmentDetail: acceptedCommitmentDetail,
          aiSummary: llmResult.summary,
          score,
          downstreamToken: `sms:${payload.MessageSid}:commitment`,
        }).catch(err => console.error("[pipeline] Accepted-commitment downstream failed:", err));
      } else if (llmResult.commitmentOffered && updateData.conversationState === "awaiting_commitment") {
        console.info(`[pipeline] Skipping downstream for lead ${lead.id} — awaiting commitment, no escalation/routing yet`);
      } else if (llmResult.needsHuman) {
        runPostQualificationDownstream({
          leadId: lead.id,
          brokerageId: brokerage.id,
          channel: "sms",
          committed: false,
          escalated: true,
          humanReason: llmResult.humanReason ?? undefined,
          urgency: urgentHandoff,
          aiSummary: `${llmResult.humanReason ?? "Lead needs human help"}. ${llmResult.summary ?? ""}`.trim(),
          score,
          downstreamToken: `sms:${payload.MessageSid}:escalation`,
        }).catch(err => console.error("[pipeline] Escalation downstream failed:", err));
      } else if (updateData.status === "qualified") {
        runPostQualificationDownstream({
          leadId: lead.id,
          brokerageId: brokerage.id,
          channel: "sms",
          committed: false,
          aiSummary: llmResult.summary,
          score,
          downstreamToken: `sms:${payload.MessageSid}:qualification`,
        }).catch(err => console.error("[pipeline] Qualification downstream failed:", err));
      }

      if (!lead.consentedAt && !lead.consentSource) {
        console.warn(`[pipeline] No consent recorded for lead ${lead.id} — flagging for review`);
        await updateLead(lead.id, { needsActionReason: "missing_consent" });
      }

      const hasMsgSid = !!brokerage.twilioMessagingServiceSid || !!process.env.TWILIO_MESSAGING_SERVICE_SID;
      const hasFrom = !!brokerage.twilioFromNumber || !!process.env.TWILIO_FROM_NUMBER;
      if (!hasMsgSid && !hasFrom) {
        console.warn(
          `[pipeline] gate_drop reason=missing_twilio_config brokerageId=${brokerage.id} leadId=${lead.id} leadPhone=${payload.From} toNumber=${payload.To}`,
        );
        await insertMessage({
          leadId: lead.id,
          brokerageId: brokerage.id,
          direction: "outbound",
          body: "Skipped: no Twilio Messaging Service SID or From number is configured for this brokerage. Configure one in Settings to resume outbound replies.",
          fromNumber: payload.To,
          toNumber: payload.From,
          metadata: { type: "system.gate_drop", reason: "missing_twilio_config" },
        });
      } else {
        const gate = await canSendOutbound({
          leadId: lead.id,
          brokerageId: brokerage.id,
          sendingNumber: payload.To ?? null,
        });
        if (!gate.allowed) {
          console.warn(`[pipeline] gate_drop reason=${gate.reason} brokerageId=${brokerage.id} leadId=${lead.id} site=ai_reply`);
          await insertMessage({
            leadId: lead.id,
            brokerageId: brokerage.id,
            direction: "outbound",
            body: llmResult.replyText,
            fromNumber: payload.To,
            toNumber: payload.From,
            metadata: {
              type: "system.gate_drop",
              reason: gate.reason,
              sourceMessageSid: payload.MessageSid,
              orchestratorTraceId: orchestratorTurn.trace.traceId,
              orchestratorAction: orchestratorTurn.action,
              orchestratorState: orchestratorTurn.stateTransition.nextState,
            },
          });
          if (gate.reason === "consent_unknown_no_override" || gate.reason === "consent_opted_out") {
            await updateLead(lead.id, { needsActionReason: "missing_consent" });
          }
        } else {
          // First-message compliance disclosure + firstMessageSentAt bookkeeping
          // are now centralized in the send layer (sendSms/sendSmsWithRetry).
          // We pass the raw reply and log whatever body was actually sent.
          const smsResult = await sendSmsWithRetry({
            to: payload.From,
            body: llmResult.replyText,
            from: payload.To,
            messagingServiceSid: brokerage.twilioMessagingServiceSid,
            brokerageId: brokerage.id,
            leadId: lead.id,
          });

          if (smsResult.status === "sent" && smsResult.sid) {
            await insertMessage({
              leadId: lead.id,
              brokerageId: brokerage.id,
              direction: "outbound",
              body: smsResult.body ?? llmResult.replyText,
              fromNumber: payload.To,
              toNumber: payload.From,
              twilioSid: smsResult.sid,
              isAiGenerated: true,
              deliveryStatus: "sent",
              metadata: {
                sourceMessageSid: payload.MessageSid,
                orchestratorTraceId: orchestratorTurn.trace.traceId,
                orchestratorAction: orchestratorTurn.action,
                orchestratorState: orchestratorTurn.stateTransition.nextState,
              },
            });
            console.info(`[pipeline] AI reply sent to ${payload.From}: "${llmResult.replyText.slice(0, 80)}..."`);
          } else {
            // Send did NOT cleanly succeed. Record the attempt honestly so the
            // timeline shows a failure (not a clean sent message) and the lead
            // can be followed up. queued_retry will still be retried by the queue.
            aiSendOutcome = `send_failed:${smsResult.reason ?? smsResult.status}`;
            console.warn(
              `[pipeline] ${aiSendOutcome} brokerageId=${brokerage.id} leadId=${lead.id} leadPhone=${payload.From} toNumber=${payload.To} status=${smsResult.status}`,
            );
            await insertMessage({
              leadId: lead.id,
              brokerageId: brokerage.id,
              direction: "outbound",
              body: smsResult.body ?? llmResult.replyText,
              fromNumber: payload.To,
              toNumber: payload.From,
              isAiGenerated: true,
              deliveryStatus: smsResult.status === "queued_retry" ? "queued" : "failed",
              deliveryError: smsResult.reason ?? smsResult.status,
              metadata: {
                type: "system.send_attempt_failed",
                reason: smsResult.reason ?? smsResult.status,
                status: smsResult.status,
                sourceMessageSid: payload.MessageSid,
                orchestratorTraceId: orchestratorTurn.trace.traceId,
                orchestratorAction: orchestratorTurn.action,
                orchestratorState: orchestratorTurn.stateTransition.nextState,
              },
            });
          }
        }
      }
    } catch (err) {
      // Zero-miss contract: an AI-reply failure is NOT non-blocking anymore.
      // Rethrow so the durable inbound job records the failure, retries with
      // backoff, and alerts — a swallowed error here is a silently ignored
      // lead. Flag the lead first so the broker sees it even before retry.
      console.error("[pipeline] AI reply failed — recording for retry:", err instanceof Error ? err.message : err);
      await updateLead(lead.id, { needsActionReason: "inbound_processing_failed" }).catch((flagErr) =>
        console.warn("[pipeline] Failed to flag lead after AI-reply failure:", flagErr instanceof Error ? flagErr.message : flagErr),
      );
      throw err;
    }

    await markWebhookProcessed(event.id);

    return {
      success: true,
      leadId: lead.id,
      brokerageId: brokerage.id,
      isNewLead: lead.status === "new",
      routing: routingResult,
      aiReply: aiReplyText,
      sendOutcome: aiSendOutcome,
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    await markWebhookProcessed(event.id, errorMsg);
    throw err;
  }
}

/**
 * processWebformLead — thin adapter kept for backward-compat with the generic
 * webform webhook route.  All business logic now lives in ingestLeadFromImport;
 * this function validates the phone, delegates to the unified ingest layer, and
 * fires the outbound lead.created webhook.
 */
export async function processWebformLead(data: {
  brokerageId: string;
  phone: string;
  name?: string;
  email?: string;
  source?: string;
  sourceDetail?: string;
  propertyInterest?: string;
  budget?: string;
  timeline?: string;
  consentStatus?: string;
  consentSource?: string;
  consentSourceUrl?: string;
  consentTextVersion?: string;
  consentCapturedBy?: string;
  triggerAi?: boolean;
}) {
  const event = await logWebhookEvent({
    source: "webform",
    eventType: "lead.created",
    payload: data as unknown as Record<string, unknown>,
  });

  try {
    const phoneCheck = validatePhoneNumber(data.phone);
    if (!phoneCheck.valid) {
      console.warn(`[pipeline] Invalid phone from webform: ${data.phone} — ${phoneCheck.reason}`);
      await markWebhookProcessed(event.id, `Invalid phone: ${phoneCheck.reason}`);
      return { success: false, error: `Invalid phone number: ${phoneCheck.reason}` };
    }

    // Broker-managed webform/CRM intake: NEVER fabricate consent. A recognized
    // value (including "opted_out") passes through unchanged; anything blank or
    // unrecognized becomes "unknown" — it is NOT silently upgraded to "implied".
    // The compliance gate (canSendOutbound + canAutoContactLead) then decides
    // whether an unknown-consent lead may be auto-contacted.
    const effectiveConsentStatus = sanitizeIncomingConsent(data.consentStatus);
    // AI outreach defaults ON for this path; only an explicit `triggerAi: false`
    // disables it. Downstream compliance gate (canSendOutbound) still applies.
    const shouldTriggerAi = data.triggerAi !== false;

    const result = await ingestLeadFromImport({
      brokerageId: data.brokerageId,
      phone: phoneCheck.normalized,
      name: data.name,
      email: data.email,
      source: data.source ?? "webform",
      sourceDetail: data.sourceDetail,
      area: data.propertyInterest,
      budget: data.budget,
      timeline: data.timeline,
      consentStatus: effectiveConsentStatus,
      consentSource: data.consentSource?.trim() || "webform",
      consentSourceUrl: data.consentSourceUrl?.trim(),
      consentTextVersion: data.consentTextVersion?.trim(),
      consentCapturedBy: data.consentCapturedBy?.trim() || "webform:lead",
      triggerAi: shouldTriggerAi,
    });

    fireWebhook(data.brokerageId, "lead.created", {
      leadId: result.leadId, phone: data.phone, source: data.source ?? "webform",
    }).catch((e) => console.warn("[pipeline] lead.created webhook (webform) failed:", e instanceof Error ? e.message : e));

    await markWebhookProcessed(event.id);

    return { success: true, leadId: result.leadId };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    await markWebhookProcessed(event.id, errorMsg);
    throw err;
  }
}
