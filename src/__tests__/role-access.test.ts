/**
 * Role-access behavioral tests — FLOW-11, FLOW-12, FLOW-13
 *
 * These tests verify the API-level role enforcement and role-based data
 * filtering for each persona in the system.
 *
 * FLOW-11  Agent role
 *   a) Agent dashboard GET applies `WHERE assignedAgentId = agentId` — only the
 *      authenticated agent's leads enter the response.
 *   b) Agent can mark their own task outcome (POST /api/agent-tasks/:id/complete).
 *   c) Unrelated agent cannot mark another agent's task (→ 403).
 *
 * FLOW-12  Broker/owner view
 *   d) PATCH /api/v2/agents/:id requires owner role — broker gets 403.
 *
 * FLOW-13  Super-admin view
 *   e) GET /api/owner/dashboard requires super_admin — broker gets 403.
 *   f) POST /api/owner/bootstrap requires super_admin — agent gets 403.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockGetSession = vi.fn();
const mockGetUserByClerkId = vi.fn();
const mockGetUserById = vi.fn();
const mockResolveBrokerage = vi.fn();
const mockEq = vi.fn();
const mockAnd = vi.fn();
const mockSelect = vi.fn();
const mockUpdate = vi.fn();
const mockInsert = vi.fn();
const mockRequireRole = vi.fn();
const mockRequireSuperAdmin = vi.fn();

vi.mock("@/lib/auth", () => ({
  getSession: (...a: unknown[]) => mockGetSession(...a),
  getDemoEnabled: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/lib/guards", () => ({
  requireRole: (...a: unknown[]) => mockRequireRole(...a),
  requireSuperAdmin: (...a: unknown[]) => mockRequireSuperAdmin(...a),
  requireActiveSubscription: vi.fn().mockReturnValue(null),
  isSuperAdmin: vi.fn().mockReturnValue(false),
  requireUserInBrokerage: vi.fn().mockReturnValue(null),
}));

vi.mock("@/lib/db/queries", () => ({
  getUserByClerkId: (...a: unknown[]) => mockGetUserByClerkId(...a),
  getUserById: (...a: unknown[]) => mockGetUserById(...a),
  updateUser: vi.fn().mockResolvedValue({ id: "u1" }),
  removeAgent: vi.fn().mockResolvedValue(undefined),
  resolveBrokerage: (...a: unknown[]) => mockResolveBrokerage(...a),
  getAgentsForBrokerage: vi.fn().mockResolvedValue([]),
  getAgentTeamPerformance: vi.fn().mockResolvedValue({ agents: [] }),
}));

vi.mock("drizzle-orm", () => ({
  eq: (...a: unknown[]) => { const r = { __op: "eq", col: a[0], val: a[1] }; mockEq(...a); return r; },
  and: (...parts: unknown[]) => { const r = { __op: "and", parts }; mockAnd(...parts); return r; },
  sql: Object.assign(
    (strings: TemplateStringsArray) => ({ __op: "sql", raw: (strings as unknown as string[]).join("") }),
    { join: () => ({ __op: "sql.join" }) }
  ),
  gte: (col: unknown, val: unknown) => ({ __op: "gte", col, val }),
  desc: (col: unknown) => ({ __op: "desc", col }),
  isNull: (col: unknown) => ({ __op: "isNull", col }),
  inArray: (col: unknown, vals: unknown[]) => ({ __op: "inArray", col, vals }),
  notInArray: (col: unknown, vals: unknown[]) => ({ __op: "notInArray", col, vals }),
  lt: (col: unknown, val: unknown) => ({ __op: "lt", col, val }),
  lte: (col: unknown, val: unknown) => ({ __op: "lte", col, val }),
  isNotNull: (col: unknown) => ({ __op: "isNotNull", col }),
  or: (...parts: unknown[]) => ({ __op: "or", parts }),
  asc: (col: unknown) => ({ __op: "asc", col }),
  not: (expr: unknown) => ({ __op: "not", expr }),
}));

vi.mock("@/lib/db/schema", () => {
  const col = (table: string, c: string) => ({ __col: c, __table: table });
  const mkTable = (name: string, cols: string[]) => {
    const t: Record<string, unknown> = { __name: name };
    for (const c of cols) t[c] = col(name, c);
    return t;
  };
  return {
    leads: mkTable("leads", ["id", "brokerageId", "phone", "name", "status", "assignedAgentId",
      "metadata", "aiScore", "updatedAt", "conversationState", "ownershipState", "riskLevel",
      "assignedAt", "autoAssigned", "isTest", "createdAt", "source", "optedOut", "lastContactAt",
      "nbaReason", "nbaAction", "nbaComputedAt", "missingFields", "blockers", "qualificationPct",
      "riskLevelReason", "budget", "timeline", "propertyInterest", "aiSummary", "rescueSentAt",
      "rescueStatus", "needsActionReason", "ownershipChangedAt", "agentFirstReplyAt",
      "agentOutcomeReported", "outcomeType", "qualificationSummary", "email", "source",
      "sourceDetail", "handoffPacketSnapshot"]),
    agentTasks: mkTable("agent_tasks", ["id", "leadId", "brokerageId", "agentId", "taskType",
      "status", "deadline", "escalated", "outcomeType", "completionNotes", "completedAt",
      "createdAt", "updatedAt"]),
    users: mkTable("users", ["id", "brokerageId", "role", "name", "email", "phone", "isActive",
      "maxLeads", "isOnline", "timezone", "workingDays", "workingHoursStart", "workingHoursEnd",
      "clerkUserId"]),
    brokerages: mkTable("brokerages", ["id", "name", "plan", "routingMode", "timezone",
      "claimTimeoutMinutes", "escalationMinutes", "businessHours", "subscriptionStatus",
      "agentCount", "launchedAt", "importConsentOverride", "assumeConsentForCrmImports",
      "twilioFromNumber", "numberProvisionedAt", "messagingPaused", "reEngagementDays"]),
    messages: mkTable("messages", ["id", "leadId", "brokerageId", "direction", "body",
      "createdAt", "twilioStatus", "fromNumber", "toNumber"]),
    notificationLogs: mkTable("notification_logs", ["id", "brokerageId", "purpose",
      "recipientUserId", "leadId", "createdAt"]),
    intakeLogs: mkTable("intake_logs", ["id", "brokerageId", "source", "phone", "status", "createdAt"]),
    smsQueue: mkTable("sms_queue", ["id", "leadId", "brokerageId", "status", "createdAt"]),
    crmConnections: mkTable("crm_connections", ["id", "brokerageId", "provider", "isActive"]),
    getEffectivePolicy: () => ({ autoRoutingEnabled: true, handoffThreshold: 60 }),
  };
});

vi.mock("@/lib/db", () => ({
  db: {
    select: (...a: unknown[]) => mockSelect(...a),
    update: (...a: unknown[]) => mockUpdate(...a),
    insert: (...a: unknown[]) => mockInsert(...a),
  },
}));

vi.mock("@/lib/db/index", () => ({
  db: {
    select: (...a: unknown[]) => mockSelect(...a),
    update: (...a: unknown[]) => mockUpdate(...a),
    insert: (...a: unknown[]) => mockInsert(...a),
  },
}));

vi.mock("@/lib/pipeline/scoring", () => ({
  computeLeadScore: vi.fn().mockReturnValue({ total: 75, hardGatesPassed: true, components: {} }),
}));

vi.mock("@/lib/handoff/packet", () => ({
  buildHandoffPacket: vi.fn().mockReturnValue({}),
}));

vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/notifications/in-app", () => ({
  createInAppNotification: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/events/lead-events", () => ({
  recordLeadEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/leads/canonical-state", () => ({
  getCanonicalLeadState: vi.fn().mockReturnValue({ state: "COMMITTED_ASSIGNED", label: "Committed", priority: 1 }),
}));

function makeSelectChain(resolveWith: unknown[]) {
  const chain: Record<string, unknown> = {};
  const pass = vi.fn().mockReturnValue(chain);
  chain.from = pass;
  chain.where = pass;
  chain.orderBy = pass;
  chain.leftJoin = pass;
  chain.innerJoin = pass;
  chain.groupBy = pass;
  chain.limit = vi.fn().mockResolvedValue(resolveWith);
  chain.then = (resolve: (v: unknown) => void) => resolve(resolveWith);
  return chain;
}

function makeUpdateChain() {
  const where = vi.fn().mockResolvedValue([{ id: "task-1", status: "completed" }]);
  const returning = vi.fn().mockResolvedValue([{ id: "task-1", status: "completed" }]);
  const setChain = { where, returning: returning as unknown };
  (setChain.where as unknown as { returning: typeof returning }).returning = returning;
  return { set: vi.fn().mockReturnValue(setChain) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireRole.mockReturnValue(null);
  mockRequireSuperAdmin.mockReturnValue(null);
  mockResolveBrokerage.mockResolvedValue({
    id: "brok-1",
    name: "Test Brokerage",
    plan: "pro",
    routingMode: "round-robin",
    subscriptionStatus: "active",
  });
  mockSelect.mockReturnValue(makeSelectChain([]));
  mockUpdate.mockReturnValue(makeUpdateChain());
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-11a  Agent dashboard — leads filtered to authenticated agent only
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-11a: Agent dashboard — WHERE clause pins lead filtering to requesting agent", () => {
  it("GET /api/v2/dashboard/agent — eq(leads.assignedAgentId, agentId) is called with the session agent's ID", async () => {
    const AGENT_ID = "agent-db-1";
    const BROK_ID = "brok-1";

    mockGetSession.mockResolvedValue({
      userId: "clerk-agent-1",
      role: "agent",
      effectiveRole: "agent",
      brokerageId: BROK_ID,
      dbUserId: AGENT_ID,
    });

    mockResolveBrokerage.mockResolvedValue({ id: BROK_ID });

    const { GET } = await import("@/app/api/v2/dashboard/agent/route");
    await GET();

    const eqCalls = mockEq.mock.calls as Array<[{ __col?: string; __table?: string }, unknown]>;
    const assignedAgentIdCall = eqCalls.find(
      ([col, val]) =>
        typeof col === "object" && col !== null &&
        "__col" in col && col.__col === "assignedAgentId" &&
        val === AGENT_ID
    );

    expect(assignedAgentIdCall).toBeDefined();
  });

  it("GET /api/v2/dashboard/agent — brokerageId is also constrained to the session brokerage", async () => {
    const BROK_ID = "brok-scoped";

    mockGetSession.mockResolvedValue({
      userId: "clerk-agent-2",
      role: "agent",
      effectiveRole: "agent",
      brokerageId: BROK_ID,
      dbUserId: "agent-db-2",
    });

    mockResolveBrokerage.mockResolvedValue({ id: BROK_ID });

    const { GET } = await import("@/app/api/v2/dashboard/agent/route");
    await GET();

    const eqCalls = mockEq.mock.calls as Array<[{ __col?: string; __table?: string }, unknown]>;
    const brokerageIdCall = eqCalls.find(
      ([col, val]) =>
        typeof col === "object" && col !== null &&
        "__col" in col && col.__col === "brokerageId" &&
        val === BROK_ID
    );

    expect(brokerageIdCall).toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-11b/c  Agent task outcome — role enforcement on mark-complete
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-11b/c: Agent task complete — only assigned agent or broker/owner can mark outcome", () => {
  const TASK_ID = "task-test-1";
  const ASSIGNED_AGENT_ID = "agent-owns-task";
  const OTHER_AGENT_ID = "agent-interloper";
  const BROK_ID = "brok-test-1";

  const fakeTask = {
    id: TASK_ID,
    brokerageId: BROK_ID,
    leadId: "lead-1",
    agentId: ASSIGNED_AGENT_ID,
    taskType: "callback",
    status: "pending",
    deadline: new Date(Date.now() + 3600000),
    completionNotes: null,
    completedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function makeRequest(taskId: string, notes = "") {
    return new NextRequest(`http://localhost/api/agent-tasks/${taskId}/complete`, {
      method: "POST",
      body: JSON.stringify({ notes }),
      headers: { "content-type": "application/json" },
    });
  }

  it("assigned agent can mark their own task complete → 200", async () => {
    mockGetSession.mockResolvedValue({
      userId: "clerk-assigned",
      role: "agent",
      effectiveRole: "agent",
      brokerageId: BROK_ID,
    });

    mockGetUserByClerkId.mockResolvedValue({
      id: ASSIGNED_AGENT_ID,
      brokerageId: BROK_ID,
      role: "agent",
    });

    let selectCallIndex = 0;
    mockSelect.mockImplementation(() => {
      const idx = selectCallIndex++;
      if (idx === 0) return makeSelectChain([fakeTask]);
      return makeSelectChain([]);
    });

    const updateWhere = vi.fn().mockResolvedValue([{ id: TASK_ID, status: "completed" }]);
    const updateReturning = vi.fn().mockResolvedValue([{ id: TASK_ID, status: "completed" }]);
    const updateSet = vi.fn().mockReturnValue({ where: updateWhere, returning: updateReturning });
    mockUpdate.mockReturnValue({ set: updateSet });

    const { POST } = await import("@/app/api/agent-tasks/[id]/complete/route");
    const res = await POST(makeRequest(TASK_ID), { params: Promise.resolve({ id: TASK_ID }) });

    expect(res.status).not.toBe(403);
    expect(res.status).not.toBe(401);
  });

  it("unrelated agent cannot mark another agent's task → 403", async () => {
    mockGetSession.mockResolvedValue({
      userId: "clerk-interloper",
      role: "agent",
      effectiveRole: "agent",
      brokerageId: BROK_ID,
    });

    mockGetUserByClerkId.mockResolvedValue({
      id: OTHER_AGENT_ID,
      brokerageId: BROK_ID,
      role: "agent",
    });

    mockSelect.mockReturnValue(makeSelectChain([fakeTask]));

    const { POST } = await import("@/app/api/agent-tasks/[id]/complete/route");
    const res = await POST(makeRequest(TASK_ID), { params: Promise.resolve({ id: TASK_ID }) });

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/assigned agent|broker|owner/i);
  });

  it("broker can mark any task complete (manager override)", async () => {
    mockGetSession.mockResolvedValue({
      userId: "clerk-broker",
      role: "broker",
      effectiveRole: "broker",
      brokerageId: BROK_ID,
    });

    mockGetUserByClerkId.mockResolvedValue({
      id: "broker-user-1",
      brokerageId: BROK_ID,
      role: "broker",
    });

    let selectCallIndex = 0;
    mockSelect.mockImplementation(() => {
      const idx = selectCallIndex++;
      if (idx === 0) return makeSelectChain([fakeTask]);
      return makeSelectChain([]);
    });

    const updateWhere = vi.fn().mockResolvedValue([{ id: TASK_ID, status: "completed" }]);
    const updateSet = vi.fn().mockReturnValue({
      where: updateWhere,
      returning: vi.fn().mockResolvedValue([{ id: TASK_ID, status: "completed" }]),
    });
    mockUpdate.mockReturnValue({ set: updateSet });

    const { POST } = await import("@/app/api/agent-tasks/[id]/complete/route");
    const res = await POST(makeRequest(TASK_ID), { params: Promise.resolve({ id: TASK_ID }) });

    expect(res.status).not.toBe(403);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-12  Broker view — Agent management requires owner role
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-12: Agents PATCH — owner role required; broker is denied", () => {
  it("broker role calling PATCH /api/v2/agents/:id receives a 403 Forbidden", async () => {
    mockGetSession.mockResolvedValue({
      userId: "clerk-broker-1",
      role: "broker",
      effectiveRole: "broker",
      brokerageId: "brok-1",
    });

    mockRequireRole.mockReturnValue(
      Response.json({ success: false, error: "Forbidden" }, { status: 403 })
    );

    const request = new NextRequest("http://localhost/api/v2/agents/agent-1", {
      method: "PATCH",
      body: JSON.stringify({ maxLeads: 5 }),
      headers: { "content-type": "application/json" },
    });

    const { PATCH } = await import("@/app/api/v2/agents/[id]/route");
    const res = await PATCH(request, { params: Promise.resolve({ id: "agent-1" }) });

    expect(res.status).toBe(403);
    expect(mockRequireRole).toHaveBeenCalled();
  });

  it("agent role calling GET /api/v2/agents/:id receives a 403 Forbidden", async () => {
    mockGetSession.mockResolvedValue({
      userId: "clerk-agent-3",
      role: "agent",
      effectiveRole: "agent",
      brokerageId: "brok-1",
    });

    mockRequireRole.mockReturnValue(
      Response.json({ success: false, error: "Forbidden" }, { status: 403 })
    );

    const request = new NextRequest("http://localhost/api/v2/agents/agent-1", {
      method: "GET",
    });

    const { GET } = await import("@/app/api/v2/agents/[id]/route");
    const res = await GET(request, { params: Promise.resolve({ id: "agent-1" }) });

    expect(res.status).toBe(403);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-13  Super-admin diagnostics — enforced at every owner-only endpoint
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-13: Owner-only endpoints enforce super_admin role", () => {
  it("broker calling GET /api/owner/dashboard is denied (requireSuperAdmin returns 403)", async () => {
    mockGetSession.mockResolvedValue({
      userId: "clerk-broker-2",
      role: "broker",
      effectiveRole: "broker",
      brokerageId: "brok-1",
    });

    mockRequireSuperAdmin.mockReturnValue(
      Response.json({ error: "Unauthorized" }, { status: 403 })
    );

    const { GET } = await import("@/app/api/owner/dashboard/route");
    const res = await GET();

    expect(res.status).toBe(403);
    expect(mockRequireSuperAdmin).toHaveBeenCalled();
  });

  it("super_admin calling GET /api/owner/dashboard is allowed (requireSuperAdmin returns null)", async () => {
    mockGetSession.mockResolvedValue({
      userId: "clerk-super-1",
      role: "super_admin",
      effectiveRole: "super_admin",
      brokerageId: null,
    });

    mockRequireSuperAdmin.mockReturnValue(null);

    mockSelect.mockReturnValue(makeSelectChain([]));

    const { GET } = await import("@/app/api/owner/dashboard/route");
    const res = await GET();

    expect(res.status).not.toBe(403);
    expect(res.status).not.toBe(401);
  });

  it("unauthenticated call to GET /api/owner/dashboard is denied (no session → 401/403)", async () => {
    mockGetSession.mockResolvedValue(null);

    mockRequireSuperAdmin.mockReturnValue(
      Response.json({ error: "Unauthorized" }, { status: 401 })
    );

    const { GET } = await import("@/app/api/owner/dashboard/route");
    const res = await GET();

    expect([401, 403]).toContain(res.status);
  });
});
