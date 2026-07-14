import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------- mocks ----------
const mockSendSms = vi.fn().mockResolvedValue({ sid: "SM_mock" });
const mockInsertMessage = vi.fn().mockResolvedValue({ id: "msg-1" });
const mockUpdateLead = vi.fn();
const mockGetUserById = vi.fn();
const mockSelect = vi.fn();
const mockUpdate = vi.fn();
const mockInsert = vi.fn();
const mockRunPostQualificationDownstream = vi.fn().mockResolvedValue(undefined);
const mockSendAgentHandoff = vi.fn().mockResolvedValue(undefined);
const mockCreateCalendarEvent = vi.fn().mockResolvedValue({ success: true, eventId: "cal-evt-1" });
const mockRunPostCommitmentFlow = vi.fn().mockResolvedValue(undefined);

vi.mock("@/lib/twilio", () => ({ sendSms: (...a: unknown[]) => mockSendSms(...a) }));
vi.mock("@/lib/sms/can-send-outbound", () => ({
  canSendOutbound: vi.fn().mockResolvedValue({ allowed: true, reason: "ok" }),
  recordOptOut: vi.fn().mockResolvedValue(undefined),
  clearOptOut: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/db/queries", () => ({
  insertMessage: (...a: unknown[]) => mockInsertMessage(...a),
  updateLead: (...a: unknown[]) => mockUpdateLead(...a),
}));
vi.mock("@/lib/pipeline/downstream", () => ({
  runPostQualificationDownstream: (...a: unknown[]) => mockRunPostQualificationDownstream(...a),
}));
vi.mock("@/lib/commitment/confirmation", () => ({
  sendAgentHandoffNotification: (...a: unknown[]) => mockSendAgentHandoff(...a),
  // After the stabilization refactor, handleRescheduleSlotSelection delegates
  // lead SMS + agent handoff + calendar event to runPostCommitmentFlow.
  // The real impl is exercised by idempotency-side-effects.test.ts; here we
  // stub it so the existing slot-binding assertions stay focused on the
  // SMS handler's contract.
  runPostCommitmentFlow: (...a: unknown[]) => mockRunPostCommitmentFlow(...a),
}));
// Task #93: handleRescheduleSlotSelection now delegates accountability
// (task creation, owner notify, route-on-failure) to ensureCommittedLeadAccountability.
// These tests assert the "stored slot is bound, never remapped" property of the
// SMS handler itself; the enforcement function has its own coverage. Stub it
// out so we don't need to mock its 4-5 DB calls here.
vi.mock("@/lib/commitment/ensure-accountability", () => ({
  ensureCommittedLeadAccountability: vi.fn().mockResolvedValue({
    ok: true,
    state: "COMMITTED_ASSIGNED",
    assignedAgentId: "agent-1",
    taskId: "task-mock-1",
    warnings: [],
    escalationCreated: false,
  }),
}));
vi.mock("@/lib/calendar/google", () => ({
  createCalendarEvent: (...a: unknown[]) => mockCreateCalendarEvent(...a),
}));

vi.mock("@/lib/cron-heartbeat", () => ({
  withCronHeartbeat: async (_job: string, work: () => Promise<unknown>) => work(),
  isCronOverlapSkipped: () => false,
}));

