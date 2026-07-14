import type { WebSocket } from "ws";
import type { IncomingMessage } from "http";
import { timingSafeEqual } from "crypto";
import { handleConversationTurn } from "@/lib/conversation-orchestrator";
import {
  getLeadById,
  updateLead,
  insertMessage,
  insertLeadWithShortId,
  getAgentsForBrokerage,
  matchPlaybookForLead,
  getPlaybookById,
  createOwnershipAuditEntry,
} from "@/lib/db/queries";
import { db } from "@/lib/db";
import { brokerages, leads as leadsTable } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { runPostQualificationDownstream } from "@/lib/pipeline/downstream";
import type { Lead, Message } from "@/lib/types";
import type { BrokerageAiConfig, PlaybookOverrides } from "@/lib/llm";
import type { VoiceProviderName } from "@/lib/voice/provider";
import { compactConversationTrace } from "@/lib/conversation/trace";

const RETELL_VOICE_PROVIDER: VoiceProviderName = "retell";

export interface RetellTranscriptTurn {
  role: "agent" | "user";
  content: string;
}

interface RetellCallDetails {
  call_id: string;
  metadata?: Record<string, unknown>;
  from_number?: string;
  to_number?: string;
}

interface RetellRequest {
  interaction_type:
    | "call_details"
    | "response_required"
    | "reminder_required"
    | "ping_pong"
    | "update_only"
    | "agent_interrupt"; // user started speaking — generate a quick response
  response_id?: number;
  call?: RetellCallDetails;
  transcript?: RetellTranscriptTurn[];
}

interface RetellResponse {
  response_type: "response" | "agent_interrupt" | "ping_pong";
  response_id?: number;
  content?: string;
  content_complete?: boolean;
  end_call?: boolean;
}

export interface CallState {
  callId: string;
  leadId: string;
  brokerageId: string;
  fromNumber: string;
  toNumber: string;
  processedTurns: number;
  qualificationComplete: boolean;
  committedAt?: string;
  routedAgentId: string | null;
  /** "inbound" = caller dialed us; "outbound" = we dialed the lead. Drives the greeting. */
  callDirection: "inbound" | "outbound";
}

// Per-process registry of live calls. Mirrors how we track per-message
// ownership in the SMS pipeline (ai_owned / human_owned / committed).
const activeCallStates = new Map<string, CallState>();

/**
 * Sentence-chunk a finished AI reply and stream it back to Retell as
 * multiple `response` events. Retell starts TTS on the first chunk, so
 * splitting on sentence boundaries cuts perceived latency by 30–60%
 * versus sending the whole reply as one packet.
 *
 * Why not true LLM token streaming? Our LLM call returns a structured
 * envelope (reply + extracted facts + flags). We need the full envelope
 * before we can act on commitment/handoff transitions, so we stream the
 * already-finished reply text in fast sentence-sized pieces.
 */
function streamReplyToRetell(
  ws: WebSocket,
  responseId: number,
  reply: string,
  endCall: boolean,
): void {
  const chunks = splitIntoSpeechChunks(reply);
  if (chunks.length === 0) {
    ws.send(JSON.stringify({
      response_type: "response",
      response_id: responseId,
      content: "",
      content_complete: true,
      end_call: endCall,
    } satisfies RetellResponse));
    return;
  }

  for (let i = 0; i < chunks.length; i++) {
    const isLast = i === chunks.length - 1;
    ws.send(JSON.stringify({
      response_type: "response",
      response_id: responseId,
      content: chunks[i],
      content_complete: isLast,
      end_call: isLast ? endCall : false,
    } satisfies RetellResponse));
  }
}

/**
 * Split a reply into TTS-friendly chunks: prefer sentence boundaries,
 * fall back to ~120-char windows for very long sentences. Preserves the
 * trailing space so chunks concatenate cleanly on Retell's side.
 */
function splitIntoSpeechChunks(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const sentences = trimmed.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) ?? [trimmed];
  const out: string[] = [];
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    if (piece.length <= 200) {
      out.push(piece + " ");
    } else {
      // Break very long pieces on commas / clause boundaries.
      const sub = piece.match(/[^,;:]+[,;:]?\s*/g) ?? [piece];
      for (const p of sub) {
        const t = p.trim();
        if (t) out.push(t + " ");
      }
    }
  }
  return out;
}

