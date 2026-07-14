import type { ConversationTurnResult } from "@/lib/conversation-orchestrator";
import type { ConversationStateV2 } from "@/lib/conversation/state-machine";

export interface ConversationReplayExpectation {
  action?: ConversationTurnResult["action"];
  state?: ConversationStateV2;
  hardGatesPassed?: boolean;
  missingFieldsInclude?: string[];
  missingFieldsExclude?: string[];
  replyMustMatch?: RegExp;
  replyMustNotMatch?: RegExp;
  earlyCommitmentBlocked?: boolean;
}

export interface ConversationReplayCase {
  id: string;
  name: string;
  expectation: ConversationReplayExpectation;
}

export function evaluateConversationReplayResult(
  replayCase: ConversationReplayCase,
  result: ConversationTurnResult,
): string[] {
  const failures: string[] = [];
  const { expectation } = replayCase;

  if (expectation.action && result.action !== expectation.action) {
    failures.push(`expected action ${expectation.action}, got ${result.action}`);
  }

  if (expectation.state && result.stateTransition.nextState !== expectation.state) {
    failures.push(`expected state ${expectation.state}, got ${result.stateTransition.nextState}`);
  }

  if (
    typeof expectation.hardGatesPassed === "boolean" &&
    result.hardGatesPassed !== expectation.hardGatesPassed
  ) {
    failures.push(`expected hardGatesPassed ${expectation.hardGatesPassed}, got ${result.hardGatesPassed}`);
  }

  for (const field of expectation.missingFieldsInclude ?? []) {
    if (!result.missingFields.includes(field)) {
      failures.push(`expected missing field ${field}`);
    }
  }

  for (const field of expectation.missingFieldsExclude ?? []) {
    if (result.missingFields.includes(field)) {
      failures.push(`did not expect missing field ${field}`);
    }
  }

  if (expectation.replyMustMatch && !expectation.replyMustMatch.test(result.reply)) {
    failures.push(`expected reply to match ${expectation.replyMustMatch}`);
  }

  if (expectation.replyMustNotMatch && expectation.replyMustNotMatch.test(result.reply)) {
    failures.push(`expected reply not to match ${expectation.replyMustNotMatch}`);
  }

  if (
    typeof expectation.earlyCommitmentBlocked === "boolean" &&
    result.earlyCommitmentBlocked !== expectation.earlyCommitmentBlocked
  ) {
    failures.push(
      `expected earlyCommitmentBlocked ${expectation.earlyCommitmentBlocked}, got ${result.earlyCommitmentBlocked}`,
    );
  }

  return failures.map((failure) => `${replayCase.id}: ${failure}`);
}
