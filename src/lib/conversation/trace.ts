import type { ConversationOrchestratorAction } from "@/lib/conversation-orchestrator";
import type { Channel, ConversationEngineOutput } from "@/lib/conversation-engine";
import type { CanonicalLeadFacts } from "@/lib/conversation/lead-facts";
import type { ConversationStateTransition } from "@/lib/conversation/state-machine";
import type { LlmResult } from "@/lib/llm";

export interface ConversationTrace {
  version: "orchestrator.v2";
  traceId: string;
  createdAt: string;
  sourceEventId?: string;
  leadId: string;
  brokerageId?: string;
  channel: Channel;
  action: ConversationOrchestratorAction;
  channelAction: "send_sms" | "speak_voice";
  previousState: ConversationStateTransition["previousState"];
  nextState: ConversationStateTransition["nextState"];
  stateReason: string;
  blockingField: string | null;
  hardGatesPassed: boolean;
  missingFields: string[];
  completedFields: string[];
  nextQuestion: string | null;
  earlyCommitmentBlocked: boolean;
  facts: CanonicalLeadFacts;
  llmFlags: {
    isComplete: boolean;
    needsHuman: boolean;
    commitmentOffered: boolean;
    commitmentDetected: boolean;
    urgencyDetected: boolean;
    humanReason?: string;
  };
  finalReplyPreview: string;
}

function makeTraceId(channel: Channel, sourceEventId?: string): string {
  const source = sourceEventId?.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  if (source) return `${channel}:${source}`;
  return `${channel}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
}

export function buildConversationTrace(args: {
  leadId: string;
  brokerageId?: string;
  channel: Channel;
  action: ConversationOrchestratorAction;
  channelAction: "send_sms" | "speak_voice";
  sourceEventId?: string;
  stateTransition: ConversationStateTransition;
  facts: CanonicalLeadFacts;
  llmResult: LlmResult;
  engineResult: ConversationEngineOutput;
  reply: string;
  nextQuestion: string | null;
  earlyCommitmentBlocked: boolean;
}): ConversationTrace {
  return {
    version: "orchestrator.v2",
    traceId: makeTraceId(args.channel, args.sourceEventId),
    createdAt: new Date().toISOString(),
    sourceEventId: args.sourceEventId,
    leadId: args.leadId,
    brokerageId: args.brokerageId,
    channel: args.channel,
    action: args.action,
    channelAction: args.channelAction,
    previousState: args.stateTransition.previousState,
    nextState: args.stateTransition.nextState,
    stateReason: args.stateTransition.reason,
    blockingField: args.stateTransition.blockingField,
    hardGatesPassed: args.facts.hardGatesPassed,
    missingFields: args.facts.missingFields,
    completedFields: args.facts.completedFields,
    nextQuestion: args.nextQuestion,
    earlyCommitmentBlocked: args.earlyCommitmentBlocked,
    facts: args.facts,
    llmFlags: {
      isComplete: args.engineResult.flags.is_complete,
      needsHuman: args.llmResult.needsHuman,
      commitmentOffered: args.llmResult.commitmentOffered === true,
      commitmentDetected: args.engineResult.flags.commitment_detected,
      urgencyDetected: args.engineResult.flags.urgency_detected,
      humanReason: args.llmResult.humanReason,
    },
    finalReplyPreview: args.reply.slice(0, 240),
  };
}

export function compactConversationTrace(trace: ConversationTrace): Record<string, unknown> {
  return {
    version: trace.version,
    traceId: trace.traceId,
    createdAt: trace.createdAt,
    sourceEventId: trace.sourceEventId,
    channel: trace.channel,
    action: trace.action,
    previousState: trace.previousState,
    nextState: trace.nextState,
    stateReason: trace.stateReason,
    blockingField: trace.blockingField,
    hardGatesPassed: trace.hardGatesPassed,
    missingFields: trace.missingFields,
    completedFields: trace.completedFields,
    earlyCommitmentBlocked: trace.earlyCommitmentBlocked,
    score: trace.facts.score,
    confidence: trace.facts.confidence,
    leadType: trace.facts.leadType,
    finalReplyPreview: trace.finalReplyPreview,
  };
}
