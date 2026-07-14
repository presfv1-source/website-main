import {
  runConversationEngine,
  type Channel,
  type ConversationEngineOutput,
} from "@/lib/conversation-engine";
import type { BrokerageAiConfig, LlmExtracted, LlmResult } from "@/lib/llm";
import { computeNba, type NbaResult } from "@/lib/nba/engine";
import { computeLeadScore, shouldTriggerHumanReview, type ScoreBreakdown } from "@/lib/pipeline/scoring";
import { isUrgentHandoff } from "@/lib/pipeline/decision";
import type { Lead, Message } from "@/lib/types";
import { buildCanonicalLeadFacts, type CanonicalLeadFacts } from "@/lib/conversation/lead-facts";
import { deriveConversationStateTransition, type ConversationStateTransition } from "@/lib/conversation/state-machine";
import { buildConversationTrace, type ConversationTrace } from "@/lib/conversation/trace";
import { extractDeterministicLeadFacts } from "@/lib/conversation/deterministic-facts";
import {
  detectContactPreference,
  evaluateConversationPolicy,
  type ConversationPolicyBoundary,
} from "@/lib/compliance/conversation-policy";

export type ConversationOrchestratorAction =
  | "ask_next_question"
  | "offer_callback_slots"
  | "commit_callback"
  | "handoff_to_human"
  | "policy_boundary"
  | "suppress_ai"
  | "send_sms"
  | "speak_voice";

export interface ConversationOrchestratorInput {
  channel: Channel;
  lead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string };
  messages: Message[];
  brokerageConfig?: BrokerageAiConfig;
  proposedSlots?: string[];
  callDirection?: "inbound" | "outbound";
  sourceEventId?: string;
  handoffThreshold?: number;
  escalationMinutes?: number;
  hasPendingTask?: boolean;
  lastInboundMinutesAgo?: number | null;
  lastAgentActivityMinutesAgo?: number | null;
}

export interface ConversationTurnResult {
  action: ConversationOrchestratorAction;
  channelAction: "send_sms" | "speak_voice";
  reply: string;
  engineResult: ConversationEngineOutput;
  llmResult: LlmResult;
  extracted: LlmExtracted;
  scoreLead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string };
  score: ScoreBreakdown;
  humanReviewCheck: ReturnType<typeof shouldTriggerHumanReview>;
  nbaResult: NbaResult;
  urgentHandoff: boolean;
  hardGatesPassed: boolean;
  facts: CanonicalLeadFacts;
  stateTransition: ConversationStateTransition;
  trace: ConversationTrace;
  missingFields: string[];
  nextQuestion: string | null;
  earlyCommitmentBlocked: boolean;
  metaUpdates: Record<string, unknown>;
  policyBoundary?: ConversationPolicyBoundary | null;
  sourceEventId?: string;
}

const FALLBACK_GATE_QUESTIONS: Record<string, string> = {
  Intent: "Are you looking to buy, sell, or both?",
  Location: "What area or neighborhood are you focused on?",
  "Property address": "What's the address of the property you're thinking of selling?",
  Timeline: "What's your timeline?",
  Budget: "What price range are you working with?",
  Financing: "Have you talked with a lender yet, or would this be cash?",
  Motivation: "What's motivating you to make a move right now?",
  "Price expectation": "What price range are you expecting for the property?",
  "Agent status": "Are you already working with an agent?",
  "Already represented": "Since you're already working with an agent, the best move is to keep that relationship clean.",
};

const CALLBACK_OR_BOOKING_LANGUAGE =
  /\b(callback|call\s+back|quick\s+call|appointment|book|booking|schedule|scheduled|calendar|slot|lock\s+in|set\s+up\s+a\s+call|would\s+.+\s+work|does\s+.+\s+work|what\s+time\s+works)\b/i;