function verifyRetellConnection(req: IncomingMessage): boolean {
  const apiKey = process.env.RETELL_API_KEY ?? "";
  if (!apiKey) return false;

  const authHeader = req.headers["authorization"] ?? req.headers["x-retell-signature"] ?? "";
  const token = typeof authHeader === "string" ? authHeader.replace(/^Bearer\s+/i, "").trim() : "";
  if (!token) {
    console.warn("[retell-llm-ws] No auth token provided in connection request");
    return false;
  }

  try {
    const expected = Buffer.from(apiKey);
    const provided = Buffer.from(token);
    if (expected.length !== provided.length) return false;
    return timingSafeEqual(expected, provided);
  } catch {
    return false;
  }
}

export async function handleRetellConnection(ws: WebSocket, req: IncomingMessage): Promise<void> {
  if (!verifyRetellConnection(req)) {
    console.warn("[retell-llm-ws] Rejected unauthenticated connection from", req.socket.remoteAddress);
    ws.close(1008, "Unauthorized");
    return;
  }

  // The Retell URL is /llm-websocket/{call_id}. server.ts stashes the
  // parsed call_id on the request so we know it from the moment the
  // socket opens, before the first call_details event arrives.
  const urlCallId =
    (req as IncomingMessage & { _retellCallId?: string })._retellCallId ?? null;

  let callState: CallState | null = null;

  ws.on("message", async (data: Buffer) => {
    try {
      const msg = JSON.parse(data.toString()) as RetellRequest;

      if (msg.interaction_type === "ping_pong") {
        ws.send(JSON.stringify({ response_type: "ping_pong" } as RetellResponse));
        return;
      }

      if (msg.interaction_type === "call_details" && msg.call) {
        // Prefer the call_id from the URL path (Retell convention) and
        // fall back to the one in the call_details payload.
        if (urlCallId && !msg.call.call_id) msg.call.call_id = urlCallId;
        callState = await initCallState(msg.call);
        if (!callState) {
          ws.send(JSON.stringify({
            response_type: "response",
            response_id: 0,
            content: "Thanks for calling. Let me connect you with our team.",
            content_complete: true,
            end_call: false,
          } as RetellResponse));
          return;
        }
        activeCallStates.set(callState.callId, callState);

        const greeting = await generateFirstGreeting(callState);
        streamReplyToRetell(ws, 0, greeting, false);
        return;
      }

      // response_required: user finished speaking, generate the next reply.
      // agent_interrupt: user started speaking over the AI — generate a
      // short response so the AI yields gracefully. Both flow through the
      // same intelligence path; the only difference is we keep the reply
      // brief on interruptions.
      if (
        (msg.interaction_type === "response_required" ||
          msg.interaction_type === "agent_interrupt") &&
        msg.transcript
      ) {
        if (!callState && msg.call) {
          if (urlCallId && !msg.call.call_id) msg.call.call_id = urlCallId;
          callState = await initCallState(msg.call);
          if (callState) activeCallStates.set(callState.callId, callState);
        }

        if (!callState) {
          streamReplyToRetell(
            ws,
            msg.response_id ?? 0,
            "Thanks for calling. Someone from our team will follow up with you shortly.",
            false,
          );
          return;
        }

        const result = await processVoiceTurn(callState, msg.transcript, msg.response_id ?? 0);
        // Stream the reply text in sentence-sized chunks for low TTS latency.
        streamReplyToRetell(ws, msg.response_id ?? 0, result.content ?? "", result.end_call ?? false);

        if (result.end_call) {
          activeCallStates.delete(callState.callId);
        }
        return;
      }

      if (msg.interaction_type === "reminder_required") {
        streamReplyToRetell(
          ws,
          msg.response_id ?? 0,
          "Just checking in — are you still there?",
          false,
        );
        return;
      }

      // update_only: Retell pushes transcript updates that don't require
      // a reply (e.g. interim STT). Acknowledge silently.
      if (msg.interaction_type === "update_only") {
        return;
      }
    } catch (err) {
      console.error("[retell-llm-ws] Error processing message:", err);
      try {
        ws.send(JSON.stringify({
          response_type: "response",
          response_id: 0,
          content: "I'm sorry, I didn't catch that. Could you repeat?",
          content_complete: true,
          end_call: false,
        } as RetellResponse));
      } catch { }
    }
  });

  ws.on("close", () => {
    if (callState) {
      activeCallStates.delete(callState.callId);
      console.log(`[retell-llm-ws] Call ${callState.callId} ended, lead ${callState.leadId}`);
    }
  });

  ws.on("error", (err) => {
    console.error("[retell-llm-ws] WebSocket error:", err);
  });
}