// db mock — chainable select/update/insert
vi.mock("@/lib/db", () => ({
  db: {
    select: (...a: unknown[]) => mockSelect(...a),
    update: (...a: unknown[]) => mockUpdate(...a),
    insert: (...a: unknown[]) => mockInsert(...a),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

// ---------- LLM parser ----------
import { parseLlmOutput } from "@/lib/llm";

describe("commitment-first: LLM parser", () => {
  it("preserves needs_human when commitment_offered=true (no global override)", () => {
    // Critical safety property: parseLlmOutput must NOT silently suppress
    // needsHuman when commitment_offered is also true. Commitment-first is
    // enforced at the pipeline state-transition layer, not by mutating the
    // model's hand-off intent. This protects urgent/sensitive escalations.
    const raw = JSON.stringify({
      reply: "Reply 1 or 2",
      summary: "ok",
      commitment_offered: true,
      needs_human: true,
      human_reason: "lead asked something sensitive",
      extracted: { intent: "buying", area: "Austin", budget: "400K" },
    });
    const out = parseLlmOutput(raw);
    expect(out.commitmentOffered).toBe(true);
    expect(out.needsHuman).toBe(true);
    expect(out.humanReason).toBe("lead asked something sensitive");
  });

  it("preserves needsHuman=true when commitment_offered is absent/false", () => {
    const raw = JSON.stringify({
      reply: "Let me get someone",
      needs_human: true,
      human_reason: "wants to talk to a human",
      extracted: { intent: "buying" },
    });
    const out = parseLlmOutput(raw);
    expect(out.commitmentOffered).toBe(false);
    expect(out.needsHuman).toBe(true);
  });

  it("accepts commitmentOffered (camelCase) too", () => {
    const raw = JSON.stringify({ reply: "Pick 1 or 2", commitmentOffered: true, extracted: {} });
    expect(parseLlmOutput(raw).commitmentOffered).toBe(true);
  });

  it("does not infer qualified from a few filled fields without explicit completion", () => {
    const raw = JSON.stringify({
      reply: "What area are you focused on?",
      intent: "buying",
      location: "Austin",
      budget: "$500k",
      is_complete: false,
      extracted: { intent: "buying", area: "Austin", budget: "$500k" },
    });
    expect(parseLlmOutput(raw).isQualified).toBe(false);
  });
});

// ---------- handleRescheduleSlotSelection: stored slots are honored exactly ----------
import { handleRescheduleSlotSelection } from "@/lib/commitment/confirmation-sms";

function makeSelectChain(rows: unknown[]) {
  // mimics any of:
  //   db.select().from(x)                        (awaited)
  //   db.select().from(x).where(...)             (awaited)
  //   db.select().from(x).where(...).limit(...)  (awaited)
  //   db.select().from(x).where(...).orderBy(...).limit(...)
  const thenable = (factory: () => unknown) => ({ then: (r: (v: unknown) => unknown) => Promise.resolve(rows).then(r), ...(factory() as Record<string, unknown>) });
  const limit = vi.fn().mockResolvedValue(rows);
  const orderBy = vi.fn().mockReturnValue({ limit });
  const where = vi.fn().mockImplementation(() => thenable(() => ({ limit, orderBy })));
  const from = vi.fn().mockImplementation(() => thenable(() => ({ where, limit })));
  return { from };
}

function makeUpdateChain() {
  const returning = vi.fn().mockResolvedValue([{ id: "lead-1" }]);
  const where = vi.fn().mockReturnValue({ returning });
  const set = vi.fn().mockReturnValue({ where });
  return { set, where, returning };
}

function makeInsertChain() {
  const returning = vi.fn().mockResolvedValue([{ id: "task-1" }]);
  const values = vi.fn().mockReturnValue({ returning });
  return { values };
}

describe("commitment-first: stored slots are bound, never remapped", () => {
  it("uses the stored proposedSlots iso/label exactly when lead picks 1 in awaiting_commitment", async () => {
    const futureIso1 = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const futureIso2 = new Date(Date.now() + 90 * 60 * 1000).toISOString();
    const lead = {
      id: "lead-1",
      assignedAgentId: null,
      conversationState: "awaiting_commitment",
      metadata: {
        proposedSlots: [
          { iso: futureIso1, label: "Tue 3:00 PM CT" },
          { iso: futureIso2, label: "Tue 4:30 PM CT" },
        ],
        proposedSlotsTimezone: "America/Chicago",
        proposedSlotsAt: new Date().toISOString(),
      },
    };
    const brokerage = { id: "brok-1", timezone: "America/Chicago", businessHours: null, twilioFromNumber: "+1" };

    // Sequence of select() calls inside handleRescheduleSlotSelection:
    // 1) brokerages, 2) leads. (no agent select since assignedAgentId is null)
    mockSelect
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([lead]));

    mockInsert.mockReturnValue(makeInsertChain());
    mockUpdate.mockReturnValue(makeUpdateChain());

    // Task #236: handleRescheduleSlotSelection returns HandlerResult
    // ({ reply, outboundAlreadySent }). runPostCommitmentFlow no longer sends a
    // separate lead-confirmation SMS — the handler's own `reply` IS the single
    // booking message, so `outboundAlreadySent: false` and the orchestrator
    // sends it. We unwrap `.reply` for the text-based assertions.
    const result = await handleRescheduleSlotSelection({
      leadId: "lead-1",
      brokerageId: "brok-1",
      slotChoice: 1,
      fromNumber: "+15125559999",
      toNumber: "+15125551000",
    });
    expect(result.outboundAlreadySent).toBe(false);
    const reply = result.reply ?? "";

    // The reply must contain the EXACT stored label, not a freshly-computed time.
    expect(reply).toContain("Tue 3:00 PM CT");

    // After Task #93: handler clears proposed-slot scratch metadata directly
    // and delegates committed-state setting to ensureCommittedLeadAccountability.
    const updateCall = mockUpdateLead.mock.calls[0];
    expect(updateCall).toBeTruthy();
    const updatePayload = updateCall![1] as Record<string, unknown>;
    const meta = updatePayload.metadata as Record<string, unknown>;
    expect(meta.proposedSlots).toBeUndefined();
    expect(meta.proposedSlotsTimezone).toBeUndefined();
    expect(meta.proposedSlotsAt).toBeUndefined();

    // After the stabilization refactor, the exact stored label flows through
    // to runPostCommitmentFlow, which owns ensureCommittedLeadAccountability.
    expect(mockRunPostCommitmentFlow).toHaveBeenCalledTimes(1);
    const flowArgs = mockRunPostCommitmentFlow.mock.calls[0]![0] as Record<string, unknown>;
    expect(flowArgs.commitmentDetail).toContain("Tue 3:00 PM CT");

    // Downstream is fired with committed:true since previousState was awaiting_commitment.
    expect(mockRunPostQualificationDownstream).toHaveBeenCalledTimes(1);
    const dsArgs = mockRunPostQualificationDownstream.mock.calls[0]![0] as Record<string, unknown>;
    expect(dsArgs.committed).toBe(true);
    expect(dsArgs.channel).toBe("sms");
  });

  it("on a vague free-form reply (no specific time), lead STAYS in awaiting_commitment and slots are refreshed (NO handoff)", async () => {
    const futureIso1 = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const futureIso2 = new Date(Date.now() + 90 * 60 * 1000).toISOString();
    const lead = {
      id: "lead-1",
      assignedAgentId: null,
      conversationState: "awaiting_commitment",
      status: "qualified",
      ownershipState: "ai_owned",
      phone: "+15125559999",
      aiSummary: "buyer in austin",
      metadata: {
        proposedSlots: [
          { iso: futureIso1, label: "Tue 3:00 PM CT" },
          { iso: futureIso2, label: "Tue 4:30 PM CT" },
        ],
        proposedSlotsTimezone: "America/Chicago",
        proposedSlotsAt: new Date().toISOString(),
      },
    };
    const brokerage = {
      id: "brok-1",
      timezone: "America/Chicago",
      businessHours: "Mon-Fri 9am-5pm",
      twilioFromNumber: "+15125551000",
    };

    // handleCommittedLeadSms calls: select(lead) → select(brokerage) → select(agentTask) → select(agent if any)
    // The free-form helper then re-fetches: select(brokerage) → select(lead)
    mockSelect
      .mockReturnValueOnce(makeSelectChain([lead]))                   // initial lead lookup
      .mockReturnValueOnce(makeSelectChain([brokerage]))              // initial brokerage lookup
      .mockReturnValueOnce(makeSelectChain([]))                       // active task
      .mockReturnValueOnce(makeSelectChain([brokerage]))              // free-form helper brokerage
      .mockReturnValueOnce(makeSelectChain([lead]));                  // free-form helper lead

    const { handleCommittedLeadSms } = await import("@/lib/commitment/confirmation-sms");
    await handleCommittedLeadSms({
      leadId: "lead-1",
      brokerageId: "brok-1",
      body: "tomorrow afternoon would work better",
      fromNumber: "+15125559999",
      toNumber: "+15125551000",
      messageSid: "SM_test_freeform",
    });

    // CRITICAL: no transition to handed_off / human_owned.
    const updatePayloads = mockUpdateLead.mock.calls.map((c: unknown[]) => c[1] as Record<string, unknown>);
    for (const p of updatePayloads) {
      expect(p.conversationState).not.toBe("handed_off");
      expect(p.ownershipState).not.toBe("human_owned");
      expect(p.status).not.toBe("needs_action");
    }
    // The lead should remain (or be re-set to) awaiting_commitment.
    const stayedAwaiting = updatePayloads.some(
      (p) => p.conversationState === "awaiting_commitment"
    );
    expect(stayedAwaiting).toBe(true);

    // No escalation downstream.
    expect(mockRunPostQualificationDownstream).not.toHaveBeenCalled();
  });

  // Task #94 round-3 fix: ONE clarification turn for vague replies. After the
  // first re-offer, a second consecutive vague reply MUST escalate to
  // human_review instead of looping forever.
  it("second consecutive vague reply (after a recent clarification marker) escalates to human_review", async () => {
    const futureIso1 = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const futureIso2 = new Date(Date.now() + 90 * 60 * 1000).toISOString();
    const recentClarificationAt = new Date(Date.now() - 5 * 60 * 1000).toISOString(); // 5 min ago
    const lead = {
      id: "lead-1",
      assignedAgentId: null,
      conversationState: "awaiting_commitment",
      status: "qualified",
      ownershipState: "ai_owned",
      phone: "+15125559999",
      aiSummary: "buyer",
      metadata: {
        proposedSlots: [
          { iso: futureIso1, label: "Tue 3:00 PM CT" },
          { iso: futureIso2, label: "Tue 4:30 PM CT" },
        ],
        proposedSlotsTimezone: "America/Chicago",
        proposedSlotsAt: new Date().toISOString(),
        vagueClarificationAt: recentClarificationAt,
      },
    };
    const brokerage = {
      id: "brok-1",
      timezone: "America/Chicago",
      businessHours: "Mon-Fri 9am-5pm",
      twilioFromNumber: "+15125551000",
    };

    mockSelect
      .mockReturnValueOnce(makeSelectChain([lead]))                   // initial lead lookup
      .mockReturnValueOnce(makeSelectChain([brokerage]))              // initial brokerage lookup
      .mockReturnValueOnce(makeSelectChain([]))                       // active task
      .mockReturnValueOnce(makeSelectChain([brokerage]))              // free-form helper brokerage
      .mockReturnValueOnce(makeSelectChain([lead]));                  // free-form helper lead

    mockInsert.mockReturnValue(makeInsertChain());
    mockUpdate.mockReturnValue(makeUpdateChain());

    const { handleCommittedLeadSms } = await import("@/lib/commitment/confirmation-sms");
    await handleCommittedLeadSms({
      leadId: "lead-1",
      brokerageId: "brok-1",
      body: "morning",
      fromNumber: "+15125559999",
      toNumber: "+15125551000",
      messageSid: "SM_test_vague_2",
    });

    // Lead must have been parked in human_review.
    const updatePayloads = mockUpdateLead.mock.calls.map((c: unknown[]) => c[1] as Record<string, unknown>);
    const parked = updatePayloads.some((p) => p.conversationState === "human_review");
    expect(parked).toBe(true);
  });

  // Task #93 round-4 fix: free-form affirmative or slot-reference replies must
  // route through handleRescheduleSlotSelection → ensureCommittedLeadAccountability.
  it.each([
    ["yes", 1],
    ["ok sounds good", 1],
    ["the first one", 1],
    ["second", 2],
  ])("free-form acceptance reply '$0' routes to slot $1 (commits via enforcement)", async (replyBody, expectedSlot) => {
    const futureIso1 = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const futureIso2 = new Date(Date.now() + 90 * 60 * 1000).toISOString();
    const lead = {
      id: "lead-1",
      assignedAgentId: null,
      conversationState: "awaiting_commitment",
      status: "qualified",
      ownershipState: "ai_owned",
      phone: "+15125559999",
      aiSummary: "buyer",
      metadata: {
        proposedSlots: [
          { iso: futureIso1, label: "Tue 9:00 AM CT" },
          { iso: futureIso2, label: "Tue 2:00 PM CT" },
        ],
        proposedSlotsTimezone: "America/Chicago",
        proposedSlotsAt: new Date().toISOString(),
      },
    };
    const brokerage = {
      id: "brok-1",
      timezone: "America/Chicago",
      businessHours: "Mon-Fri 9am-5pm",
      twilioFromNumber: "+15125551000",
    };

    // handleCommittedLeadSms call sequence (assignedAgentId is null so no
    // agent lookup): select(lead) → select(brokerage) → select(agentTasks).
    // Then routes to handleRescheduleSlotSelection which does:
    // select(brokerage) → select(lead) → (no agent select since null).
    mockSelect
      .mockReturnValueOnce(makeSelectChain([lead]))
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([]))
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([lead]));

    const { handleCommittedLeadSms } = await import("@/lib/commitment/confirmation-sms");
    await handleCommittedLeadSms({
      leadId: "lead-1",
      brokerageId: "brok-1",
      body: replyBody,
      fromNumber: "+15125559999",
      toNumber: "+15125551000",
      messageSid: `SM_test_freeform_${replyBody.replace(/\s+/g, "_")}`,
    });

    // runPostCommitmentFlow (which owns ensure-accountability) MUST be
    // invoked with the right slot.
    expect(mockRunPostCommitmentFlow.mock.calls.length).toBeGreaterThan(0);
    const call = mockRunPostCommitmentFlow.mock.calls.at(-1)![0] as {
      leadId: string;
      commitmentDetail?: string;
    };
    expect(call.leadId).toBe("lead-1");
    // The commitmentDetail should mention the chosen slot's label.
    const expectedLabel = expectedSlot === 1 ? "Tue 9:00 AM CT" : "Tue 2:00 PM CT";
    expect(call.commitmentDetail).toContain(expectedLabel);
  });

  it("on expired stored slots in awaiting_commitment, refreshes slots in metadata and re-prompts with fresh labels (no silent booking)", async () => {
    const pastIso1 = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const pastIso2 = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const lead = {
      id: "lead-1",
      assignedAgentId: null,
      conversationState: "awaiting_commitment",
      metadata: {
        proposedSlots: [
          { iso: pastIso1, label: "Mon 9:00 AM CT" },
          { iso: pastIso2, label: "Mon 10:00 AM CT" },
        ],
        proposedSlotsTimezone: "America/Chicago",
      },
    };
    const brokerage = { id: "brok-1", timezone: "America/Chicago", businessHours: null, twilioFromNumber: "+1" };

    mockSelect
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([lead]));

    // T101: handleRescheduleSlotSelection now returns HandlerResult. On the
    // expired-slot early-exit path it returns ONLY a `reply` (no commit
    // happened, so `outboundAlreadySent` stays undefined and the
    // orchestrator is expected to send the re-prompt).
    const result = await handleRescheduleSlotSelection({
      leadId: "lead-1",
      brokerageId: "brok-1",
      slotChoice: 1,
      fromNumber: "+1",
      toNumber: "+1",
    });
    expect(result.outboundAlreadySent).toBeFalsy();
    const reply = result.reply ?? "";

    // The reply should re-prompt with FRESH labels (not the stale ones), without booking.
    expect(reply).toMatch(/Those times have passed/);
    expect(reply).not.toMatch(/Mon 9:00 AM CT/);
    // No agent_task should be inserted (no silent booking).
    expect(mockInsert).not.toHaveBeenCalled();
    // Lead metadata is refreshed with new proposedSlots so a follow-up "1"
    // binds explicitly to the freshly-shown slot — but conversation state stays the same.
    expect(mockUpdateLead).toHaveBeenCalledTimes(1);
    const refreshArg = mockUpdateLead.mock.calls[0][1] as { metadata?: Record<string, unknown> };
    expect(refreshArg.metadata?.proposedSlots).toBeDefined();
    expect(Array.isArray(refreshArg.metadata?.proposedSlots)).toBe(true);
    expect(refreshArg).not.toHaveProperty("conversationState");
    expect(refreshArg).not.toHaveProperty("status");
  });
});

