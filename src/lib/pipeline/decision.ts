import type { LlmResult } from "@/lib/llm";
import type { computeLeadScore } from "@/lib/pipeline/scoring";

type ScoreResult = ReturnType<typeof computeLeadScore>;

export function isUrgentHandoff(
  llmResult: Pick<LlmResult, "needsHuman" | "humanReason" | "isQualified">,
  score: Pick<ScoreResult, "hardGatesPassed">
): boolean {
  return (
    llmResult.needsHuman &&
    ((llmResult.isQualified && score.hardGatesPassed) ||
      /complain|upset|legal|refund|cancel|opt.?out/i.test(llmResult.humanReason ?? ""))
  );
}

export interface PipelineDecision {
  qualificationState:
    | "dead"
    | "needs_action"
    | "qualifying_with_pending_question"
    | "human_review"
    | "qualified"
    | "qualifying";
  routeResult:
    | "close_conversation"
    | "hand_off_to_agent"
    | "continue_ai_flag_question"
    | "human_review"
    | "continue_ai";
  pipelineAction: string;
}

export function deriveProductionDecision(
  llmResult: LlmResult,
  score: ScoreResult,
  humanReviewCheck: { trigger: boolean; reason: string | null }
): PipelineDecision {
  const urgent = isUrgentHandoff(llmResult, score);

  if (llmResult.extracted.intent === "declined_interest") {
    return {
      qualificationState: "dead",
      routeResult: "close_conversation",
      pipelineAction: "status → dead, conversationState → dead",
    };
  }

  if (llmResult.needsHuman && urgent) {
    return {
      qualificationState: "needs_action",
      routeResult: "hand_off_to_agent",
      pipelineAction: "status → needs_action, conversationState → handed_off, agent notified",
    };
  }

  if (llmResult.needsHuman && !urgent) {
    return {
      qualificationState: "qualifying_with_pending_question",
      routeResult: "continue_ai_flag_question",
      pipelineAction: `agent_question_pending: "${llmResult.humanReason ?? "Lead question"}". AI continues qualifying.`,
    };
  }

  if (humanReviewCheck.trigger) {
    return {
      qualificationState: "human_review",
      routeResult: "human_review",
      pipelineAction: `human_review: ${humanReviewCheck.reason}`,
    };
  }

  if (score.hardGatesPassed && score.total >= 60) {
    return {
      qualificationState: "qualified",
      routeResult: "hand_off_to_agent",
      pipelineAction: `qualified via scoring: score=${score.total}, confidence=${score.confidence}, all gates passed. Route to agent.`,
    };
  }

  if (llmResult.isQualified && score.hardGatesPassed) {
    return {
      qualificationState: "qualified",
      routeResult: "hand_off_to_agent",
      pipelineAction: `qualified via LLM + gates: score=${score.total}. Route to agent.`,
    };
  }

  return {
    qualificationState: "qualifying",
    routeResult: "continue_ai",
    pipelineAction: "AI continues qualifying conversation",
  };
}
