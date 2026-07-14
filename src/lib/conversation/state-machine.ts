import type { ConversationOrchestratorAction } from "@/lib/conversation-orchestrator";
import type { CanonicalLeadFacts } from "@/lib/conversation/lead-facts";
import type { Lead } from "@/lib/types";

export type ConversationStateV2 =
  | "new"
  | "qualifying.intent"
  | "qualifying.location"
  | "qualifying.timeline"
  | "qualifying.budget"
  | "qualifying.financing"
  | "qualifying.agent_status"
  | "qualifying.seller_address"
  | "qualifying.seller_motivation"
  | "qualifying.price_expectation"
  | "callback.offer"
  | "callback.awaiting_choice"
  | "callback.committed"
  | "handoff.human"
  | "suppressed"
  | "dead";

export interface ConversationStateTransition {
  previousState: ConversationStateV2;
  nextState: ConversationStateV2;
  reason: string;
  blockingField: string | null;
}

const MISSING_FIELD_TO_STATE: Record<string, ConversationStateV2> = {
  Intent: "qualifying.intent",
  Location: "qualifying.location",
  "Property address": "qualifying.seller_address",
  Timeline: "qualifying.timeline",
  Budget: "qualifying.budget",
  Financing: "qualifying.financing",
  "Agent status": "qualifying.agent_status",
  "Already represented": "qualifying.agent_status",
  Motivation: "qualifying.seller_motivation",
  "Price expectation": "qualifying.price_expectation",
};

const V2_STATES = new Set<ConversationStateV2>([
  "new",
  "qualifying.intent",
  "qualifying.location",
  "qualifying.timeline",
  "qualifying.budget",
  "qualifying.financing",
  "qualifying.agent_status",
  "qualifying.seller_address",
  "qualifying.seller_motivation",
  "qualifying.price_expectation",
  "callback.offer",
  "callback.awaiting_choice",
  "callback.committed",
  "handoff.human",
  "suppressed",
  "dead",
]);

function normalizeLegacyState(state?: string | null): ConversationStateV2 {
  if (state && V2_STATES.has(state as ConversationStateV2)) {
    return state as ConversationStateV2;
  }
  switch (state) {
    case "awaiting_commitment":
      return "callback.awaiting_choice";
    case "committed":
      return "callback.committed";
    case "handed_off":
    case "needs_action":
    case "human_owned":
      return "handoff.human";
    case "dead":
    case "do_not_contact":
      return "dead";
    case "qualified":
      return "callback.offer";
    case "new":
      return "new";
    default:
      return "new";
  }
}

function stateForMissingField(field: string | null | undefined): ConversationStateV2 {
  if (!field) return "qualifying.intent";
  return MISSING_FIELD_TO_STATE[field] ?? "qualifying.intent";
}

function firstMissingField(facts: CanonicalLeadFacts): string | null {
  return facts.missingFields[0] ?? null;
}

export function deriveConversationStateTransition(args: {
  lead: Lead & { metadata?: Record<string, unknown> };
  facts: CanonicalLeadFacts;
  action: ConversationOrchestratorAction;
  intent?: string | null;
  policyTerminal?: boolean;
}): ConversationStateTransition {
  const { lead, facts, action, intent, policyTerminal = false } = args;
  const previousState = normalizeLegacyState(
    typeof lead.metadata?.orchestratorState === "string"
      ? String(lead.metadata.orchestratorState)
      : lead.conversationState,
  );
  const blockingField = firstMissingField(facts);

  if (intent === "opt_out" || action === "suppress_ai") {
    return {
      previousState,
      nextState: "suppressed",
      reason: "Lead opted out or outbound AI is suppressed",
      blockingField: null,
    };
  }

  if (intent === "declined_interest") {
    return {
      previousState,
      nextState: "dead",
      reason: "Lead explicitly declined interest",
      blockingField: null,
    };
  }

  if (action === "handoff_to_human") {
    return {
      previousState,
      nextState: "handoff.human",
      reason: "Orchestrator requires human handoff",
      blockingField,
    };
  }

  if (action === "policy_boundary") {
    if (policyTerminal) {
      return {
        previousState,
        nextState: "dead",
        reason: "Conversation closed by a terminal policy boundary",
        blockingField: null,
      };
    }
    return {
      previousState,
      nextState: facts.hardGatesPassed ? previousState : stateForMissingField(blockingField),
      reason: "Conversation policy boundary applied; no qualification or commitment transition",
      blockingField,
    };
  }

  if (action === "commit_callback") {
    return {
      previousState,
      nextState: "callback.committed",
      reason: "All hard gates passed and lead committed to a callback",
      blockingField: null,
    };
  }

  if (action === "offer_callback_slots") {
    return {
      previousState,
      nextState: "callback.offer",
      reason: "All hard gates passed; callback offer is eligible",
      blockingField: null,
    };
  }

  if (!facts.hardGatesPassed) {
    return {
      previousState,
      nextState: stateForMissingField(blockingField),
      reason: blockingField
        ? `Missing required field: ${blockingField}`
        : "Missing required qualification data",
      blockingField,
    };
  }

  return {
    previousState,
    nextState: facts.hardGatesPassed ? "callback.offer" : "qualifying.intent",
    reason: facts.hardGatesPassed
      ? "All hard gates passed"
      : "Continue qualification",
    blockingField,
  };
}