function buildMetaUpdates(extracted: LlmExtracted): Record<string, unknown> {
  const metaUpdates: Record<string, unknown> = {};
  if (extracted.intent && extracted.intent !== "unknown") metaUpdates.intent = extracted.intent;
  if (extracted.financing) metaUpdates.financing = extracted.financing;
  if (extracted.preapproval_amount) metaUpdates.preapproval_amount = extracted.preapproval_amount;
  if (extracted.lender_name) metaUpdates.lender_name = extracted.lender_name;
  if (extracted.has_agent) metaUpdates.has_agent = extracted.has_agent;
  if (extracted.motivation) metaUpdates.motivation = extracted.motivation;
  if (extracted.property_address) metaUpdates.property_address = extracted.property_address;
  if (extracted.price_expectation) metaUpdates.price_expectation = extracted.price_expectation;
  if (extracted.listing_timeline) metaUpdates.listing_timeline = extracted.listing_timeline;
  return metaUpdates;
}

function buildScoreLead(
  lead: ConversationOrchestratorInput["lead"],
  extracted: LlmExtracted,
  metaUpdates: Record<string, unknown>,
): ConversationTurnResult["scoreLead"] {
  const leadMeta = (lead.metadata ?? {}) as Record<string, unknown>;
  return {
    ...lead,
    budget: extracted.budget ?? lead.budget,
    timeline: extracted.timeline ?? lead.timeline,
    area: extracted.area ?? lead.area,
    intent: extracted.intent ?? lead.intent,
    metadata: { ...leadMeta, ...metaUpdates },
    propertyInterest: extracted.property ?? extracted.property_address ?? lead.propertyInterest,
  };
}

function mapEngineToLlmResult(engineResult: ConversationEngineOutput): LlmResult {
  return {
    replyText: engineResult.reply,
    extracted: engineResult.extracted,
    isQualified: engineResult.flags.is_complete,
    needsHuman: engineResult.flags.needs_human,
    humanReason: engineResult.flags.human_reason,
    summary: engineResult.summary,
    commitmentOffered: engineResult.flags.commitment_offered,
  };
}

function getNextQuestion(nbaResult: NbaResult): string | null {
  if (nbaResult.suggestedQuestion) return nbaResult.suggestedQuestion;
  const nextGate = nbaResult.nextPriorityGate ?? nbaResult.missingFields[0] ?? null;
  if (!nextGate) return null;
  return FALLBACK_GATE_QUESTIONS[nextGate] ?? null;
}

