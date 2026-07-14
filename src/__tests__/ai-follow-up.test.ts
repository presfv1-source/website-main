/**
 * Task #172 — Unit tests for `runAiFollowUp`.
 *
 * Covers each intent branch (commitment_nudge, next_qualifying_question,
 * re_engage, agent_ping, review, first_contact) and each refusal reason
 * (opted_out, no_consent, no_twilio_number, messaging_paused, agent_owns,
 * lead_closed, gate_blocked, send_failed, llm_failed) so future refactors
 * cannot silently drop a branch.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── boundary mocks ──────────────────────────────────────────────────────────
const state = {
  gateAllowed: true,
  gateReason: null as string | null,
  brokerageOverride: null as Record<string, unknown> | null,
  sendSmsImpl: null as null | (() => Promise<{ sid: string } | null>),
  llmImpl: null as null | (() => Promise<{ replyText: string }>),
  agents: [] as Array<{ id: string; name: string; phone: string; isActive: boolean; role: string }>,
  notifyAgentImpl: null as null | (() => Promise<boolean>),
  insertedMessages: [] as unknown[],
  updatedLeads: [] as Array<{ id: string; fields: Record<string, unknown> }>,
  recordedEvents: [] as unknown[],
};

vi.mock("@/lib/db", () => ({
  db: {
    select: () => {
      const c: Record<string, unknown> = {};
      c.from = () => c;
      c.where = () => c;
      c.orderBy = () => c;
      c.limit = () => Promise.resolve([]); // empty message history
      return c;
    },
  },
}));

vi.mock("@/lib/db/queries", () => ({
  getBrokerageById: async (_id: string) => state.brokerageOverride ?? defaultBrokerage(),
  insertMessage: async (m: unknown) => {
    state.insertedMessages.push(m);
  },
  updateLead: async (id: string, fields: Record<string, unknown>) => {
    state.updatedLeads.push({ id, fields });
  },
  getAgentsForBrokerage: async (_id: string) => state.agents,
}));

vi.mock("@/lib/sms", () => ({
  sendSms: async (args: unknown) => {
    if (state.sendSmsImpl) return state.sendSmsImpl();
    return { sid: "SM_test", args };
  },
}));

vi.mock("@/lib/agentNotify", () => ({
  notifyAgent: async () => {
    if (state.notifyAgentImpl) return state.notifyAgentImpl();
    return true;
  },
}));

vi.mock("@/lib/sms/can-send-outbound", () => ({
  canSendOutbound: async () =>
    state.gateAllowed
      ? { allowed: true, reason: null }
      : { allowed: false, reason: state.gateReason ?? "blocked" },
}));

vi.mock("@/lib/llm", () => ({
  generateReplyAndExtract: async () => {
    if (state.llmImpl) return state.llmImpl();
    return { replyText: "Hi there — quick check-in!" };
  },
}));

vi.mock("@/lib/events/lead-events", () => ({
  recordLeadEvent: async (e: unknown) => {
    state.recordedEvents.push(e);
  },
}));

import { runAiFollowUp } from "@/lib/leads/ai-follow-up";

// ── helpers ─────────────────────────────────────────────────────────────────
function defaultBrokerage(): Record<string, unknown> {
  return {
    id: "brk_1",
    name: "Test Brokerage",
    twilioFromNumber: "+15555550100",
    twilioMessagingServiceSid: null,
    messagingPaused: false,
    aiProvider: "openai",
    aiModel: "gpt-4",
    aiSystemPrompt: "Be helpful.",
    qualificationPrompt: null,
    marketArea: "Austin",
    cta: null,
    businessHours: null,
    specialties: null,
    timezone: "America/Chicago",
    conversationStyle: "conversational",
  };
}

type AnyLead = Record<string, unknown>;

function baseLead(over: Partial<AnyLead> = {}): AnyLead {
  return {
    id: "lead_1",
    brokerageId: "brk_1",
    name: "Jane Buyer",
    phone: "+15125550100",
    email: "jane@example.com",
    status: "contacted",
    conversationState: "ai_conversing",
    ownershipState: null,
    assignedAgentId: null,
    optedOut: false,
    consentStatus: "opted_in",
    consentedAt: new Date(),
    nbaAction: null,
    metadata: {},
    propertyInterest: "Austin",
    budget: "500k",
    timeline: "30 days",
    source: "web",
    aiSummary: null,
    lastContactAt: null,
    ...over,
  };
}

beforeEach(() => {
  state.gateAllowed = true;
  state.gateReason = null;
  state.brokerageOverride = null;
  state.sendSmsImpl = null;
  state.llmImpl = null;
  state.agents = [];
  state.notifyAgentImpl = null;
  state.insertedMessages = [];
  state.updatedLeads = [];
  state.recordedEvents = [];
});

// ── intent branches ─────────────────────────────────────────────────────────
describe("runAiFollowUp — intent branches", () => {
  it("AWAITING_COMMITMENT → commitment_nudge sends SMS", async () => {
    const lead = baseLead({ conversationState: "awaiting_commitment" }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(true);
    expect(result.intent).toBe("commitment_nudge");
    expect(result.messagePreview).toBeTruthy();
    expect(state.insertedMessages).toHaveLength(1);
    expect(state.updatedLeads).toHaveLength(1);
  });

  it("QUALIFYING → next_qualifying_question sends SMS", async () => {
    const lead = baseLead({ status: "qualifying", conversationState: "ai_conversing" }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(true);
    expect(result.intent).toBe("next_qualifying_question");
  });

  it("QUALIFIED → commitment_nudge (qualified branch)", async () => {
    const lead = baseLead({ status: "qualified" }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(true);
    expect(result.intent).toBe("commitment_nudge");
  });

  it("HUMAN_REVIEW → review intent", async () => {
    const lead = baseLead({
      status: "human_review",
      conversationState: "handed_off",
      ownershipState: "human_owned",
    }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(true);
    expect(result.intent).toBe("review");
  });

  it("STALE / NEW → re_engage", async () => {
    const lead = baseLead({ status: "new", conversationState: null }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(true);
    expect(result.intent).toBe("re_engage");
  });

  it("AGENT_WORKING → agent_ping notifies the assigned agent (no lead SMS)", async () => {
    state.agents = [
      { id: "agent_1", name: "Alex Agent", phone: "+15125550200", isActive: true, role: "agent" },
    ];
    const lead = baseLead({
      status: "committed",
      ownershipState: "human_owned",
      assignedAgentId: "agent_1",
      metadata: { committedAt: new Date().toISOString() },
    }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(true);
    expect(result.intent).toBe("agent_ping");
    expect(state.insertedMessages).toHaveLength(0); // no lead SMS recorded
    expect(state.recordedEvents).toHaveLength(1);
  });

  it("respects explicit intent override (re_engage on a non-stale lead)", async () => {
    const lead = baseLead({ status: "contacted" }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never, {
      intent: "re_engage",
      markRescueSent: true,
      rescueSource: "playbook_x",
      campaignRunId: "run_1",
    });
    expect(result.sent).toBe(true);
    expect(result.intent).toBe("re_engage");
    expect(state.updatedLeads[0]?.fields.rescueStatus).toBe("rescue_sent");
    expect(state.updatedLeads[0]?.fields.rescueSource).toBe("playbook_x");
  });

  it("first_contact intent override produces a sent SMS", async () => {
    const lead = baseLead({ status: "new" }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never, {
      intent: "first_contact",
    });
    expect(result.sent).toBe(true);
    expect(result.intent).toBe("first_contact");
  });
});

// ── refusal reasons ────────────────────────────────────────────────────────
describe("runAiFollowUp — refusal reasons", () => {
  it("opted_out blocks send", async () => {
    const lead = baseLead({ optedOut: true }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("opted_out");
    expect(result.reason).toMatch(/opted out/i);
  });

  it("no_consent blocks send", async () => {
    const lead = baseLead({ consentedAt: null }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("no_consent");
  });

  it("lead_closed blocks send", async () => {
    const lead = baseLead({ status: "converted" }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("lead_closed");
  });

  it("no_twilio_number blocks send", async () => {
    state.brokerageOverride = {
      ...defaultBrokerage(),
      twilioFromNumber: null,
      twilioMessagingServiceSid: null,
    };
    const lead = baseLead() as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("no_twilio_number");
  });

  it("messaging_paused blocks send", async () => {
    state.brokerageOverride = { ...defaultBrokerage(), messagingPaused: true };
    const lead = baseLead() as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("messaging_paused");
  });

  it("gate_blocked blocks send", async () => {
    state.gateAllowed = false;
    state.gateReason = "quiet_hours";
    const lead = baseLead() as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("gate_blocked");
    expect(result.reason).toMatch(/quiet hours/i);
  });

  it("send_failed when sendSms throws", async () => {
    state.sendSmsImpl = async () => {
      throw new Error("twilio is down");
    };
    const lead = baseLead() as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("send_failed");
  });

  it("send_failed when sendSms returns null (silent refusal)", async () => {
    state.sendSmsImpl = async () => null;
    const lead = baseLead() as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("send_failed");
  });

  it("LLM failure → fallback copy is sent (no silent failure, no llm_failed refusal)", async () => {
    // Current product behavior: when the LLM throws, `runAiFollowUp` does
    // NOT refuse with reasonCode "llm_failed" — it logs and sends a safe
    // fallback message so the user still gets a contextual nudge. This
    // test pins that contract; if product ever wants a hard refusal,
    // update both this assertion and the helper together.
    state.llmImpl = async () => {
      throw new Error("llm timeout");
    };
    const lead = baseLead() as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(true);
    expect(result.messagePreview).toMatch(/checking in/i);
  });

  it("agent_owns when ping fires but no agent assigned", async () => {
    const lead = baseLead({ assignedAgentId: null }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never, {
      intent: "agent_ping",
    });
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("agent_owns");
  });

  it("agent_owns when assigned agent has no phone", async () => {
    state.agents = [
      { id: "agent_1", name: "Alex", phone: "", isActive: true, role: "agent" },
    ];
    const lead = baseLead({
      status: "committed",
      ownershipState: "human_owned",
      assignedAgentId: "agent_1",
      metadata: { committedAt: new Date().toISOString() },
    }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("agent_owns");
  });

  it("agent_ping returns send_failed when notifyAgent fails", async () => {
    state.agents = [
      { id: "agent_1", name: "Alex", phone: "+15125550200", isActive: true, role: "agent" },
    ];
    state.notifyAgentImpl = async () => false;
    const lead = baseLead({
      status: "committed",
      ownershipState: "human_owned",
      assignedAgentId: "agent_1",
      metadata: { committedAt: new Date().toISOString() },
    }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never);
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("send_failed");
  });

  it("agent_ping returns lead_closed when lead is closed", async () => {
    state.agents = [
      { id: "agent_1", name: "Alex", phone: "+15125550200", isActive: true, role: "agent" },
    ];
    const lead = baseLead({
      status: "converted",
      assignedAgentId: "agent_1",
    }) as never;
    const result = await runAiFollowUp(lead, defaultBrokerage() as never, {
      intent: "agent_ping",
    });
    expect(result.sent).toBe(false);
    expect(result.reasonCode).toBe("lead_closed");
  });
});