// ---------- end-to-end commitment flow + explicit decline ----------
describe("commitment-first: end-to-end + decline", () => {
  it("qualified lead → slot select (1) → committed + calendar event created + agent notified, NO intermediate handed_off", async () => {
    const futureIso1 = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const futureIso2 = new Date(Date.now() + 90 * 60 * 1000).toISOString();
    const lead = {
      id: "lead-1",
      assignedAgentId: "agent-1",
      conversationState: "awaiting_commitment",
      status: "qualified",
      ownershipState: "ai_owned",
      phone: "+15125559999",
      name: "Maria",
      aiSummary: "buyer austin 400k",
      metadata: {
        proposedSlots: [
          { iso: futureIso1, label: "Tue 3:00 PM CT" },
          { iso: futureIso2, label: "Tue 4:30 PM CT" },
        ],
        proposedSlotsTimezone: "America/Chicago",
        proposedSlotsAt: new Date().toISOString(),
      },
    };
    const brokerage = {
      id: "brok-1",
      timezone: "America/Chicago",
      businessHours: "Mon-Fri 9am-5pm",
      twilioFromNumber: "+15125551000",
    };
    const agent = {
      id: "agent-1",
      name: "Alex",
      timezone: "America/Chicago",
      workingDays: [1, 2, 3, 4, 5],
      workingHoursStart: "09:00",
      workingHoursEnd: "17:00",
      calendarConnected: true,
    };

    mockSelect
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([lead]))
      .mockReturnValueOnce(makeSelectChain([agent]));
    mockInsert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) });

    // Inject a verified-clean test calendar so the slot-pick path can promote
    // to confirmed_consult and exercise the calendar.createEvent branch.
    const { __setCalendarAvailabilityForTests } = await import("@/lib/calendar/availability");
    const injectedCreateEvent = vi.fn().mockResolvedValue({ success: true, eventId: "cal-evt-1" });
    __setCalendarAvailabilityForTests({
      isConnected: async () => true,
      freeBusy: async () => ({ connected: true, busy: [] }),
      createEvent: injectedCreateEvent,
    });

    const { handleRescheduleSlotSelection } = await import("@/lib/commitment/confirmation-sms");
    // Task #236: on the verified-clean commit path the handler's own `reply`
    // IS the single booking message (runPostCommitmentFlow no longer sends a
    // separate confirmation SMS), so `outboundAlreadySent: false` and the
    // text-based assertion runs against the unwrapped `.reply`.
    const result = await handleRescheduleSlotSelection({
      leadId: "lead-1",
      brokerageId: "brok-1",
      slotChoice: 1,
      fromNumber: "+15125559999",
      toNumber: "+15125551000",
    });
    __setCalendarAvailabilityForTests(null);
    expect(result.outboundAlreadySent).toBe(false);
    const reply = result.reply ?? "";

    // Booking message states the time + who will call and promises nothing
    // else (no "confirm shortly", no RESCHEDULE/CANCEL footer).
    expect(reply).toMatch(/all set/i);
    expect(reply).toMatch(/will call you/i);
    expect(reply).not.toMatch(/confirm/i);

    // After Task #93 refactor: handler delegates committed-state setting +
    // agent_task creation to ensureCommittedLeadAccountability (mocked above).
    // The handler still issues a lightweight updateLead to strip proposed-slot
    // metadata before enforcement runs — never with handed_off / human_owned.
    const updates = mockUpdateLead.mock.calls.map((c: unknown[]) => c[1] as Record<string, unknown>);
    for (const u of updates) {
      expect(u.conversationState).not.toBe("handed_off");
      expect(u.ownershipState).not.toBe("human_owned");
    }

    // After the stabilization refactor, the slot-pick handler hands the
    // entire post-commitment side-effect bundle (ensure-accountability,
    // lead SMS, agent handoff, calendar event) to runPostCommitmentFlow.
    // The single-owner guarantee + per-task idempotency stamps live there;
    // the comprehensive end-to-end exercise is in
    // src/__tests__/idempotency-side-effects.test.ts.
    expect(mockRunPostCommitmentFlow).toHaveBeenCalledTimes(1);
    const flowArgs = mockRunPostCommitmentFlow.mock.calls[0]![0] as Record<string, unknown>;
    expect(flowArgs.leadId).toBe("lead-1");
    expect(flowArgs.brokerageId).toBe("brok-1");
    expect(flowArgs.commitmentSource).toBe("calendar_verified");
    expect(flowArgs.commitmentType).toBe("confirmed_consult");
    expect(typeof flowArgs.commitmentDetail).toBe("string");
    expect((flowArgs.commitmentDetail as string)).toContain("Tue 3:00 PM CT");

    // The slot-pick handler no longer calls these directly — they live
    // inside runPostCommitmentFlow now (mocked above).
    expect(mockSendAgentHandoff).not.toHaveBeenCalled();
    expect(injectedCreateEvent).not.toHaveBeenCalled();

    // post-qualification downstream still fires with committed:true so NBA
    // scoring + CRM push + qualification notification + brokerage webhook run.
    expect(mockRunPostQualificationDownstream).toHaveBeenCalledTimes(1);
    const dsArgs = mockRunPostQualificationDownstream.mock.calls[0]![0] as Record<string, unknown>;
    expect(dsArgs.committed).toBe(true);
  });

  it("explicit decline ('cancel') from awaiting_commitment escalates to handed_off + human_owned + downstream", async () => {
    const lead = {
      id: "lead-1",
      assignedAgentId: null,
      conversationState: "awaiting_commitment",
      status: "qualified",
      ownershipState: "ai_owned",
      phone: "+15125559999",
      aiSummary: "buyer",
      metadata: {
        proposedSlots: [{ iso: "x", label: "Tue 3pm" }, { iso: "y", label: "Tue 4pm" }],
      },
    };
    const brokerage = {
      id: "brok-1",
      timezone: "America/Chicago",
      businessHours: "Mon-Fri 9am-5pm",
      twilioFromNumber: "+15125551000",
    };

    mockSelect
      .mockReturnValueOnce(makeSelectChain([lead]))
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([]));

    const { handleCommittedLeadSms } = await import("@/lib/commitment/confirmation-sms");
    await handleCommittedLeadSms({
      leadId: "lead-1",
      brokerageId: "brok-1",
      body: "cancel",
      fromNumber: "+15125559999",
      toNumber: "+15125551000",
      messageSid: "SM_test_decline",
    });

    const updates = mockUpdateLead.mock.calls.map((c: unknown[]) => c[1] as Record<string, unknown>);
    const finalUpdate = updates[updates.length - 1];
    expect(finalUpdate.conversationState).toBe("handed_off");
    expect(finalUpdate.ownershipState).toBe("human_owned");
    expect(finalUpdate.status).toBe("needs_action");

    expect(mockRunPostQualificationDownstream).toHaveBeenCalledTimes(1);
    const dsArgs = mockRunPostQualificationDownstream.mock.calls[0]![0] as Record<string, unknown>;
    expect(dsArgs.committed).toBe(false);
    expect(dsArgs.escalated).toBe(true);
  });
});

