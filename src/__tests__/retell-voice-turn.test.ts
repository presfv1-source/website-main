import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationTurnResult } from "@/lib/conversation-orchestrator";
import type { CallState, RetellTranscriptTurn } from "@/lib/retell-llm-ws";

const mockHandleConversationTurn = vi.fn();
const mockGetLeadById = vi.fn();
const mockUpdateLead = vi.fn();
const mockInsertMessage = vi.fn().mockResolvedValue({ id: "msg-1" });
const mockGetAgentsForBrokerage = vi.fn().mockResolvedValue([]);
const mockRunPostQualificationDownstream = vi.fn();
const mockCreateOwnershipAuditEntry = vi.fn();
const mockSelect = vi.fn();

vi.mock("@/lib/conversation-orchestrator", () => ({
  handleConversationTurn: (...args: unknown[]) => mockHandleConversationTurn(...args),
}));

vi.mock("@/lib/db/queries", () => ({
  getLeadById: (...args: unknown[]) => mockGetLeadById(...args),
  updateLead: (...args: unknown[]) => mockUpdateLead(...args),
  insertMessage: (...args: unknown[]) => mockInsertMessage(...args),
  getAgentsForBrokerage: (...args: unknown[]) => mockGetAgentsForBrokerage(...args),
  matchPlaybookForLead: vi.fn().mockResolvedValue(null),
  getPlaybookById: vi.fn().mockResolvedValue(null),
  createOwnershipAuditEntry: (...args: unknown[]) => mockCreateOwnershipAuditEntry(...args),
}));

vi.mock("@/lib/db", () => ({
  db: {
    select: (...args: unknown[]) => mockSelect(...args),
  },
}));

vi.mock("@/lib/db/schema", () => ({
  brokerages: { id: "brokerages.id" },
  leads: { id: "leads.id", brokerageId: "leads.brokerageId", phone: "leads.phone" },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn(),
  and: vi.fn(),
}));

vi.mock("@/lib/pipeline/downstream", () => ({
  runPostQualificationDownstream: (...args: unknown[]) => mockRunPostQualificationDownstream(...args),
}));

import { processVoiceTurn } from "@/lib/retell-llm-ws";

function makeSelectChain(rows: unknown[]) {
  return {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue(rows),
  };
}