function normalizeQuestionForChannel(question: string, channel: Channel): string {
  if (channel === "voice") {
    return question
      .replace(/\s*reply STOP.*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  return question;
}

function shouldBlockEarlyCommitment(llmResult: LlmResult, hardGatesPassed: boolean): boolean {
  if (hardGatesPassed) return false;
  return llmResult.commitmentOffered === true || CALLBACK_OR_BOOKING_LANGUAGE.test(llmResult.replyText);
}

function getConversationAction(args: {
  channel: Channel;
  llmResult: LlmResult;
  score: ScoreBreakdown;
  nbaResult: NbaResult;
  urgentHandoff: boolean;
  humanReviewTriggered: boolean;
  earlyCommitmentBlocked: boolean;
  textOnly: boolean;
  hasPolicyBoundary: boolean;
}): ConversationOrchestratorAction {
  const { channel, llmResult, score, nbaResult, urgentHandoff, humanReviewTriggered, earlyCommitmentBlocked, textOnly, hasPolicyBoundary } = args;

  if (llmResult.extracted.intent === "opt_out") return "suppress_ai";
  if (urgentHandoff) return "handoff_to_human";
  if (hasPolicyBoundary) return "policy_boundary";
  if (humanReviewTriggered) return "handoff_to_human";
  if (earlyCommitmentBlocked) return "ask_next_question";
  if (score.hardGatesPassed && nbaResult.action === "route_now" && textOnly) return "handoff_to_human";
  // A model saying "requested_call" is not proof that a valid future time was
  // parsed or that a task/calendar hold exists. The pipeline's deterministic
  // commitment parser is the only code allowed to move to commit_callback.
  if (score.hardGatesPassed && nbaResult.action === "route_now") return "offer_callback_slots";
  return channel === "voice" ? "speak_voice" : "send_sms";
}

export async function handleConversationTurn(input: ConversationOrchestratorInput): Promise<ConversationTurnResult> {
  const latestInbound = input.messages
    .filter((message) => message.direction === "inbound")
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
  const latestInboundText = latestInbound?.body ?? "";
  const policyBoundary = evaluateConversationPolicy(latestInboundText);

  const engineResult: ConversationEngineOutput = policyBoundary
    ? {
        reply: policyBoundary.reply,
        extracted: policyBoundary.extracted ?? {},
        flags: {
          is_complete: false,
          needs_human: policyBoundary.needsHuman,
          commitment_detected: false,
          commitment_offered: false,
          urgency_detected: false,
          human_reason: policyBoundary.humanReason,
        },
        summary: `Policy boundary: ${policyBoundary.kind}`,
        isQualified: false,
      }
    : await runConversationEngine({
        lead: input.lead,
        messages: input.messages,
        brokerageConfig: input.brokerageConfig,
        channel: input.channel,
        proposedSlots: input.proposedSlots,
        callDirection: input.callDirection,
      });

  // Explicit facts in the lead's own words outrank an omitted or stale model
  // extraction. This keeps the summary, score, UI fields, and next question on
  // one canonical set of facts for long all-in-one replies.
  const deterministicFacts = extractDeterministicLeadFacts(latestInboundText);
  engineResult.extracted = {
    ...engineResult.extracted,
    ...deterministicFacts,
    ...(policyBoundary?.extracted ?? {}),
  };

  const llmResult = mapEngineToLlmResult(engineResult);
  const metaUpdates = buildMetaUpdates(llmResult.extracted);
  Object.assign(metaUpdates, policyBoundary?.metaUpdates ?? {});
  const detectedContactPreference = detectContactPreference(latestInboundText);
  if (detectedContactPreference) metaUpdates.contactPreference = detectedContactPreference;
  const scoreLead = buildScoreLead(input.lead, llmResult.extracted, metaUpdates);
  const score = computeLeadScore(scoreLead);
  const inboundCount = input.messages.filter((m) => m.direction === "inbound").length;
  const lastInboundMinutesAgo =
    input.lastInboundMinutesAgo ??
    (() => {
      const lastInbound = input.messages
        .filter((m) => m.direction === "inbound")
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
      return lastInbound
        ? Math.round((Date.now() - new Date(lastInbound.createdAt).getTime()) / 60000)
        : null;
    })();

  const humanReviewCheck = shouldTriggerHumanReview(scoreLead, score, inboundCount);
  const nbaResult = computeNba({
    lead: {
      ...scoreLead,
      ownershipState: input.lead.ownershipState ?? "ai_owned",
      conversationState: input.lead.conversationState ?? "ai_conversing",
      ownershipChangedAt: input.lead.ownershipChangedAt ?? null,
      consentedAt: (input.lead as { consentedAt?: Date | string | null }).consentedAt ?? null,
      consentStatus: (input.lead as { consentStatus?: string | null }).consentStatus ?? null,
    },
    messageCount: input.messages.length,
    inboundCount,
    lastInboundMinutesAgo,
    lastAgentActivityMinutesAgo: input.lastAgentActivityMinutesAgo ?? null,
    handoffThreshold: input.handoffThreshold,
    escalationMinutes: input.escalationMinutes,
    hasPendingTask: input.hasPendingTask,
  });

  const nextQuestion = getNextQuestion(nbaResult);
  const persistedContactPreference =
    detectedContactPreference ??
    (typeof input.lead.metadata?.contactPreference === "string"
      ? input.lead.metadata.contactPreference
      : null);
  const textOnly = persistedContactPreference === "text_only";

  if (textOnly && score.hardGatesPassed) {
    llmResult.replyText = "Got it, we'll keep this by text. I'll flag this for the team so a person can follow up with you here.";
    llmResult.isQualified = true;
    llmResult.needsHuman = true;
    llmResult.humanReason = "requested_text_follow_up";
    llmResult.commitmentOffered = false;
    engineResult.reply = llmResult.replyText;
    engineResult.isQualified = true;
    engineResult.flags.is_complete = true;
    engineResult.flags.needs_human = true;
    engineResult.flags.human_reason = "requested_text_follow_up";
    engineResult.flags.commitment_detected = false;
    engineResult.flags.commitment_offered = false;
  } else if (
    textOnly &&
    (llmResult.commitmentOffered || CALLBACK_OR_BOOKING_LANGUAGE.test(llmResult.replyText))
  ) {
    llmResult.replyText = nextQuestion
      ? `Got it, we'll keep this by text. ${nextQuestion}`
      : "Got it, we'll keep this by text. What would you like help with?";
    llmResult.needsHuman = false;
    llmResult.humanReason = undefined;
    llmResult.commitmentOffered = false;
    engineResult.reply = llmResult.replyText;
    engineResult.flags.needs_human = false;
    engineResult.flags.human_reason = undefined;
    engineResult.flags.commitment_detected = false;
    engineResult.flags.commitment_offered = false;
  }

  const urgentHandoff =
    policyBoundary?.kind === "stop_questions" ||
    policyBoundary?.kind === "request_human" ||
    llmResult.humanReason === "requested_text_follow_up" ||
    isUrgentHandoff(llmResult, score);
  const earlyCommitmentBlocked = shouldBlockEarlyCommitment(llmResult, score.hardGatesPassed);

  if (!score.hardGatesPassed) {
    llmResult.isQualified = false;
    llmResult.commitmentOffered = false;
    engineResult.isQualified = false;
    engineResult.flags.is_complete = false;
    engineResult.flags.commitment_offered = false;
    engineResult.flags.commitment_detected = false;
  }

  if (earlyCommitmentBlocked && nextQuestion) {
    llmResult.replyText = normalizeQuestionForChannel(nextQuestion, input.channel);
    engineResult.reply = llmResult.replyText;
  }

  const action = getConversationAction({
    channel: input.channel,
    llmResult,
    score,
    nbaResult,
    urgentHandoff,
    humanReviewTriggered: humanReviewCheck.trigger,
    earlyCommitmentBlocked,
    textOnly,
    hasPolicyBoundary: !!policyBoundary,
  });
  const channelAction = input.channel === "voice" ? "speak_voice" : "send_sms";
  const facts = buildCanonicalLeadFacts({
    lead: scoreLead,
    extracted: llmResult.extracted,
    score,
  });
  const stateTransition = deriveConversationStateTransition({
    lead: input.lead,
    facts,
    action,
    intent: llmResult.extracted.intent,
    policyTerminal: policyBoundary?.terminal === true,
  });
  const trace = buildConversationTrace({
    leadId: input.lead.id,
    brokerageId: input.lead.brokerageId,
    channel: input.channel,
    action,
    channelAction,
    sourceEventId: input.sourceEventId,
    stateTransition,
    facts,
    llmResult,
    engineResult,
    reply: llmResult.replyText,
    nextQuestion,
    earlyCommitmentBlocked,
  });

  return {
    action,
    channelAction,
    reply: llmResult.replyText,
    engineResult,
    llmResult,
    extracted: llmResult.extracted,
    scoreLead,
    score,
    humanReviewCheck,
    nbaResult,
    urgentHandoff,
    hardGatesPassed: score.hardGatesPassed,
    facts,
    stateTransition,
    trace,
    missingFields: score.missingFields,
    nextQuestion,
    earlyCommitmentBlocked,
    metaUpdates,
    policyBoundary,
    sourceEventId: input.sourceEventId,
  };
}