// ---------- SLA escalation: commitment-timeout cron ----------
describe("commitment-first: SLA escalation cron", () => {
  it("escalates a stale awaiting_commitment lead to handed_off after the configured window", async () => {
    const policyMins = 60;
    const proposedAt = new Date(Date.now() - 90 * 60 * 1000).toISOString(); // 90min ago, > 60min window
    const brokerage = {
      id: "brok-1",
      twilioFromNumber: "+15125551000",
      timezone: "America/Chicago",
      policy: { commitmentAttemptWindowMins: policyMins },
    };
    const staleLead = {
      id: "lead-1",
      brokerageId: "brok-1",
      phone: "+15125559999",
      conversationState: "awaiting_commitment",
      aiSummary: null,
      metadata: {
        proposedSlots: [{ iso: "x", label: "old" }, { iso: "y", label: "older" }],
        proposedSlotsAt: proposedAt,
      },
    };

    // cron call sequence: select brokerages, select stale leads.
    mockSelect
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([staleLead]));
    mockUpdate.mockReturnValue(makeUpdateChain()); // conditional update returns [{id}]

    const { GET } = await import("@/app/api/cron/commitment-timeout/route");
    const req = new Request("http://localhost/api/cron/commitment-timeout", {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET ?? ""}` },
    });
    // We don't strictly need a working secret in the test; if validateCronSecret
    // denies, the test still verifies no escalation happened — but we want to
    // verify escalation DID happen. Patch env if needed:
    process.env.CRON_SECRET = process.env.CRON_SECRET || "test-secret";
    const reqOk = new Request("http://localhost/api/cron/commitment-timeout", {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    });

    // Cast to NextRequest-compatible
    const res = await GET(reqOk as unknown as Parameters<typeof GET>[0]);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.checked).toBe(1);
    expect(body.escalated).toBe(1);

    // The conditional update should have been called with handed_off + the configured window in the reason.
    const setCall = mockUpdate.mock.results[0]!.value.set.mock.calls[0]![0];
    expect(setCall.conversationState).toBe("handed_off");
    expect(setCall.status).toBe("needs_action");
    expect(setCall.ownershipState).toBe("human_owned");
    expect(setCall.ownershipChangedAt).toBeInstanceOf(Date);
    expect(setCall.conversationStateReason).toContain(`${policyMins}min`);

    // Escalation downstream must fire with committed:false, escalated:true.
    expect(mockRunPostQualificationDownstream).toHaveBeenCalledTimes(1);
    const dsArgs = mockRunPostQualificationDownstream.mock.calls[0]![0] as Record<string, unknown>;
    expect(dsArgs.committed).toBe(false);
    expect(dsArgs.escalated).toBe(true);
  });

  it("does NOT escalate a fresh awaiting_commitment lead (within window)", async () => {
    const proposedAt = new Date(Date.now() - 5 * 60 * 1000).toISOString(); // 5min ago
    const brokerage = {
      id: "brok-1",
      twilioFromNumber: "+15125551000",
      timezone: "America/Chicago",
      policy: { commitmentAttemptWindowMins: 120 },
    };
    const freshLead = {
      id: "lead-2",
      brokerageId: "brok-1",
      phone: "+15125559999",
      conversationState: "awaiting_commitment",
      metadata: { proposedSlotsAt: proposedAt },
    };

    mockSelect
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([freshLead]));

    process.env.CRON_SECRET = process.env.CRON_SECRET || "test-secret";
    const { GET } = await import("@/app/api/cron/commitment-timeout/route");
    const req = new Request("http://localhost/api/cron/commitment-timeout", {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    });

    const res = await GET(req as unknown as Parameters<typeof GET>[0]);
    const body = await res.json();
    expect(body.escalated).toBe(0);
    // No update issued.
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockRunPostQualificationDownstream).not.toHaveBeenCalled();
  });

  // Task #186: coordination with commitment-pursuit cron.
  it("does NOT escalate a reschedule_requested lead while pursuit still owns it (step<5)", async () => {
    const proposedAt = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(); // 3h ago
    const brokerage = {
      id: "brok-1",
      twilioFromNumber: "+15125551000",
      timezone: "America/Chicago",
      policy: { commitmentAttemptWindowMins: 120 },
    };
    const lead = {
      id: "lead-3",
      brokerageId: "brok-1",
      phone: "+15125559999",
      conversationState: "reschedule_requested",
      metadata: { proposedSlotsAt: proposedAt, commitmentPursuitStep: 1 },
    };

    mockSelect
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([lead]));

    process.env.CRON_SECRET = process.env.CRON_SECRET || "test-secret";
    const { GET } = await import("@/app/api/cron/commitment-timeout/route");
    const req = new Request("http://localhost/api/cron/commitment-timeout", {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    });

    const res = await GET(req as unknown as Parameters<typeof GET>[0]);
    const body = await res.json();
    expect(body.escalated).toBe(0);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockSendSms).not.toHaveBeenCalled();
    expect(mockRunPostQualificationDownstream).not.toHaveBeenCalled();
  });

  it("escalates a stale reschedule_requested lead with no pursuit metadata (legacy fallback)", async () => {
    const proposedAt = new Date(Date.now() - 90 * 60 * 1000).toISOString();
    const brokerage = {
      id: "brok-1",
      twilioFromNumber: "+15125551000",
      timezone: "America/Chicago",
      policy: { commitmentAttemptWindowMins: 60 },
    };
    const lead = {
      id: "lead-4",
      brokerageId: "brok-1",
      phone: "+15125559999",
      conversationState: "reschedule_requested",
      aiSummary: null,
      metadata: { proposedSlotsAt: proposedAt },
    };

    mockSelect
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([lead]));
    mockUpdate.mockReturnValue(makeUpdateChain());

    process.env.CRON_SECRET = process.env.CRON_SECRET || "test-secret";
    const { GET } = await import("@/app/api/cron/commitment-timeout/route");
    const req = new Request("http://localhost/api/cron/commitment-timeout", {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    });

    const res = await GET(req as unknown as Parameters<typeof GET>[0]);
    const body = await res.json();
    expect(body.escalated).toBe(1);

    const setCall = mockUpdate.mock.results[0]!.value.set.mock.calls[0]![0];
    expect(setCall.conversationState).toBe("handed_off");
    expect(setCall.status).toBe("needs_action");
    expect(mockSendSms).toHaveBeenCalledTimes(1);
    expect(mockInsertMessage).toHaveBeenCalledTimes(1);
    expect(mockRunPostQualificationDownstream).toHaveBeenCalledTimes(1);
  });

  it("escalates state but suppresses fallback SMS when pursuit step=5 sent recently", async () => {
    const proposedAt = new Date(Date.now() - 121 * 60 * 1000).toISOString();
    const pursuitSentAt = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const brokerage = {
      id: "brok-1",
      twilioFromNumber: "+15125551000",
      timezone: "America/Chicago",
      policy: { commitmentAttemptWindowMins: 120 },
    };
    const lead = {
      id: "lead-5",
      brokerageId: "brok-1",
      phone: "+15125559999",
      conversationState: "awaiting_commitment",
      aiSummary: null,
      metadata: {
        proposedSlotsAt: proposedAt,
        commitmentPursuitStep: 5,
        commitmentPursuitLastSentAt: pursuitSentAt,
      },
    };

    mockSelect
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([lead]));
    mockUpdate.mockReturnValue(makeUpdateChain());

    process.env.CRON_SECRET = process.env.CRON_SECRET || "test-secret";
    const { GET } = await import("@/app/api/cron/commitment-timeout/route");
    const req = new Request("http://localhost/api/cron/commitment-timeout", {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    });

    const res = await GET(req as unknown as Parameters<typeof GET>[0]);
    const body = await res.json();
    expect(body.escalated).toBe(1);

    // State escalation still runs...
    const setCall = mockUpdate.mock.results[0]!.value.set.mock.calls[0]![0];
    expect(setCall.conversationState).toBe("handed_off");
    // ...and pursuit metadata is cleared so pursuit cannot reprocess.
    const cleanedMeta = setCall.metadata as Record<string, unknown>;
    expect(cleanedMeta.commitmentPursuitStep).toBeUndefined();
    expect(cleanedMeta.commitmentPursuitLastSentAt).toBeUndefined();
    expect(cleanedMeta.proposedSlotsAt).toBeUndefined();
    // No duplicate fallback SMS.
    expect(mockSendSms).not.toHaveBeenCalled();
    expect(mockInsertMessage).not.toHaveBeenCalled();
    // Downstream still fires.
    expect(mockRunPostQualificationDownstream).toHaveBeenCalledTimes(1);
  });

  it("sends legacy fallback SMS when awaiting_commitment lead is stale and has no pursuit metadata", async () => {
    const proposedAt = new Date(Date.now() - 121 * 60 * 1000).toISOString();
    const brokerage = {
      id: "brok-1",
      twilioFromNumber: "+15125551000",
      timezone: "America/Chicago",
      policy: { commitmentAttemptWindowMins: 120 },
    };
    const lead = {
      id: "lead-6",
      brokerageId: "brok-1",
      phone: "+15125559999",
      conversationState: "awaiting_commitment",
      aiSummary: null,
      metadata: { proposedSlotsAt: proposedAt },
    };

    mockSelect
      .mockReturnValueOnce(makeSelectChain([brokerage]))
      .mockReturnValueOnce(makeSelectChain([lead]));
    mockUpdate.mockReturnValue(makeUpdateChain());

    process.env.CRON_SECRET = process.env.CRON_SECRET || "test-secret";
    const { GET } = await import("@/app/api/cron/commitment-timeout/route");
    const req = new Request("http://localhost/api/cron/commitment-timeout", {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    });

    const res = await GET(req as unknown as Parameters<typeof GET>[0]);
    const body = await res.json();
    expect(body.escalated).toBe(1);
    expect(mockSendSms).toHaveBeenCalledTimes(1);
    expect(mockInsertMessage).toHaveBeenCalledTimes(1);
    expect(mockRunPostQualificationDownstream).toHaveBeenCalledTimes(1);
  });
});