async function initCallState(callDetails: RetellCallDetails): Promise<CallState | null> {
  const metadata = callDetails.metadata ?? {};
  let leadId = metadata.leadId as string | undefined;
  let brokerageId = metadata.brokerageId as string | undefined;
  const fromNumber = callDetails.from_number ?? "";
  const toNumber = callDetails.to_number ?? "";
  // Both inbound and outbound arrive here with leadId/brokerageId in metadata,
  // so presence of IDs can't tell them apart — the explicit `direction` tag
  // (set by the inbound voice webhook / placeOutboundVoiceCall) is the source
  // of truth. Default to "inbound" (the safer greeting for an unknown call).
  const callDirection: "inbound" | "outbound" =
    metadata.direction === "outbound" ? "outbound" : "inbound";

  // Outbound path: metadata carries the IDs (set by placeOutboundVoiceCall).
  // Inbound path: no metadata — resolve brokerage by the dialed number
  // (to_number == brokerages.twilioFromNumber) and lead by caller (from_number).
  if (!leadId || !brokerageId) {
    if (!toNumber) {
      console.warn("[retell-llm-ws] Inbound call missing to_number; cannot resolve brokerage");
      return null;
    }
    const [brokerageByNumber] = await db
      .select()
      .from(brokerages)
      .where(eq(brokerages.twilioFromNumber, toNumber))
      .limit(1);
    if (!brokerageByNumber) {
      console.warn(`[retell-llm-ws] No brokerage owns inbound number ${toNumber}`);
      return null;
    }
    brokerageId = brokerageByNumber.id;

    if (fromNumber) {
      const [existingLead] = await db
        .select()
        .from(leadsTable)
        .where(and(eq(leadsTable.brokerageId, brokerageId), eq(leadsTable.phone, fromNumber)))
        .limit(1);
      if (existingLead) {
        leadId = existingLead.id;
      } else {
        const created = await insertLeadWithShortId({
          brokerageId,
          phone: fromNumber,
          source: "inbound_call",
          status: "new",
        });
        leadId = created?.id;
        console.log(`[retell-llm-ws] Created lead ${leadId} for inbound caller ${fromNumber}`);
      }
    }

    if (!leadId) {
      console.warn("[retell-llm-ws] Could not resolve or create lead for inbound call");
      return null;
    }
  }

  const lead = await getLeadById(leadId).catch(() => null);
  if (!lead) {
    console.warn(`[retell-llm-ws] Lead ${leadId} not found`);
    return null;
  }

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
  if (!brokerage) {
    console.warn(`[retell-llm-ws] Brokerage ${brokerageId} not found`);
    return null;
  }

  return {
    callId: callDetails.call_id,
    leadId,
    brokerageId,
    fromNumber,
    toNumber,
    processedTurns: 0,
    qualificationComplete: false,
    routedAgentId: null,
    callDirection,
  };
}

type BrokerageRow = typeof brokerages.$inferSelect;