function blockedTurn(): ConversationTurnResult {
  const engineResult = {
    reply: "What price range are you working with?",
    extracted: { intent: "buying", area: "Austin", timeline: "soon" },
    flags: {
      is_complete: false,
      needs_human: false,
      commitment_detected: false,
      commitment_offered: false,
      urgency_detected: false,
      human_reason: undefined,
    },
    summary: "Missing buyer hard gates.",
    isQualified: false,
  };
  const facts = {
    leadId: "lead-voice",
    leadType: "buyer" as const,
    intent: "buying",
    areaOrListing: "Austin",
    timeline: "soon",
    budget: null,
    financing: "unknown" as const,
    agentStatus: "unknown" as const,
    sellerAddress: null,
    sellerMotivation: null,
    priceExpectation: null,
    hardGatesPassed: false,
    missingFields: ["Budget", "Financing", "Agent status"],
    completedFields: ["intent", "location", "timeline"],
    confidence: "Med" as const,
    score: 40,
  };
  const stateTransition = {
    previousState: "new" as const,
    nextState: "qualifying.budget" as const,
    reason: "Missing required field: Budget",
    blockingField: "Budget",
  };
  const trace = {
    version: "orchestrator.v2" as const,
    traceId: "voice:call-1",
    createdAt: new Date().toISOString(),
    sourceEventId: "call-1",
    leadId: "lead-voice",
    brokerageId: "brok-1",
    channel: "voice" as const,
    action: "ask_next_question" as const,
    channelAction: "speak_voice" as const,
    previousState: stateTransition.previousState,
    nextState: stateTransition.nextState,
    stateReason: stateTransition.reason,
    blockingField: stateTransition.blockingField,
    hardGatesPassed: false,
    missingFields: facts.missingFields,
    completedFields: facts.completedFields,
    nextQuestion: "What price range are you working with?",
    earlyCommitmentBlocked: true,
    facts,
    llmFlags: {
      isComplete: false,
      needsHuman: false,
      commitmentOffered: false,
      commitmentDetected: false,
      urgencyDetected: false,
    },
    finalReplyPreview: "What price range are you working with?",
  };

  return {
    action: "ask_next_question",
    channelAction: "speak_voice",
    reply: "What price range are you working with?",
    engineResult,
    llmResult: {
      replyText: "What price range are you working with?",
      extracted: engineResult.extracted,
      isQualified: false,
      needsHuman: false,
      summary: engineResult.summary,
      commitmentOffered: false,
    },
    extracted: engineResult.extracted,
    scoreLead: {
      id: "lead-voice",
      name: "Voice Lead",
      phone: "+15125559999",
      email: "",
      status: "new",
      source: "voice",
      metadata: { intent: "buying" },
    },
    score: {
      total: 40,
      confidence: "Med",
      intentType: "buyer",
      components: {},
      hardGatesPassed: false,
      hardGates: {
        intentConfirmed: true,
        locationCaptured: true,
        timelineCaptured: true,
        budgetCaptured: false,
        financingCaptured: false,
        agentResolved: false,
      },
      reasonCodes: [],
      missingFields: ["Budget", "Financing", "Agent status"],
    },
    humanReviewCheck: { trigger: false, reason: null },
    nbaResult: {
      action: "continue_qualifying",
      reason: "Missing required fields",
      priority: 5,
      riskLevel: "low",
      riskLevelReason: "Lead progressing normally through qualification",
      qualificationPct: 50,
      shouldAutoExecute: false,
      missingFields: ["Budget", "Financing", "Agent status"],
      nextPriorityGate: "Budget",
      suggestedQuestion: "What price range are you working with?",
      blockers: [],
      score: {
        total: 40,
        confidence: "Med",
        intentType: "buyer",
        components: {},
        hardGatesPassed: false,
        hardGates: {},
        reasonCodes: [],
        missingFields: ["Budget", "Financing", "Agent status"],
      },
    },
    urgentHandoff: false,
    hardGatesPassed: false,
    facts,
    stateTransition,
    trace,
    missingFields: ["Budget", "Financing", "Agent status"],
    nextQuestion: "What price range are you working with?",
    earlyCommitmentBlocked: true,
    metaUpdates: { intent: "buying" },
    sourceEventId: "call-1",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetLeadById.mockResolvedValue({
    id: "lead-voice",
    name: "Voice Lead",
    phone: "+15125559999",
    email: "",
    status: "new",
    source: "voice",
    metadata: {},
    propertyInterest: null,
    budget: null,
    timeline: null,
    playbookId: null,
    ownershipState: "ai_owned",
  });
  const brokerage = {
    id: "brok-1",
    name: "Test Brokerage",
    timezone: "America/Chicago",
    businessHours: null,
    aiProvider: "openai",
    aiModel: "gpt-4o-mini",
    marketArea: "Austin",
    cta: null,
    specialties: null,
    conversationStyle: "conversational",
    escalationMinutes: 30,
  };
  mockSelect.mockReturnValue(makeSelectChain([brokerage]));
  mockHandleConversationTurn.mockResolvedValue(blockedTurn());
});

describe("Retell voice turn orchestration", () => {
  it("asks the orchestrator's missing-field question instead of committing early", async () => {
    const state: CallState = {
      callId: "call-1",
      leadId: "lead-voice",
      brokerageId: "brok-1",
      fromNumber: "+15125559999",
      toNumber: "+15125552000",
      processedTurns: 0,
      qualificationComplete: false,
      routedAgentId: null,
      callDirection: "inbound",
    };
    const transcript: RetellTranscriptTurn[] = [
      { role: "user", content: "Can you book me an appointment?" },
    ];

    const response = await processVoiceTurn(state, transcript, 7);

    expect(response.content).toBe("What price range are you working with?");
    expect(response.end_call).toBe(false);
    expect(mockRunPostQualificationDownstream).not.toHaveBeenCalled();
    expect(mockCreateOwnershipAuditEntry).not.toHaveBeenCalled();

    const updates = mockUpdateLead.mock.calls.map((c: unknown[]) => c[1] as Record<string, unknown>);
    expect(updates.some((payload) => payload.status === "committed")).toBe(false);
    expect(updates.some((payload) => payload.conversationState === "committed")).toBe(false);
    expect(updates.some((payload) => payload.conversationState === "qualified")).toBe(false);

    expect(mockInsertMessage).toHaveBeenCalledWith(expect.objectContaining({
      direction: "outbound",
      body: "What price range are you working with?",
      metadata: expect.objectContaining({ type: "voice_ai_reply", callId: "call-1" }),
    }));
  });
});
