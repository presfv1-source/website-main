import { describe, it, expect, vi, beforeEach } from "vitest";

// Task #93 round-7: claim vs manual mode + claim-timeout convergence.

const mockSelect = vi.fn();
const mockUpdate = vi.fn();
const mockInsert = vi.fn();
const mockRouteLead = vi.fn();
const mockRecordLeadEvent = vi.fn().mockResolvedValue(undefined);

vi.mock("@/lib/db", () => ({
  db: {
    select: (...a: unknown[]) => mockSelect(...a),
    update: (...a: unknown[]) => mockUpdate(...a),
    insert: (...a: unknown[]) => mockInsert(...a),
  },
}));

vi.mock("@/lib/pipeline/routing", () => ({
  routeLead: (...a: unknown[]) => mockRouteLead(...a),
}));

vi.mock("@/lib/events/lead-events", () => ({
  recordLeadEvent: (...a: unknown[]) => mockRecordLeadEvent(...a),
}));

vi.mock("@/lib/notifications/owner", () => ({
  notifyOwnerOfUnassignedCommitment: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/calendar/google", () => ({
  createCalendarEvent: vi.fn().mockResolvedValue({ success: false }),
}));

function makeChain(returnValue: unknown[]) {
  // A drizzle-like chain that resolves to `returnValue` whether the caller
  // awaits it directly or terminates with .limit() / .returning() / .where().
  const chain: Record<string, unknown> = {};
  const passthrough = vi.fn().mockReturnValue(chain);
  chain.from = passthrough;
  chain.where = passthrough;
  chain.orderBy = passthrough;
  chain.innerJoin = passthrough;
  chain.leftJoin = passthrough;
  chain.groupBy = passthrough;
  chain.limit = vi.fn().mockResolvedValue(returnValue);
  chain.then = (resolve: (v: unknown) => void) => resolve(returnValue);
  chain.values = vi.fn().mockReturnValue(chain);
  chain.returning = vi.fn().mockResolvedValue(returnValue);
  chain.set = vi.fn().mockReturnValue(chain);
  return chain;
}

const lead = {
  id: "lead-1",
  brokerageId: "brok-1",
  status: "qualified",
  conversationState: "awaiting_commitment",
  ownershipState: "ai_owned",
  assignedAgentId: null,
  assignedAt: null,
  autoAssigned: false,
  appointmentBookedAt: null,
  metadata: {},
  optedOut: false,
};

const baseUpdates: Array<{ table: unknown; setArg?: Record<string, unknown> }> = [];

beforeEach(() => {
  vi.clearAllMocks();
  baseUpdates.length = 0;

  // Default: any unmocked select returns an empty chain.
  mockSelect.mockImplementation(() => makeChain([]));

  // db.update() returns a chain where .set(args).where(...) records and resolves.
  mockUpdate.mockImplementation((table) => {
    const chain: Record<string, unknown> = {};
    chain.set = (setArg: Record<string, unknown>) => {
      baseUpdates.push({ table, setArg });
      const where = vi.fn().mockResolvedValue(undefined);
      return { where };
    };
    return chain;
  });

  // db.insert returns chain with values().returning().
  mockInsert.mockImplementation(() => {
    const chain: Record<string, unknown> = {};
    chain.values = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: "task-new-1" }]),
    });
    return chain;
  });
});