async function buildVoiceBrokerageConfig(
  brokerage: BrokerageRow,
  brokerageId: string,
  leadSource?: string | null,
  leadIntent?: string | null,
  leadPlaybookId?: string | null
): Promise<BrokerageAiConfig> {
  const agents = await getAgentsForBrokerage(brokerageId);
  const activeAgentNames = agents
    .filter(a => a.isActive && a.role !== "owner" && a.name)
    .map(a => a.name!.split(" ")[0]);

  let playbookOverrides: PlaybookOverrides | null = null;
  try {
    let matchedPlaybook: Awaited<ReturnType<typeof matchPlaybookForLead>> = null;
    if (leadPlaybookId) {
      matchedPlaybook = await getPlaybookById(leadPlaybookId);
    }
    if (!matchedPlaybook) {
      matchedPlaybook = await matchPlaybookForLead(brokerageId, leadSource ?? undefined, leadIntent ?? undefined);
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
  } catch { }

  return {
    name: brokerage.name,
    aiProvider: brokerage.aiProvider ?? undefined,
    aiModel: brokerage.aiModel ?? undefined,
    aiSystemPrompt: brokerage.aiSystemPrompt ?? undefined,
    qualificationPrompt: brokerage.qualificationPrompt ?? undefined,
    market: brokerage.marketArea ?? undefined,
    cta: brokerage.cta ?? undefined,
    businessHours: brokerage.businessHours ?? undefined,
    specialties: brokerage.specialties ?? undefined,
    timezone: brokerage.timezone ?? "America/New_York",
    agentNames: activeAgentNames,
    conversationStyle: brokerage.conversationStyle ?? "conversational",
    playbook: playbookOverrides,
  };
}

async function generateFirstGreeting(state: CallState): Promise<string> {
  const lead = await getLeadById(state.leadId);
  if (!lead) {
    return "Thanks for calling. Someone from our team will follow up with you shortly.";
  }

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, state.brokerageId)).limit(1);
  if (!brokerage) {
    return "Thanks for calling. Let me connect you with our team.";
  }

  const leadMeta = (lead.metadata ?? {}) as Record<string, unknown>;
  const typedLead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string } = {
    id: lead.id,
    brokerageId: state.brokerageId,
    name: lead.name ?? "Unknown",
    phone: lead.phone,
    email: lead.email ?? "",
    status: lead.status as Lead["status"],
    source: lead.source ?? "voice",
    intent: typeof leadMeta.intent === "string" ? leadMeta.intent : undefined,
    area: lead.propertyInterest ?? undefined,
    budget: lead.budget ?? undefined,
    timeline: lead.timeline ?? undefined,
    metadata: leadMeta,
    propertyInterest: lead.propertyInterest ?? undefined,
  };

  const brokerageConfig = await buildVoiceBrokerageConfig(
    brokerage,
    state.brokerageId,
    lead.source,
    typeof leadMeta.intent === "string" ? leadMeta.intent : null
  );

  const turn = await handleConversationTurn({
    lead: typedLead,
    messages: [{
      id: "voice-init",
      leadId: lead.id,
      direction: "inbound",
      body: "hello",
      createdAt: new Date().toISOString(),
    }],
    brokerageConfig,
    channel: "voice",
    callDirection: state.callDirection,
    sourceEventId: state.callId,
  });

  return turn.reply;
}

