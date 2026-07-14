/**
 * Task #98 — Scenario 13.
 *
 * `/api/overview` GET emits a dedicated `urgent_committed` bucket separate
 * from `needs_attention` / generic at-risk lists. This file invokes the real
 * GET handler and asserts:
 *
 *   - the bucket is populated when there is a committed lead with no agent,
 *   - the bucket is sorted with COMMITTED_UNASSIGNED rows first,
 *   - per-row shape includes `state`, `canonicalState`, `commitmentDetail`,
 *     `taskId`, `escalated`, `minutesPastDeadline`,
 *   - the bucket is a separate field from `needs_attention` (no conflation).
 *
 * The route makes ~36 parallel DB queries; we mock `db.select()` with a
 * dispatcher keyed off projection column names. Every non-essential bucket
 * resolves to an empty array so the response shape is well-formed.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const fakeBrokerage = {
  id: "brok-1",
  routingMode: "round-robin",
  twilioFromNumber: "+15125550000",
  numberProvisionedAt: new Date("2026-01-01T00:00:00Z"),
  messagingPaused: false,
  escalationMinutes: 30,
  reEngagementDays: 14,
  plan: "pro",
  subscriptionStatus: "active",
  agentCount: 5,
};

interface OverviewLeadRow {
  id: string;
  name: string;
  status: string | null;
  assignedAgentId: string | null;
  metadata: Record<string, unknown> | null;
  aiScore: number | null;
  updatedAt: Date;
  conversationState: string | null;
  ownershipState: string | null;
  riskLevel: string | null;
}

interface OverviewTaskRow {
  id: string;
  status: string;
  taskType: string | null;
  deadline: Date | null;
  escalated: boolean | null;
  outcomeType: string | null;
  leadId: string;
}

const seed = {
  committedLeads: [] as OverviewLeadRow[],
  committedTasks: [] as OverviewTaskRow[],
};

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn().mockResolvedValue({
    userId: "user-1",
    role: "broker",
    effectiveRole: "broker",
    brokerageId: "brok-1",
  }),
  getDemoEnabled: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/lib/guards", () => ({
  requireActiveSubscription: vi.fn().mockReturnValue(null),
}));

vi.mock("@/lib/db/queries", () => ({
  resolveBrokerage: vi.fn().mockImplementation(async () => fakeBrokerage),
  getAgentsForBrokerage: vi.fn().mockResolvedValue([
    { id: "agent-1", name: "Alex", role: "agent", email: "alex@x.com", isActive: true },
  ]),
  getAgentTeamPerformance: vi.fn().mockResolvedValue({ agents: [] }),
}));

vi.mock("@/lib/demo/data", () => ({
  getDemoLeads: vi.fn().mockReturnValue([]),
  getDemoAgents: vi.fn().mockReturnValue([]),
  getDemoBrokerage: vi.fn().mockReturnValue(fakeBrokerage),
}));

vi.mock("drizzle-orm", () => ({
  eq: (col: any, val: unknown) => ({ __op: "eq", col, val }),
  and: (...parts: unknown[]) => ({ __op: "and", parts }),
  sql: Object.assign((..._args: unknown[]) => ({ __op: "sql" }), { raw: (s: string) => ({ __op: "sql_raw", s }) }),
  gte: (col: any, val: unknown) => ({ __op: "gte", col, val }),
  desc: (col: any) => ({ __op: "desc", col }),
  isNull: (col: any) => ({ __op: "isNull", col }),
  inArray: (col: any, vals: unknown[]) => ({ __op: "inArray", col, vals }),
}));

vi.mock("@/lib/db/index", () => buildDbMock());
vi.mock("@/lib/db", () => buildDbMock());

function buildDbMock() {
  function makeChain(rows: unknown) {
    const chain: Record<string, unknown> = {};
    const passthrough = vi.fn().mockReturnValue(chain);
    chain.from = passthrough;
    chain.where = passthrough;
    chain.orderBy = passthrough;
    chain.leftJoin = passthrough;
    chain.innerJoin = passthrough;
    chain.groupBy = passthrough;
    chain.limit = vi.fn().mockResolvedValue(rows);
    chain.then = (resolve: (v: unknown) => void) => resolve(rows);
    return chain;
  }

  function dispatch(projection?: Record<string, unknown>) {
    if (!projection || typeof projection !== "object") return makeChain([]);
    const cols = new Set(Object.keys(projection));
    // committedLeadsRows: id, name, status, assignedAgentId, metadata, aiScore,
    // updatedAt, conversationState, ownershipState, riskLevel
    if (cols.has("conversationState") && cols.has("metadata") && cols.has("riskLevel")) {
      return makeChain(seed.committedLeads);
    }
    // tasks-by-leadId for committed: id, status, taskType, deadline, escalated,
    // outcomeType, leadId
    if (cols.has("taskType") && cols.has("outcomeType") && cols.has("leadId")) {
      return makeChain(seed.committedTasks);
    }
    // task summary: pending/overdue/completed/canceled/no_show/total
    if (cols.has("pending") && cols.has("overdue") && cols.has("total")) {
      return makeChain([{ pending: 0, overdue: 0, completed: 0, canceled: 0, no_show: 0, total: 0 }]);
    }
    // single count queries
    if (cols.has("count") && cols.size === 1) {
      return makeChain([{ count: 0 }]);
    }
    // last_inbound / last_outbound / last_received / last_event
    if (cols.has("last_inbound") || cols.has("last_outbound") || cols.has("last_received") || cols.has("last_event")) {
      return makeChain([{ last_inbound: null, last_outbound: null, last_received: null, last_event: null }]);
    }
    // stats: new_leads_today, needs_attention, qualified_today
    if (cols.has("new_leads_today") || cols.has("needs_attention")) {
      return makeChain([{ new_leads_today: 0, needs_attention: 0, qualified_today: 0 }]);
    }
    // adoption_score: total_qualified, claimed
    if (cols.has("total_qualified") || cols.has("claimed")) {
      return makeChain([{ total_qualified: 0, claimed: 0 }]);
    }
    // avgQualify
    if (cols.has("avg_seconds")) {
      return makeChain([{ avg_seconds: null }]);
    }
    if (cols.has("avg_minutes")) {
      return makeChain([{ avg_minutes: null }]);
    }
    if (cols.has("totalRescued") || cols.has("rescueSent")) {
      return makeChain([{ totalRescued: 0, reactivated: 0, rescueSent: 0, noResponse: 0, totalStale: 0 }]);
    }
    // qualifiedThisWeek per agent (groupBy) or agent perf — empty list ok
    return makeChain([]);
  }

  return {
    db: {
      select: vi.fn().mockImplementation((projection?: Record<string, unknown>) => dispatch(projection)),
      execute: vi.fn().mockResolvedValue({ rows: [] }),
      query: vi.fn().mockResolvedValue({ rows: [] }),
    },
  };
}

vi.mock("@/lib/db/schema", () => {
  const col = (table: string, c: string) => ({ __col: c, __table: table });
  const mkTable = (name: string, cols: string[]) => {
    const t: Record<string, unknown> = { __name: name };
    for (const c of cols) t[c] = col(name, c);
    return t;
  };
  return {
    leads: mkTable("leads", [
      "id", "name", "phone", "status", "brokerageId", "assignedAgentId",
      "metadata", "aiScore", "createdAt", "updatedAt", "lastContactAt",
      "ownershipState", "ownershipChangedAt", "agentFirstReplyAt",
      "conversationState", "riskLevel", "needsActionReason", "source",
      "appointmentBookedAt", "agentReplyCount",
    ]),
    messages: mkTable("messages", ["id", "leadId", "createdAt", "isAiGenerated"]),
    smsQueue: mkTable("smsQueue", ["id", "brokerageId", "status", "createdAt"]),
    brokerages: mkTable("brokerages", ["id", "twilioFromNumber"]),
    intakeLogs: mkTable("intake_logs", [
      "id", "brokerageId", "source", "status", "phone", "errorMessage", "receivedAt",
    ]),
    notificationLogs: mkTable("notification_logs", [
      "id", "leadId", "channel", "status", "errorMessage", "sentAt",
    ]),
    users: mkTable("users", ["id", "name", "brokerageId", "role"]),
    crmConnections: mkTable("crm_connections", ["id", "brokerageId", "provider", "status", "lastSyncAt"]),
    agentTasks: mkTable("agent_tasks", [
      "id", "brokerageId", "leadId", "agentId", "taskType", "status",
      "deadline", "escalated", "outcomeType",
    ]),
  };
});

beforeEach(() => {
  seed.committedLeads = [];
  seed.committedTasks = [];
  vi.clearAllMocks();
});

describe("scenario 13 — /api/overview real handler urgent_committed bucket", () => {
  it("returns an empty urgent_committed bucket when there are no committed leads", async () => {
    seed.committedLeads = [];
    seed.committedTasks = [];

    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(new Request("http://localhost/api/overview"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.urgent_committed)).toBe(true);
    expect(body.urgent_committed).toHaveLength(0);
    // urgent_committed is its own field, not part of needs_attention.
    expect(body.urgent_committed).not.toBe(body.needs_attention);
  });

  it("populates urgent_committed when a committed lead has no assigned agent (COMMITTED_UNASSIGNED)", async () => {
    seed.committedLeads = [
      {
        id: "lead-unassigned",
        name: "Pat Buyer",
        status: "committed",
        assignedAgentId: null,
        metadata: { commitmentDetail: "Tomorrow at 2pm" },
        aiScore: 80,
        updatedAt: new Date("2026-04-15T12:00:00Z"),
        conversationState: "committed",
        ownershipState: "ai_owned",
        riskLevel: "high",
      },
    ];
    seed.committedTasks = [];

    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(new Request("http://localhost/api/overview"));
    const body = await res.json();
    expect(body.urgent_committed).toHaveLength(1);
    const row = body.urgent_committed[0];
    expect(row.id).toBe("lead-unassigned");
    expect(row.state).toBe("COMMITTED_UNASSIGNED");
    expect(row.canonicalState).toBe("COMMITTED_UNASSIGNED");
    expect(row.commitmentDetail).toBe("Tomorrow at 2pm");
    expect(row.agentName).toBeNull();
    expect(row.reason).toBe("no_assigned_agent");
    expect(row.escalated).toBe(false);
    expect(row.taskId).toBeNull();
  });

  it("populates urgent_committed when an assigned committed lead has an OVERDUE + ESCALATED task (AGENT_WORKING)", async () => {
    seed.committedLeads = [
      {
        id: "lead-overdue",
        name: "Sam Seller",
        status: "committed",
        assignedAgentId: "agent-1",
        metadata: { commitmentDetail: "Yesterday at 3pm" },
        aiScore: 75,
        updatedAt: new Date("2026-04-14T15:00:00Z"),
        conversationState: "committed",
        ownershipState: "ai_owned",
        riskLevel: "critical",
      },
    ];
    seed.committedTasks = [
      {
        id: "task-overdue",
        status: "overdue",
        taskType: "commitment_callback",
        deadline: new Date(Date.now() - 60 * 60 * 1000),
        escalated: true,
        outcomeType: null,
        leadId: "lead-overdue",
      },
    ];

    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(new Request("http://localhost/api/overview"));
    const body = await res.json();
    expect(body.urgent_committed).toHaveLength(1);
    const row = body.urgent_committed[0];
    expect(row.state).toBe("AGENT_WORKING");
    expect(row.reason).toBe("committed_callback_overdue");
    expect(row.escalated).toBe(true);
    expect(row.taskId).toBe("task-overdue");
    expect(row.minutesPastDeadline).toBeGreaterThanOrEqual(59);
  });

  it("does NOT include an assigned committed lead with an on-time task in urgent_committed", async () => {
    seed.committedLeads = [
      {
        id: "lead-on-time",
        name: "On Time",
        status: "committed",
        assignedAgentId: "agent-1",
        metadata: { commitmentDetail: "Tomorrow 2pm" },
        aiScore: 50,
        updatedAt: new Date(),
        conversationState: "committed",
        ownershipState: "ai_owned",
        riskLevel: "medium",
      },
    ];
    seed.committedTasks = [
      {
        id: "task-future",
        status: "pending",
        taskType: "commitment_callback",
        deadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
        escalated: false,
        outcomeType: null,
        leadId: "lead-on-time",
      },
    ];

    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(new Request("http://localhost/api/overview"));
    const body = await res.json();
    expect(body.urgent_committed).toHaveLength(0);
    // But the lead IS in committed_leads (the regular bucket).
    expect(body.committed_leads).toHaveLength(1);
    expect(body.committed_leads[0].id).toBe("lead-on-time");
  });

  it("sorts urgent_committed with COMMITTED_UNASSIGNED rows BEFORE AGENT_WORKING rows", async () => {
    seed.committedLeads = [
      {
        id: "lead-overdue",
        name: "Overdue Assigned",
        status: "committed",
        assignedAgentId: "agent-1",
        metadata: { commitmentDetail: "Yesterday" },
        aiScore: 75,
        updatedAt: new Date(),
        conversationState: "committed",
        ownershipState: "ai_owned",
        riskLevel: "critical",
      },
      {
        id: "lead-unassigned",
        name: "Unassigned",
        status: "committed",
        assignedAgentId: null,
        metadata: { commitmentDetail: "Tomorrow" },
        aiScore: 80,
        updatedAt: new Date(),
        conversationState: "committed",
        ownershipState: "ai_owned",
        riskLevel: "high",
      },
    ];
    seed.committedTasks = [
      {
        id: "task-overdue",
        status: "overdue",
        taskType: "commitment_callback",
        deadline: new Date(Date.now() - 60 * 60 * 1000),
        escalated: true,
        outcomeType: null,
        leadId: "lead-overdue",
      },
    ];

    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(new Request("http://localhost/api/overview"));
    const body = await res.json();
    expect(body.urgent_committed).toHaveLength(2);
    expect(body.urgent_committed[0].state).toBe("COMMITTED_UNASSIGNED");
    expect(body.urgent_committed[1].state).toBe("AGENT_WORKING");
  });

  it("urgent_committed and needs_attention are SEPARATE response fields (no conflation)", async () => {
    seed.committedLeads = [
      {
        id: "lead-x",
        name: "X",
        status: "committed",
        assignedAgentId: null,
        metadata: { commitmentDetail: "x" },
        aiScore: 50,
        updatedAt: new Date(),
        conversationState: "committed",
        ownershipState: "ai_owned",
        riskLevel: "medium",
      },
    ];

    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(new Request("http://localhost/api/overview"));
    const body = await res.json();
    expect(Array.isArray(body.urgent_committed)).toBe(true);
    expect(Array.isArray(body.needs_attention)).toBe(true);
    expect(body.urgent_committed).not.toBe(body.needs_attention);
    // The committed lead does NOT leak into needs_attention.
    const inNeedsAttention = body.needs_attention.find((l: { id: string }) => l.id === "lead-x");
    expect(inNeedsAttention).toBeUndefined();
    // It IS in urgent_committed.
    const inUrgent = body.urgent_committed.find((l: { id: string }) => l.id === "lead-x");
    expect(inUrgent).toBeDefined();
  });
});