describe("ensureCommittedLeadAccountability — claim vs manual routing", () => {
  it("claim-mode brokerage (broker-only + claimTimeoutMinutes > 0) creates CLAIM_REQUIRED task and stamps claimSentAt so claim-timeout cron picks it up", async () => {
    const brokerage = {
      id: "brok-1",
      timezone: "America/Chicago",
      businessHours: "Mon-Fri 9am-5pm",
      routingMode: "broker-only",
      claimTimeoutMinutes: 10,
    };

    mockSelect
      .mockReturnValueOnce(makeChain([lead]))         // lead lookup
      .mockReturnValueOnce(makeChain([brokerage]))    // brokerage lookup
      .mockReturnValueOnce(makeChain([]))             // active tasks (none)
      .mockReturnValueOnce(makeChain([]));            // dupe scan

    const { ensureCommittedLeadAccountability } = await import(
      "@/lib/commitment/ensure-accountability"
    );
    const result = await ensureCommittedLeadAccountability({
      leadId: "lead-1",
      brokerageId: "brok-1",
      commitmentDetail: "Tomorrow at 2pm",
      commitmentSource: "sms",
      deadlineHint: new Date(Date.now() + 60 * 60 * 1000),
    });

    expect(result.ok).toBe(true);
    expect(result.state).toBe("COMMITTED_UNASSIGNED");
    expect(result.assignedAgentId).toBeNull();

    // Routing was NOT attempted in claim mode.
    expect(mockRouteLead).not.toHaveBeenCalled();

    // Inserted agent_task is claim_required.
    const inserts = mockInsert.mock.calls.map((c) => c[0]);
    expect(inserts.length).toBe(1);
    const taskValuesArg = mockInsert.mock.results[0].value.values.mock.calls[0][0];
    expect(taskValuesArg.taskType).toBe("claim_required");
    expect(taskValuesArg.agentId).toBeNull();

    // Lead update wrote claimSentAt + commitmentDetail metadata.
    const leadUpdate = baseUpdates.find(
      (u) => u.setArg && (u.setArg.metadata as Record<string, unknown>)?.commitmentDetail,
    );
    expect(leadUpdate).toBeTruthy();
    const meta = leadUpdate!.setArg!.metadata as Record<string, unknown>;
    expect(meta.claimSentAt).toBeDefined();
    expect(typeof meta.claimSentAt).toBe("string");
    expect(meta.claimSource).toBe("ensure_accountability");
    expect(leadUpdate!.setArg!.needsActionReason).toBe("no_assigned_agent");
  });

  it("manual-mode brokerage (broker-only + claimTimeoutMinutes == 0) creates ASSIGNMENT_REQUIRED task and does NOT stamp claimSentAt", async () => {
    const brokerage = {
      id: "brok-1",
      timezone: "America/Chicago",
      businessHours: "Mon-Fri 9am-5pm",
      routingMode: "broker-only",
      claimTimeoutMinutes: 0,
    };

    mockSelect
      .mockReturnValueOnce(makeChain([lead]))
      .mockReturnValueOnce(makeChain([brokerage]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain([]));

    const { ensureCommittedLeadAccountability } = await import(
      "@/lib/commitment/ensure-accountability"
    );
    const result = await ensureCommittedLeadAccountability({
      leadId: "lead-1",
      brokerageId: "brok-1",
      commitmentDetail: "Tomorrow at 2pm",
      commitmentSource: "sms",
      deadlineHint: new Date(Date.now() + 60 * 60 * 1000),
    });

    expect(result.ok).toBe(true);
    expect(result.state).toBe("COMMITTED_UNASSIGNED");

    // Manual mode never invokes the auto-router.
    expect(mockRouteLead).not.toHaveBeenCalled();

    // Inserted task is assignment_required (broker-owned), NOT claim_required.
    const taskValuesArg = mockInsert.mock.results[0].value.values.mock.calls[0][0];
    expect(taskValuesArg.taskType).toBe("assignment_required");
    expect(taskValuesArg.agentId).toBeNull();

    // No claim window opened — manual brokers assign directly.
    const leadUpdate = baseUpdates.find(
      (u) => u.setArg && (u.setArg.metadata as Record<string, unknown>)?.commitmentDetail,
    );
    expect(leadUpdate).toBeTruthy();
    const meta = leadUpdate!.setArg!.metadata as Record<string, unknown>;
    expect(meta.claimSentAt).toBeUndefined();
    expect(meta.claimSource).toBeUndefined();
  });

  it("normal-mode routing failure falls back to ASSIGNMENT_REQUIRED (not claim_required)", async () => {
    const brokerage = {
      id: "brok-1",
      timezone: "America/Chicago",
      businessHours: "Mon-Fri 9am-5pm",
      routingMode: "round-robin",
      claimTimeoutMinutes: 0,
    };

    mockSelect
      .mockReturnValueOnce(makeChain([lead]))
      .mockReturnValueOnce(makeChain([brokerage]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain([]));

    // Routing fails to find an agent.
    mockRouteLead.mockResolvedValueOnce({ agentId: null, mode: "round-robin" });

    const { ensureCommittedLeadAccountability } = await import(
      "@/lib/commitment/ensure-accountability"
    );
    const result = await ensureCommittedLeadAccountability({
      leadId: "lead-1",
      brokerageId: "brok-1",
      commitmentDetail: "Tomorrow at 2pm",
      commitmentSource: "sms",
      deadlineHint: new Date(Date.now() + 60 * 60 * 1000),
    });

    expect(result.ok).toBe(true);
    expect(result.state).toBe("COMMITTED_UNASSIGNED");
    expect(result.warnings).toContain("routing_no_agent");

    // Routing was attempted exactly once.
    expect(mockRouteLead).toHaveBeenCalledTimes(1);

    // Task is assignment_required (broker takes ownership), not claim_required.
    const taskValuesArg = mockInsert.mock.results[0].value.values.mock.calls[0][0];
    expect(taskValuesArg.taskType).toBe("assignment_required");

    // No claimSentAt stamped — only claim mode opens claim windows.
    const leadUpdate = baseUpdates.find(
      (u) => u.setArg && (u.setArg.metadata as Record<string, unknown>)?.commitmentDetail,
    );
    const meta = leadUpdate!.setArg!.metadata as Record<string, unknown>;
    expect(meta.claimSentAt).toBeUndefined();
  });
});