export async function processVoiceTurn(
  state: CallState,
  transcript: RetellTranscriptTurn[],
  responseId: number
): Promise<RetellResponse> {
  const lead = await getLeadById(state.leadId);
  if (!lead) {
    return {
      response_type: "response",
      response_id: responseId,
      content: "I'm sorry, I couldn't locate your information. Let me have someone from the team follow up with you.",
      content_complete: true,
      end_call: true,
    };
  }

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, state.brokerageId)).limit(1);
  if (!brokerage) {
    return {
      response_type: "response",
      response_id: responseId,
      content: "Thanks for calling. Someone will follow up with you shortly.",
      content_complete: true,
      end_call: true,
    };
  }

  const messages: Message[] = transcript.map((turn, i) => ({
    id: `voice-turn-${i}`,
    leadId: state.leadId,
    direction: turn.role === "user" ? "inbound" : "outbound",
    body: turn.content,
    createdAt: new Date(Date.now() - (transcript.length - i) * 1000).toISOString(),
  }));

  const lastUserTurn = [...transcript].reverse().find(t => t.role === "user");
  if (!lastUserTurn) {
    return {
      response_type: "response",
      response_id: responseId,
      content: "I'm here. What can I help you with?",
      content_complete: true,
      end_call: false,
    };
  }

  await insertMessage({
    leadId: state.leadId,
    brokerageId: state.brokerageId,
    direction: "inbound",
    body: lastUserTurn.content,
    fromNumber: state.fromNumber,
    toNumber: state.toNumber,
    isAiGenerated: false,
    metadata: { type: "voice_turn", callId: state.callId, turnIndex: state.processedTurns },
  });

  const leadMeta = (lead.metadata ?? {}) as Record<string, unknown>;
  const typedLead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string } = {
    id: lead.id,
    brokerageId: state.brokerageId,
    name: lead.name ?? "Unknown",
    phone: lead.phone,
    email: lead.email ?? "",
    status: lead.status as Lead["status"],
    source: lead.source ?? "voice",
    intent: typeof leadMeta.intent === "string" ? leadMeta.intent : undefined,
    area: lead.propertyInterest ?? undefined,
    budget: lead.budget ?? undefined,
    timeline: lead.timeline ?? undefined,
    metadata: leadMeta,
    propertyInterest: lead.propertyInterest ?? undefined,
  };

  const brokerageConfig = await buildVoiceBrokerageConfig(
    brokerage,
    state.brokerageId,
    lead.source,
    typeof leadMeta.intent === "string" ? leadMeta.intent : null,
    lead.playbookId
  );

  const orchestratorTurn = await handleConversationTurn({
    lead: typedLead,
    messages,
    brokerageConfig,
    channel: "voice",
    callDirection: state.callDirection,
    sourceEventId: state.callId,
    handoffThreshold: brokerageConfig.playbook?.handoffThreshold ?? 60,
    escalationMinutes: brokerage.escalationMinutes ?? 30,
    lastAgentActivityMinutesAgo: null,
  });
  const result = orchestratorTurn.engineResult;

  await insertMessage({
    leadId: state.leadId,
    brokerageId: state.brokerageId,
    direction: "outbound",
    body: orchestratorTurn.reply,
    fromNumber: state.toNumber,
    toNumber: state.fromNumber,
    isAiGenerated: true,
    metadata: {
      type: "voice_ai_reply",
      callId: state.callId,
      turnIndex: state.processedTurns,
      orchestratorTraceId: orchestratorTurn.trace.traceId,
      orchestratorAction: orchestratorTurn.action,
      orchestratorState: orchestratorTurn.stateTransition.nextState,
    },
  });

  state.processedTurns++;

  const metaUpdates: Record<string, unknown> = { ...orchestratorTurn.metaUpdates };
  metaUpdates.voiceSource = "retell_custom_llm";
  metaUpdates.voiceProvider = RETELL_VOICE_PROVIDER;
  metaUpdates.orchestratorState = orchestratorTurn.stateTransition.nextState;
  metaUpdates.lastOrchestratorTrace = compactConversationTrace(orchestratorTurn.trace);

  const mergedMeta = { ...leadMeta, ...metaUpdates };

  const updateData: Parameters<typeof updateLead>[1] = {
    metadata: mergedMeta,
  };
  if (result.summary) updateData.aiSummary = result.summary;
  if (result.extracted.budget) updateData.budget = result.extracted.budget;
  if (result.extracted.timeline) updateData.timeline = result.extracted.timeline;
  if (result.extracted.area) updateData.propertyInterest = result.extracted.area;
  if (result.extracted.property) updateData.propertyInterest = result.extracted.property;
  if (result.extracted.name && result.extracted.name !== typedLead.name) {
    updateData.name = result.extracted.name;
    console.info(`[voice] AI captured lead name leadId=${typedLead.id} name="${result.extracted.name}" prev="${typedLead.name ?? ""}"`);
  }

  const score = orchestratorTurn.score;
  updateData.aiScore = score.total;
  updateData.aiConfidence = score.confidence;

  let endCall = false;

  const isCommitted = orchestratorTurn.action === "commit_callback" && !state.committedAt;
  const isHandoff = orchestratorTurn.action === "handoff_to_human" && !isCommitted && !state.qualificationComplete;
  const isQualified = orchestratorTurn.hardGatesPassed && !isHandoff && !state.qualificationComplete;

  if (isCommitted) {
    state.committedAt = new Date().toISOString();
    state.qualificationComplete = true;

    // Task #94: run the LLM's "human_reason" through the structured parser so
    // the rest of the pipeline can stay honest about callback_window vs
    // confirmed_consult. Until we can verify against the agent's calendar
    // here, every Retell-driven commit defaults to callback_window language.
    const rawDetail = result.flags.human_reason ?? "Commitment on call";
    const { parseSchedulingIntent } = await import("@/lib/commitment/scheduling-parser");
    const tz = (lead as { timezone?: string | null }).timezone ?? "America/New_York";
    const parsedIntent = parseSchedulingIntent(rawDetail, { tz });

    // Task #94: contradiction → never auto-commit. Park the lead for human
    // review, suppress the rest of the commitment flow, and end the call.
    if (parsedIntent.kind === "contradiction") {
      Object.assign(mergedMeta, {
        commitmentLanguage: "human_review",
        commitmentDetail: rawDetail,
        commitmentVerified: false,
      });
      await updateLead(state.leadId, {
        metadata: mergedMeta,
        conversationState: "human_review",
        conversationStateReason: `voice_ai: contradiction (${parsedIntent.reason})`.slice(0, 250),
      });
      try {
        const { recordLeadEvent } = await import("@/lib/events/lead-events");
        await recordLeadEvent({
          leadId: state.leadId,
          brokerageId: state.brokerageId,
          type: "human_review.required",
          actor: "ai",
          metadata: { reason: `voice_contradiction:${parsedIntent.reason}`, raw: rawDetail.slice(0, 240) },
        });
      } catch (err) {
        console.warn("[retell-llm-ws] recordLeadEvent failed:", err);
      }
      console.log(`[retell-llm-ws] Lead ${state.leadId} parked in human_review (voice contradiction), no downstream automation`);
      return {
        response_type: "response",
        response_id: responseId,
        content: "Thanks — let me have a teammate text you to lock in a time. Talk soon!",
        content_complete: true,
        end_call: true,
      };
    }

    const slotIso =
      parsedIntent.kind === "specific"
        ? parsedIntent.at
        : parsedIntent.kind === "third_party"
          ? parsedIntent.at
          : undefined;
    const commitmentDetail = slotIso
      ? `callback_window: ${rawDetail}`
      : rawDetail;

    Object.assign(mergedMeta, {
      commitmentDetail,
      commitmentLanguage: "callback_window",
      commitmentSlotIso: slotIso ?? null,
      commitmentVerified: false,
      committedAt: state.committedAt,
    });
    updateData.metadata = mergedMeta;
    updateData.status = "committed";
    updateData.conversationState = "committed";
    updateData.conversationStateReason = `voice_ai: committed — ${commitmentDetail}`.slice(0, 250);
    updateData.ownershipState = "human_owned";
    updateData.ownershipChangedAt = new Date();
    updateData.appointmentBookedAt = new Date();

    await updateLead(state.leadId, updateData);
    await createOwnershipAuditEntry({
      leadId: state.leadId,
      changedBy: null,
      changedByName: "Voice AI System",
      fromState: lead.ownershipState ?? "ai_owned",
      toState: "human_owned",
      notes: commitmentDetail,
    });

    runPostQualificationDownstream({
      leadId: state.leadId,
      brokerageId: state.brokerageId,
      channel: "voice",
      committed: true,
      commitmentDetail,
      aiSummary: result.summary,
      score,
      downstreamToken: `retell:${state.callId}:downstream`,
    }).catch(err =>
      console.error("[retell-llm-ws] Downstream commitment flow failed:", err)
    );

    import("@/lib/notifications/appointment-booked").then(({ notifyAppointmentBooked }) =>
      notifyAppointmentBooked({ leadId: state.leadId, commitmentDetail })
    ).catch(err =>
      console.error("[retell-llm-ws] notifyAppointmentBooked failed:", err)
    );

    state.routedAgentId = null;

    endCall = false;
  } else if (isQualified) {
    state.qualificationComplete = true;
    updateData.status = "qualified";
    updateData.conversationState = "qualified";
    updateData.conversationStateReason = "voice_ai: qualification complete";

    await updateLead(state.leadId, updateData);

    runPostQualificationDownstream({
      leadId: state.leadId,
      brokerageId: state.brokerageId,
      channel: "voice",
      committed: false,
      aiSummary: result.summary,
      score,
      downstreamToken: `retell:${state.callId}:downstream`,
    }).catch(err =>
      console.error("[retell-llm-ws] Downstream voice qualification failed:", err)
    );
  } else if (isHandoff) {
    const humanReason = result.flags.human_reason ?? "escalated";
    updateData.status = "needs_action";
    updateData.conversationState = "handed_off";
    updateData.conversationStateReason = `voice_ai: ${humanReason}`;
    updateData.ownershipState = "human_owned";
    updateData.ownershipChangedAt = new Date();
    updateData.aiSummary = `[VOICE NEEDS AGENT] ${humanReason}. ${result.summary}`;

    await updateLead(state.leadId, updateData);
    await createOwnershipAuditEntry({
      leadId: state.leadId,
      changedBy: null,
      changedByName: "Voice AI System",
      fromState: lead.ownershipState ?? "ai_owned",
      toState: "human_owned",
      notes: humanReason,
    });

    runPostQualificationDownstream({
      leadId: state.leadId,
      brokerageId: state.brokerageId,
      channel: "voice",
      committed: false,
      escalated: true,
      humanReason,
      urgency: result.flags.urgency_detected,
      aiSummary: `${humanReason}. ${result.summary}`,
      score,
      downstreamToken: `retell:${state.callId}:escalation`,
    }).catch(err =>
      console.error("[retell-llm-ws] Escalation downstream failed:", err)
    );

    endCall = true;
  } else {
    if (Object.keys(updateData).length > 0) {
      await updateLead(state.leadId, updateData);
    }
  }

  return {
    response_type: "response",
    response_id: responseId,
    content: orchestratorTurn.reply,
    content_complete: true,
    end_call: endCall,
  };
}
