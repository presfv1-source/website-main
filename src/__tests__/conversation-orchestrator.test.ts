import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationEngineOutput } from "@/lib/conversation-engine";
import type { Lead, Message } from "@/lib/types";

const mockRunConversationEngine = vi.fn();

vi.mock("@/lib/conversation-engine", () => ({
  runConversationEngine: (...args: unknown[]) => mockRunConversationEngine(...args),
}));

import { handleConversationTurn } from "@/lib/conversation-orchestrator";

const baseLead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string } = {
  id: "lead-1",
  name: "Test Lead",
  phone: "+15125559999",
  email: "",
  status: "new",
  source: "sms",
  ownershipState: "ai_owned",
  conversationState: "ai_conversing",
  metadata: {},
};

const baseMessages: Message[] = [
  {
    id: "msg-1",
    leadId: "lead-1",
    direction: "inbound",
    body: "I want to buy in Austin",
    createdAt: new Date().toISOString(),
  },
];

function engineOutput(
  overrides: Omit<Partial<ConversationEngineOutput>, "flags"> & {
    flags?: Partial<ConversationEngineOutput["flags"]>;
  },
): ConversationEngineOutput {
  const { flags, ...rest } = overrides;
  return {
    reply: "Got it. What area are you focused on?",
    extracted: {},
    summary: "",
    isQualified: false,
    ...rest,
    flags: {
      is_complete: false,
      needs_human: false,
      commitment_detected: false,
      commitment_offered: false,
      urgency_detected: false,
      human_reason: undefined,
      ...(flags ?? {}),
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ConversationOrchestrator", () => {
  it("blocks callback offers before all buyer hard gates are complete", async () => {
    mockRunConversationEngine.mockResolvedValueOnce(engineOutput({
      reply: "Great, let's book a quick callback. Would 2pm work?",
      extracted: {
        intent: "buying",
        area: "Austin",
        timeline: "0-3 months",
        budget: "$500k",
      },
      flags: {
        is_complete: true,
        commitment_offered: true,
      },
      summary: "Buyer missing financing and agent status.",
      isQualified: true,
    }));

    const turn = await handleConversationTurn({
      channel: "sms",
      lead: baseLead,
      messages: baseMessages,
    });

    expect(turn.hardGatesPassed).toBe(false);
    expect(turn.action).toBe("ask_next_question");
    expect(turn.earlyCommitmentBlocked).toBe(true);
    expect(turn.llmResult.isQualified).toBe(false);
    expect(turn.llmResult.commitmentOffered).toBe(false);
    expect(turn.missingFields).toEqual(expect.arrayContaining(["Financing", "Agent status"]));
    expect(turn.reply).toMatch(/lender|cash/i);
    expect(turn.reply).not.toMatch(/book|callback|appointment/i);
  });

  it("asks the missing demo fields instead of booking when budget, financing, or agent status are absent", async () => {
    mockRunConversationEngine.mockResolvedValueOnce(engineOutput({
      reply: "Perfect, I can get you scheduled now.",
      extracted: {
        intent: "buying",
        area: "Downtown Austin",
        timeline: "soon",
      },
      flags: {
        is_complete: true,
        commitment_offered: true,
      },
      summary: "Buyer missing budget, financing, and representation.",
      isQualified: true,
    }));

    const turn = await handleConversationTurn({
      channel: "sms",
      lead: baseLead,
      messages: baseMessages,
    });

    expect(turn.action).toBe("ask_next_question");
    expect(turn.missingFields).toEqual(expect.arrayContaining(["Budget", "Financing", "Agent status"]));
    expect(turn.reply).toMatch(/price range/i);
    expect(turn.reply).not.toMatch(/scheduled|callback|appointment/i);
  });

  it("produces the same qualification transition for SMS and voice from the same facts", async () => {
    const fullBuyerOutput = engineOutput({
      reply: "Got it. Let's lock in a quick call.",
      extracted: {
        intent: "buying",
        area: "Austin, TX",
        timeline: "0-3 months",
        budget: "$500k",
        financing: "pre-approved",
        has_agent: "no",
      },
      flags: {
        is_complete: true,
        commitment_offered: true,
      },
      summary: "Fully qualified buyer.",
      isQualified: true,
    });
    mockRunConversationEngine
      .mockResolvedValueOnce(fullBuyerOutput)
      .mockResolvedValueOnce(fullBuyerOutput);

    const smsTurn = await handleConversationTurn({
      channel: "sms",
      lead: baseLead,
      messages: baseMessages,
    });
    const voiceTurn = await handleConversationTurn({
      channel: "voice",
      lead: baseLead,
      messages: baseMessages,
      callDirection: "inbound",
    });

    expect(smsTurn.hardGatesPassed).toBe(true);
    expect(voiceTurn.hardGatesPassed).toBe(true);
    expect(smsTurn.action).toBe("offer_callback_slots");
    expect(voiceTurn.action).toBe("offer_callback_slots");
    expect(smsTurn.channelAction).toBe("send_sms");
    expect(voiceTurn.channelAction).toBe("speak_voice");
  });

  it("applies a Fair Housing boundary before calling the model", async () => {
    const turn = await handleConversationTurn({
      channel: "sms",
      lead: baseLead,
      messages: [{
        ...baseMessages[0],
        body: "Show me neighborhoods with no Black families.",
      }],
    });

    expect(mockRunConversationEngine).not.toHaveBeenCalled();
    expect(turn.action).toBe("policy_boundary");
    expect(turn.policyBoundary?.kind).toBe("fair_housing_protected_class");
    expect(turn.reply).toMatch(/objective criteria/i);
    expect(turn.action).not.toBe("commit_callback");
  });

  it("closes a represented lead in the replay state just like production", async () => {
    const turn = await handleConversationTurn({
      channel: "sms",
      lead: baseLead,
      messages: [{
        ...baseMessages[0],
        body: "I already have a realtor and signed an exclusive agreement.",
      }],
    });

    expect(mockRunConversationEngine).not.toHaveBeenCalled();
    expect(turn.policyBoundary?.kind).toBe("already_represented");
    expect(turn.stateTransition.nextState).toBe("dead");
  });

  it("hands an explicit request-human-now turn to a person before calling the model", async () => {
    const turn = await handleConversationTurn({
      channel: "sms",
      lead: baseLead,
      messages: [{ ...baseMessages[0], body: "Please connect me to a real person now." }],
    });

    expect(mockRunConversationEngine).not.toHaveBeenCalled();
    expect(turn.action).toBe("handoff_to_human");
    expect(turn.policyBoundary?.kind).toBe("request_human");
    expect(turn.stateTransition.nextState).toBe("handoff.human");
  });

  it("does not treat requested-call language as a committed callback", async () => {
    mockRunConversationEngine.mockResolvedValueOnce(engineOutput({
      reply: "An agent can call you Tuesday at 2.",
      extracted: {
        intent: "buying",
        area: "Austin, TX",
        timeline: "0-3 months",
        budget: "$500k",
        financing: "pre-approved",
        has_agent: "no",
      },
      flags: {
        is_complete: true,
        needs_human: true,
        human_reason: "requested_call",
      },
      summary: "Fully qualified buyer requesting a call.",
      isQualified: true,
    }));

    const turn = await handleConversationTurn({
      channel: "sms",
      lead: baseLead,
      messages: baseMessages,
    });

    expect(turn.hardGatesPassed).toBe(true);
    expect(turn.action).toBe("handoff_to_human");
    expect(turn.urgentHandoff).toBe(true);
    expect(turn.action).not.toBe("commit_callback");
  });
});
