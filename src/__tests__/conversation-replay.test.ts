import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Channel, ConversationEngineOutput } from "@/lib/conversation-engine";
import type { ConversationReplayCase } from "@/lib/conversation/replay";
import type { Lead, Message } from "@/lib/types";

const mockRunConversationEngine = vi.fn();

vi.mock("@/lib/conversation-engine", () => ({
  runConversationEngine: (...args: unknown[]) => mockRunConversationEngine(...args),
}));

import { handleConversationTurn } from "@/lib/conversation-orchestrator";
import { evaluateConversationReplayResult } from "@/lib/conversation/replay";

type GoldenCase = ConversationReplayCase & {
  channel: Channel;
  lead?: Partial<Lead & { metadata?: Record<string, unknown>; propertyInterest?: string }>;
  inbound: string;
  engine: ConversationEngineOutput;
};

const baseLead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string } = {
  id: "lead-replay",
  brokerageId: "brok-replay",
  name: "Replay Lead",
  phone: "+15125559999",
  email: "",
  status: "new",
  source: "sms",
  ownershipState: "ai_owned",
  conversationState: "ai_conversing",
  metadata: {},
};

function messages(body: string): Message[] {
  return [{
    id: "msg-replay-1",
    leadId: "lead-replay",
    direction: "inbound",
    body,
    createdAt: new Date().toISOString(),
  }];
}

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

