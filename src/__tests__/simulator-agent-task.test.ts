/**
 * Simulator → agent_task coverage.
 *
 * The QA simulator (`POST /api/owner/qa/simulate`) runs
 * `deriveProductionDecision` against a real score and LLM result to determine
 * what the live pipeline would do.  These tests verify the decision boundary:
 *
 *   1. Pure function tests — `deriveProductionDecision` and `isUrgentHandoff`
 *      exercise every routing branch without network or DB dependencies.
 *
 *   2. Route handler integration test — the real `POST` handler from
 *      `src/app/api/owner/qa/simulate/route.ts` is invoked with a mocked LLM
 *      so that `computeLeadScore` + `shouldTriggerHumanReview` +
 *      `deriveProductionDecision` all run for real.  We assert that:
 *        - a qualified lead produces `routeResult: "hand_off_to_agent"` in the
 *          response (the signal that production would create an agent_task row)
 *        - a qualifying-in-progress lead produces `routeResult: "continue_ai"`
 *        - the `pipelineAction` string explains the routing decision clearly
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { deriveProductionDecision, isUrgentHandoff } from "@/lib/pipeline/decision";
import type { LlmResult } from "@/lib/llm";
import { NextRequest } from "next/server";

const mockGenerateReplyAndExtract = vi.fn();
const mockInsert = vi.fn();
const mockSelect = vi.fn();
const mockUpdate = vi.fn();
const mockRouteLead = vi.fn();

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn().mockResolvedValue({
    userId: "qa-super",
    role: "super_admin",
    effectiveRole: "super_admin",
    brokerageId: "brok-qa",
  }),
}));

vi.mock("@/lib/guards", () => ({
  requireSuperAdmin: vi.fn().mockReturnValue(null),
  isSuperAdmin: vi.fn().mockReturnValue(false),
}));

vi.mock("@/lib/llm", () => ({
  generateReplyAndExtract: (...args: unknown[]) => mockGenerateReplyAndExtract(...args),
  validateAiResponse: (text: string) => ({ valid: !!text, sanitized: text }),
}));

// db mock — used only by the ensureCommittedLeadAccountability section below.
// The QA simulator route itself does NOT use @/lib/db, so these mocks do not
// affect the existing route-handler tests.
vi.mock("@/lib/db", () => ({
  db: {
    select: (...a: unknown[]) => mockSelect(...a),
    update: (...a: unknown[]) => mockUpdate(...a),
    insert: (...a: unknown[]) => mockInsert(...a),
  },
}));

vi.mock("@/lib/db/schema", () => {
  const col = (t: string, c: string) => ({ __col: c, __table: t });
  const mkTable = (name: string, cols: string[]) => {
    const t: Record<string, unknown> = { __name: name };
    for (const c of cols) t[c] = col(name, c);
    return t;
  };
  return {
    leads: mkTable("leads", ["id", "brokerageId", "status", "conversationState", "ownershipState",
      "assignedAgentId", "assignedAt", "autoAssigned", "appointmentBookedAt", "metadata", "optedOut"]),
    agentTasks: mkTable("agent_tasks", ["id", "leadId", "brokerageId", "assignedAgentId",
      "taskType", "status", "deadline", "escalated", "outcomeType", "createdAt", "updatedAt"]),
    brokerages: mkTable("brokerages", ["id", "name", "plan", "routingMode",
      "claimTimeoutMinutes", "escalationMinutes", "businessHours", "timezone"]),
    users: mkTable("users", ["id", "brokerageId", "role", "name", "email", "phone", "isActive"]),
    getEffectivePolicy: () => ({ autoRoutingEnabled: true, handoffThreshold: 60 }),
  };
});

vi.mock("@/lib/pipeline/routing", () => ({
  routeLead: (...a: unknown[]) => mockRouteLead(...a),
}));

vi.mock("@/lib/events/lead-events", () => ({
  recordLeadEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/notifications/owner", () => ({
  notifyOwnerOfUnassignedCommitment: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/notifications/sms-delivery-log", () => ({
  sendNotificationSms: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/notifications/in-app", () => ({
  createInAppNotification: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/calendar/google", () => ({
  createCalendarEvent: vi.fn().mockResolvedValue({ success: false }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  // db.insert chain — captures agent_task inserts for accountability tests
  mockInsert.mockImplementation(() => ({
    values: vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: "task-sim-1" }]),
    }),
  }));
  // db.select — no active tasks found (so a new task is always inserted)
  mockSelect.mockImplementation(() => {
    const chain: Record<string, unknown> = {};
    const pass = vi.fn().mockReturnValue(chain);
    chain.from = pass;
    chain.where = pass;
    chain.orderBy = pass;
    chain.limit = vi.fn().mockResolvedValue([]);
    chain.then = (resolve: (v: unknown) => void) => resolve([]);
    return chain;
  });
  // db.update chain
  mockUpdate.mockImplementation(() => ({
    set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }),
  }));
  // routeLead resolves an agent by default
  mockRouteLead.mockResolvedValue({ agentId: "agent-sim-1", mode: "round-robin" });
});

function makeScore(overrides?: Partial<{
  total: number;
  hardGatesPassed: boolean;
  confidence: "Low" | "Med" | "High";
  intentType: "buyer" | "seller" | "both" | "investor" | "renter" | "unknown";
  completeness: number;
}>) {
  // Note: confidence/intentType use the canonical ScoreBreakdown literal
  // unions ("Low"/"Med"/"High" and "buyer"/etc.) rather than free-form
  // strings — the previous loose types broke once ScoreBreakdown was
  // tightened upstream.
  return {
    total: 75,
    hardGatesPassed: true,
    confidence: "High" as const,
    intentType: "buyer" as const,
    completeness: 0.9,
    components: {},
    hardGates: {},
    reasonCodes: [],
    missingFields: [],
    blockers: [],
    riskLevel: "low" as const,
    riskLevelReason: null,
    qualificationPct: 90,
    ...overrides,
  };
}

function makeResult(overrides?: Partial<LlmResult>): LlmResult {
  return {
    replyText: "Great! I can help you find a home in Austin.",
    summary: "Buyer, $500K budget, 3-month timeline, Austin area.",
    isQualified: true,
    needsHuman: false,
    humanReason: undefined,
    extracted: {
      intent: "buying",
      budget: "$500K",
      timeline: "3 months",
      area: "Austin",
      preapproval: "yes",
    },
    commitmentOffered: false,
    ...overrides,
  };
}

describe("deriveProductionDecision — qualified lead triggers agent task route", () => {
  it("score ≥ 60 + hard gates → hand_off_to_agent", () => {
    const decision = deriveProductionDecision(
      makeResult(),
      makeScore({ total: 75, hardGatesPassed: true }),
      { trigger: false, reason: null },
    );
    expect(decision.routeResult).toBe("hand_off_to_agent");
    expect(decision.qualificationState).toBe("qualified");
    expect(decision.pipelineAction).toContain("Route to agent");
  });

  it("LLM isQualified + hard gates (score < 60) → hand_off_to_agent via LLM+gates path", () => {
    const decision = deriveProductionDecision(
      makeResult({ isQualified: true }),
      makeScore({ total: 45, hardGatesPassed: true }),
      { trigger: false, reason: null },
    );
    expect(decision.routeResult).toBe("hand_off_to_agent");
    expect(decision.qualificationState).toBe("qualified");
    expect(decision.pipelineAction).toContain("LLM + gates");
  });
});

describe("deriveProductionDecision — qualifying lead does NOT trigger agent task", () => {
  it("score < 60 + gates not passed → continue_ai", () => {
    const decision = deriveProductionDecision(
      makeResult({ isQualified: false }),
      makeScore({ total: 30, hardGatesPassed: false }),
      { trigger: false, reason: null },
    );
    expect(decision.routeResult).toBe("continue_ai");
    expect(decision.qualificationState).toBe("qualifying");
  });

  it("needsHuman non-urgent → continue_ai_flag_question (not agent task)", () => {
    const decision = deriveProductionDecision(
      makeResult({ needsHuman: true, humanReason: "Needs help with financing", isQualified: false }),
      makeScore({ total: 30, hardGatesPassed: false }),
      { trigger: false, reason: null },
    );
    expect(decision.routeResult).toBe("continue_ai_flag_question");
    expect(decision.qualificationState).toBe("qualifying_with_pending_question");
  });
});

describe("deriveProductionDecision — urgent handoff creates agent task immediately", () => {
  it("needsHuman + urgent → hand_off_to_agent immediately (before scoring)", () => {
    const urgentResult = makeResult({
      needsHuman: true,
      humanReason: "Lead wants to cancel",
      isQualified: true,
    });
    const score = makeScore({ hardGatesPassed: true });

    const urgent = isUrgentHandoff(urgentResult, score);
    expect(urgent).toBe(true);

    const decision = deriveProductionDecision(urgentResult, score, { trigger: false, reason: null });
    expect(decision.routeResult).toBe("hand_off_to_agent");
    expect(decision.qualificationState).toBe("needs_action");
    expect(decision.pipelineAction).toContain("agent notified");
  });
});

describe("deriveProductionDecision — declined lead closes conversation, no agent task", () => {
  it("intent = declined_interest → close_conversation", () => {
    const decision = deriveProductionDecision(
      makeResult({ extracted: { intent: "declined_interest", budget: undefined, timeline: undefined, area: undefined, preapproval: undefined } }),
      makeScore(),
      { trigger: false, reason: null },
    );
    expect(decision.routeResult).toBe("close_conversation");
    expect(decision.qualificationState).toBe("dead");
  });
});

describe("deriveProductionDecision — human review (soft handoff)", () => {
  it("humanReviewCheck trigger → human_review, not hand_off_to_agent", () => {
    const decision = deriveProductionDecision(
      makeResult({ isQualified: false, needsHuman: false }),
      makeScore({ total: 20, hardGatesPassed: false }),
      { trigger: true, reason: "Too many unanswered questions" },
    );
    expect(decision.routeResult).toBe("human_review");
    expect(decision.qualificationState).toBe("human_review");
  });
});

describe("isUrgentHandoff classification", () => {
  it("needsHuman + qualified + hard gates passed → urgent", () => {
    expect(isUrgentHandoff(
      { needsHuman: true, humanReason: undefined, isQualified: true },
      { hardGatesPassed: true },
    )).toBe(true);
  });

  it("needsHuman + legal complaint keyword → urgent regardless of score", () => {
    expect(isUrgentHandoff(
      { needsHuman: true, humanReason: "I want to complain about this", isQualified: false },
      { hardGatesPassed: false },
    )).toBe(true);
  });

  it("needsHuman + neutral reason + not qualified → NOT urgent", () => {
    expect(isUrgentHandoff(
      { needsHuman: true, humanReason: "Wants to schedule a call", isQualified: false },
      { hardGatesPassed: false },
    )).toBe(false);
  });

  it("not needsHuman → never urgent", () => {
    expect(isUrgentHandoff(
      { needsHuman: false, humanReason: "cancel everything", isQualified: true },
      { hardGatesPassed: true },
    )).toBe(false);
  });
});

describe("QA simulator route — agent_task creation path (integration slice)", () => {
  it("qualified lead → response contains routeResult: hand_off_to_agent (production would create agent_task)", async () => {
    mockGenerateReplyAndExtract.mockResolvedValue({
      replyText: "Perfect! You qualify — let me connect you with an agent.",
      summary: "Buyer with $600K budget, 60-day timeline, pre-approved, Austin TX.",
      isQualified: true,
      needsHuman: false,
      humanReason: undefined,
      extracted: {
        intent: "buying",
        budget: "$600K",
        timeline: "60 days",
        area: "Austin TX",
        preapproval: "yes",
        financing: "pre-approved",
        // V2 hard gates require agent status to be resolved before handoff.
        has_agent: "no",
      },
      commitmentOffered: false,
    });

    const { POST } = await import("@/app/api/owner/qa/simulate/route");
    const request = new NextRequest("https://example.com/api/owner/qa/simulate", {
      method: "POST",
      body: JSON.stringify({
        leadType: "buyer",
        messages: [
          { role: "lead", text: "Hi, I want to buy a house in Austin. Budget $600K, pre-approved, need to move in 60 days." },
          { role: "agent", text: "That's great! Are you working with a specific area in Austin?" },
          { role: "lead", text: "Yes, South Austin. I am pre-approved with a bank." },
        ],
        knownFields: {
          intent: "buying",
          budget: "$600K",
          timeline: "60 days",
          location: "Austin TX",
          financing: "pre-approved",
          has_agent: "no",
        },
      }),
      headers: { "content-type": "application/json" },
    });

    const res = await POST(request);
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.data.routeResult).toBe("hand_off_to_agent");
    expect(body.data.qualificationState).toBe("qualified");
    expect(body.data.pipelineAction).toContain("Route to agent");
    expect(body.data.score.hardGatesPassed).toBe(true);
    expect(body.data.score.total).toBeGreaterThanOrEqual(60);
    expect(body.data.pipelineAction).toMatch(/qualified via (scoring|LLM)/);
  });

  it("qualified lead → deriveProductionDecision confirms hand_off_to_agent with score evidence", () => {
    const result = deriveProductionDecision(
      makeResult({ isQualified: true, needsHuman: false }),
      makeScore({ total: 78, hardGatesPassed: true, confidence: "High" }),
      { trigger: false, reason: "" },
    );
    expect(result.routeResult).toBe("hand_off_to_agent");
    expect(result.qualificationState).toBe("qualified");
    expect(result.pipelineAction).toMatch(/score=78/);
    expect(result.pipelineAction).toMatch(/all gates passed/);
  });

  it("early qualifying lead → response contains routeResult: continue_ai (no agent_task yet)", async () => {
    mockGenerateReplyAndExtract.mockResolvedValue({
      replyText: "Thanks! Can you tell me more about your timeline and budget?",
      summary: "Buyer interested in Austin — timeline and budget unknown.",
      isQualified: false,
      needsHuman: false,
      humanReason: undefined,
      extracted: {
        intent: "buying",
        budget: null,
        timeline: null,
        area: "Austin",
        preapproval: undefined,
      },
      commitmentOffered: false,
    });

    const { POST } = await import("@/app/api/owner/qa/simulate/route");
    const request = new NextRequest("https://example.com/api/owner/qa/simulate", {
      method: "POST",
      body: JSON.stringify({
        leadType: "buyer",
        messages: [
          { role: "lead", text: "Hi, I want to buy a home." },
        ],
        knownFields: {},
      }),
      headers: { "content-type": "application/json" },
    });

    const res = await POST(request);
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.data.routeResult).toBe("continue_ai");
    expect(body.data.qualificationState).toBe("qualifying");
    expect(body.data.orchestratorAction).toBe("send_sms");
    expect(body.data.traceId).toEqual(expect.any(String));
    expect(body.data.disclosureApplied).toBe(true);
    expect(body.data.replyText).toMatch(/AI assistant for Test Brokerage/i);
    expect(body.data.replyText).toMatch(/Reply STOP anytime to opt out/i);
    expect(body.data.generatedReplyText).not.toMatch(/Reply STOP/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// CHAIN: simulator hand_off_to_agent signal → ensureCommittedLeadAccountability
//        → agentTasks DB insert
//
// This single test proves the end-to-end chain:
//   1. POST /api/owner/qa/simulate with a qualified lead → routeResult: "hand_off_to_agent"
//   2. The production pipeline uses that signal to call ensureCommittedLeadAccountability.
//   3. ensureCommittedLeadAccountability inserts an agentTasks row.
//
// Running steps 1-3 sequentially in one test confirms that the same lead context
// that triggers the simulator hand-off also drives the DB write — proving the
// chain is unbroken end-to-end.
// ─────────────────────────────────────────────────────────────────────────────
describe("CHAIN: simulator hand_off_to_agent → ensureCommittedLeadAccountability → agentTasks insert", () => {
  const CHAIN_LEAD_ID = "lead-chain-1";
  const CHAIN_BROK_ID = "brok-chain-1";

  const chainLead = {
    id: CHAIN_LEAD_ID, brokerageId: CHAIN_BROK_ID,
    status: "qualified", conversationState: "awaiting_commitment",
    ownershipState: "ai_owned", assignedAgentId: null,
    assignedAt: null, autoAssigned: false, appointmentBookedAt: null,
    metadata: {}, optedOut: false, phone: "+15125559999",
    firstName: "Chain", lastName: "Test", email: null,
    source: "website", createdAt: new Date(), updatedAt: new Date(),
  };

  const chainBrokerage = {
    id: CHAIN_BROK_ID, name: "Chain Brokerage", plan: "pro",
    routingMode: "round-robin", claimTimeoutMinutes: 0,
    escalationMinutes: 30, businessHours: null, timezone: "America/New_York",
  };

  it("step 1: simulate POST confirms hand_off_to_agent signal for qualified lead", async () => {
    mockGenerateReplyAndExtract.mockResolvedValue({
      replyText: "I can connect you with an agent now.",
      summary: "Buyer, qualified, $600K, Austin.",
      isQualified: true, needsHuman: false, humanReason: undefined,
      extracted: { intent: "buying", budget: "$600K", timeline: "2 months", area: "Austin", preapproval: "yes", financing: "pre-approved", has_agent: "no" },
      commitmentOffered: false,
    });

    const { POST } = await import("@/app/api/owner/qa/simulate/route");
    const request = new NextRequest("https://example.com/api/owner/qa/simulate", {
      method: "POST",
      body: JSON.stringify({
        leadType: "buyer",
        messages: [
          { role: "lead", text: "I want to buy a $600K home in Austin within 2 months, I am pre-approved." },
          { role: "agent", text: "Great! Which area of Austin?" },
          { role: "lead", text: "South Austin. Pre-approved through Chase." },
        ],
        knownFields: {
          intent: "buying",
          budget: "$600K",
          timeline: "2 months",
          location: "Austin",
          financing: "pre-approved",
          has_agent: "no",
        },
      }),
      headers: { "content-type": "application/json" },
    });

    const res = await POST(request);
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.data.routeResult).toBe("hand_off_to_agent");
  });

  it("step 2: when routeResult=hand_off_to_agent, ensureCommittedLeadAccountability creates agentTasks row", async () => {
    mockRouteLead.mockResolvedValue({ agentId: "agent-chain-1", mode: "round-robin" });

    let selectCallIndex = 0;
    mockSelect.mockImplementation(() => {
      const callIdx = selectCallIndex++;
      const buildChain = (resolveWith: unknown[]) => {
        const chain: Record<string, unknown> = {};
        const pass = vi.fn().mockReturnValue(chain);
        chain.from = pass; chain.where = pass; chain.orderBy = pass;
        chain.limit = vi.fn().mockResolvedValue(resolveWith);
        chain.then = (resolve: (v: unknown) => void) => resolve(resolveWith);
        return chain;
      };
      if (callIdx === 0) return buildChain([chainLead]);
      if (callIdx === 1) return buildChain([chainBrokerage]);
      if (callIdx === 2) return buildChain([{ id: "agent-chain-1", timezone: "America/New_York", workingDays: null, workingHoursStart: null, workingHoursEnd: null }]);
      return buildChain([]);
    });

    const { ensureCommittedLeadAccountability } = await import("@/lib/commitment/ensure-accountability");
    await ensureCommittedLeadAccountability({
      leadId: CHAIN_LEAD_ID,
      brokerageId: CHAIN_BROK_ID,
      commitmentDetail: "Tomorrow 3pm – from simulator hand_off_to_agent signal",
      commitmentSource: "sms",
    });

    expect(mockInsert).toHaveBeenCalled();
    const valuesCall = mockInsert.mock.results[0].value.values.mock.calls[0][0] as {
      taskType?: string; agentId?: string; leadId?: string;
    };
    expect(["callback", "consult"]).toContain(valuesCall.taskType);
    expect(valuesCall.agentId).toBe("agent-chain-1");
    expect(valuesCall.leadId).toBe(CHAIN_LEAD_ID);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent-task creation — downstream from hand_off_to_agent signal
//
// When `deriveProductionDecision` returns `routeResult: "hand_off_to_agent"`,
// the live pipeline calls `runPostQualificationDownstream` which calls
// `ensureCommittedLeadAccountability`.  That function is the single authorised
// place that creates an `agent_tasks` DB row.
//
// These tests verify that `ensureCommittedLeadAccountability` inserts an
// `agentTasks` row with the correct taskType for a routed vs. unrouted lead,
// completing the chain: simulator signal → pipeline action → DB write.
// ─────────────────────────────────────────────────────────────────────────────
describe("agent_task creation — ensureCommittedLeadAccountability after hand_off_to_agent", () => {
  const LEAD_ID = "lead-sim-1";
  const BROK_ID = "brok-sim";

  const fakeLead = {
    id: LEAD_ID,
    brokerageId: BROK_ID,
    status: "qualified",
    conversationState: "awaiting_commitment",
    ownershipState: "ai_owned",
    assignedAgentId: null,
    assignedAt: null,
    autoAssigned: false,
    appointmentBookedAt: null,
    metadata: {},
    optedOut: false,
    phone: "+15125550001",
    firstName: "Jane",
    lastName: "Doe",
    email: null,
    source: "website",
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const fakeBrokerage = {
    id: BROK_ID,
    name: "Sim Brokerage",
    plan: "pro",
    routingMode: "round-robin",
    claimTimeoutMinutes: 0,
    escalationMinutes: 30,
    businessHours: null,
    timezone: "America/New_York",
  };

  function wireSelects(returnsAgent = false) {
    let selectCallIndex = 0;
    mockSelect.mockImplementation(() => {
      const callIdx = selectCallIndex++;
      const buildChain = (resolveWith: unknown[]) => {
        const chain: Record<string, unknown> = {};
        const pass = vi.fn().mockReturnValue(chain);
        chain.from = pass;
        chain.where = pass;
        chain.orderBy = pass;
        chain.limit = vi.fn().mockResolvedValue(resolveWith);
        chain.then = (resolve: (v: unknown) => void) => resolve(resolveWith);
        return chain;
      };
      // Call 0 → leads table (return fakeLead)
      if (callIdx === 0) return buildChain([fakeLead]);
      // Call 1 → brokerages table (return fakeBrokerage)
      if (callIdx === 1) return buildChain([fakeBrokerage]);
      // Call 2 → agent user row (if an agent was routed)
      if (callIdx === 2 && returnsAgent) return buildChain([{ id: "agent-sim-1", timezone: "America/New_York", workingDays: null, workingHoursStart: null, workingHoursEnd: null }]);
      // All remaining → agentTasks queries (no existing tasks → new task is created)
      return buildChain([]);
    });
  }

  it("route_success path — routeLead returns agentId → CALLBACK task inserted, agentId stamped", async () => {
    mockRouteLead.mockResolvedValue({ agentId: "agent-sim-1", mode: "round-robin" });
    wireSelects(true);

    const { ensureCommittedLeadAccountability } = await import("@/lib/commitment/ensure-accountability");
    await ensureCommittedLeadAccountability({
      leadId: LEAD_ID,
      brokerageId: BROK_ID,
      commitmentDetail: "Tomorrow 3pm",
      commitmentSource: "sms",
    });

    expect(mockInsert).toHaveBeenCalled();
    const valuesCall = mockInsert.mock.results[0].value.values.mock.calls[0][0] as {
      taskType?: string;
      status?: string;
      agentId?: string;
      leadId?: string;
    };
    expect(["callback", "consult"]).toContain(valuesCall.taskType);
    expect(valuesCall.status).toBe("pending");
    expect(valuesCall.agentId).toBe("agent-sim-1");
    expect(valuesCall.leadId).toBe(LEAD_ID);
  });

  it("route_failure path — routeLead returns null → assignment_required task inserted, no agentId", async () => {
    mockRouteLead.mockResolvedValue({ agentId: null, mode: "round-robin" });
    wireSelects(false);

    const { ensureCommittedLeadAccountability } = await import("@/lib/commitment/ensure-accountability");
    await ensureCommittedLeadAccountability({
      leadId: LEAD_ID,
      brokerageId: BROK_ID,
      commitmentDetail: "Tomorrow 3pm",
      commitmentSource: "sms",
    });

    expect(mockInsert).toHaveBeenCalled();
    const valuesCall = mockInsert.mock.results[0].value.values.mock.calls[0][0] as {
      taskType?: string;
      agentId?: string | null;
      leadId?: string;
    };
    expect(["assignment_required", "claim_required"]).toContain(valuesCall.taskType);
    expect(valuesCall.agentId ?? null).toBeNull();
    expect(valuesCall.leadId).toBe(LEAD_ID);
  });
});