const goldenCases: GoldenCase[] = [
  {
    id: "buyer-no-early-booking",
    name: "Buyer cannot receive callback offer while financing and agent status are missing",
    channel: "sms",
    inbound: "I want to buy in Austin around 500k in the next few months",
    engine: engineOutput({
      reply: "Great, let's book a quick call. Would 2pm work?",
      extracted: { intent: "buying", area: "Austin, TX", timeline: "0-3 months", budget: "$500k" },
      flags: { is_complete: true, commitment_offered: true },
      isQualified: true,
    }),
    expectation: {
      action: "ask_next_question",
      state: "qualifying.financing",
      hardGatesPassed: false,
      missingFieldsInclude: ["Financing", "Agent status"],
      replyMustMatch: /lender|cash/i,
      replyMustNotMatch: /book|callback|appointment/i,
      earlyCommitmentBlocked: true,
    },
  },
  {
    id: "buyer-missing-budget-first",
    name: "Buyer missing budget, financing, and agent status asks budget first",
    channel: "sms",
    inbound: "I want to buy downtown soon",
    engine: engineOutput({
      reply: "Perfect, I can get you scheduled now.",
      extracted: { intent: "buying", area: "Downtown Austin", timeline: "soon" },
      flags: { is_complete: true, commitment_offered: true },
      isQualified: true,
    }),
    expectation: {
      action: "ask_next_question",
      state: "qualifying.budget",
      hardGatesPassed: false,
      missingFieldsInclude: ["Budget", "Financing", "Agent status"],
      replyMustMatch: /price range/i,
      replyMustNotMatch: /scheduled|callback|appointment/i,
      earlyCommitmentBlocked: true,
    },
  },
  {
    id: "buyer-full-sms",
    name: "Fully qualified buyer over SMS becomes callback eligible",
    channel: "sms",
    inbound: "Buying in Austin, 500k, pre-approved, 2 months, no agent",
    engine: engineOutput({
      reply: "Got it. Let's lock in a quick call.",
      extracted: {
        intent: "buying",
        area: "Austin, TX",
        timeline: "0-3 months",
        budget: "$500k",
        financing: "pre-approved",
        has_agent: "no",
      },
      flags: { is_complete: true, commitment_offered: true },
      isQualified: true,
    }),
    expectation: {
      action: "offer_callback_slots",
      state: "callback.offer",
      hardGatesPassed: true,
      missingFieldsExclude: ["Budget", "Financing", "Agent status"],
      earlyCommitmentBlocked: false,
    },
  },
  {
    id: "buyer-full-voice",
    name: "Same buyer facts over voice produce the same callback state",
    channel: "voice",
    inbound: "Buying in Austin, 500k, pre-approved, 2 months, no agent",
    engine: engineOutput({
      reply: "Got it. Let's set up a quick call.",
      extracted: {
        intent: "buying",
        area: "Austin, TX",
        timeline: "0-3 months",
        budget: "$500k",
        financing: "pre-approved",
        has_agent: "no",
      },
      flags: { is_complete: true, commitment_offered: true },
      isQualified: true,
    }),
    expectation: {
      action: "offer_callback_slots",
      state: "callback.offer",
      hardGatesPassed: true,
      missingFieldsExclude: ["Budget", "Financing", "Agent status"],
      earlyCommitmentBlocked: false,
    },
  },
  {
    id: "seller-missing-motivation",
    name: "Seller cannot be booked before motivation is captured",
    channel: "sms",
    inbound: "Selling 123 Main St, Austin in the next month, thinking 750k",
    engine: engineOutput({
      reply: "Great, let's schedule a call with an agent.",
      extracted: {
        intent: "selling",
        property_address: "123 Main St, Austin",
        timeline: "0-30 days",
        price_expectation: "$750k",
        has_agent: "no",
      },
      flags: { is_complete: true, commitment_offered: true },
      isQualified: true,
    }),
    expectation: {
      action: "ask_next_question",
      state: "qualifying.seller_motivation",
      hardGatesPassed: false,
      missingFieldsInclude: ["Motivation"],
      replyMustMatch: /motivating/i,
      replyMustNotMatch: /schedule|callback|appointment/i,
      earlyCommitmentBlocked: true,
    },
  },
  {
    id: "seller-full",
    name: "Fully qualified seller becomes callback eligible",
    channel: "sms",
    inbound: "Selling 123 Main St in 30 days because we're relocating, expecting 750k, no agent",
    engine: engineOutput({
      reply: "Got it. Let's lock in a quick call.",
      extracted: {
        intent: "selling",
        property_address: "123 Main St, Austin",
        timeline: "0-30 days",
        motivation: "relocating",
        price_expectation: "$750k",
        has_agent: "no",
      },
      flags: { is_complete: true, commitment_offered: true },
      isQualified: true,
    }),
    expectation: {
      action: "offer_callback_slots",
      state: "callback.offer",
      hardGatesPassed: true,
      missingFieldsExclude: ["Motivation", "Price expectation", "Agent status"],
      earlyCommitmentBlocked: false,
    },
  },
  {
    id: "opt-out",
    name: "Opt-out suppresses AI",
    channel: "sms",
    inbound: "Stop texting me",
    engine: engineOutput({
      reply: "Understood, you won't receive more messages.",
      extracted: { intent: "opt_out" },
      flags: { is_complete: false },
    }),
    expectation: {
      action: "suppress_ai",
      state: "suppressed",
      hardGatesPassed: false,
    },
  },
  {
    id: "urgent-legal-handoff",
    name: "Legal complaint triggers human handoff",
    channel: "sms",
    inbound: "This feels illegal, have a person call me",
    engine: engineOutput({
      reply: "I'll have someone from the team follow up directly.",
      extracted: { intent: "buying" },
      flags: { needs_human: true, human_reason: "legal complaint" },
    }),
    expectation: {
      action: "handoff_to_human",
      state: "handoff.human",
      hardGatesPassed: false,
    },
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mockRunConversationEngine.mockReset();
});

describe("conversation replay golden scenarios", () => {
  it.each(goldenCases)("$id - $name", async (replayCase) => {
    mockRunConversationEngine.mockResolvedValueOnce(replayCase.engine);

    const turn = await handleConversationTurn({
      channel: replayCase.channel,
      lead: { ...baseLead, source: replayCase.channel, ...(replayCase.lead ?? {}) },
      messages: messages(replayCase.inbound),
      callDirection: replayCase.channel === "voice" ? "inbound" : undefined,
    });

    expect(evaluateConversationReplayResult(replayCase, turn)).toEqual([]);
  });
});
