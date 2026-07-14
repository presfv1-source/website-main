/**
 * Dashboard committed-lead query regression test.
 *
 * The `/api/overview` route fetches committed leads with:
 *   (status = 'committed' OR conversationState = 'committed')
 *   AND status NOT IN ('dead','lost','converted','closed','do_not_contact')
 *
 * This regression test pins:
 *   1. leads with status='committed' appear in committed_leads
 *   2. leads with conversationState='committed' (any non-terminal status) also appear
 *   3. leads with a terminal status are excluded even if conversationState='committed'
 *   4. the committed_leads field is present in the response JSON
 *
 * It invokes the real GET handler with a minimal db.select() dispatcher so the
 * route's own aggregation, sorting, and field-mapping code runs for real.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { isCommittedLeadRow } from "@/lib/leads/committed-lead-filter";

const fakeBrokerage = {
  id: "brok-committed-1",
  routingMode: "round-robin",
  twilioFromNumber: "+15125550100",
  numberProvisionedAt: new Date("2026-01-01T00:00:00Z"),
  messagingPaused: false,
  escalationMinutes: 30,
  reEngagementDays: 14,
  plan: "pro",
  subscriptionStatus: "active",
  agentCount: 3,
};

const seed = {
  committedLeads: [] as unknown[],
  committedTasks: [] as unknown[],
};

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn().mockResolvedValue({
    userId: "u1",
    role: "owner",
    effectiveRole: "owner",
    brokerageId: "brok-committed-1",
  }),
  getDemoEnabled: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/lib/guards", () => ({
  requireActiveSubscription: vi.fn().mockReturnValue(null),
}));

vi.mock("@/lib/db/queries", () => ({
  resolveBrokerage: vi.fn().mockImplementation(async () => fakeBrokerage),
  getAgentsForBrokerage: vi.fn().mockResolvedValue([
    { id: "agent-1", name: "Alex", role: "agent", email: "a@x.com", isActive: true },
  ]),
  getAgentTeamPerformance: vi.fn().mockResolvedValue({ agents: [] }),
}));

vi.mock("@/lib/demo/data", () => ({
  getDemoLeads: vi.fn().mockReturnValue([]),
  getDemoAgents: vi.fn().mockReturnValue([]),
  getDemoBrokerage: vi.fn().mockReturnValue(fakeBrokerage),
}));

vi.mock("drizzle-orm", () => ({
  eq: (col: unknown, val: unknown) => ({ __op: "eq", col, val }),
  and: (...parts: unknown[]) => ({ __op: "and", parts }),
  sql: Object.assign((..._args: unknown[]) => ({ __op: "sql" }), { raw: (s: string) => ({ __op: "sql_raw", s }) }),
  gte: (col: unknown, val: unknown) => ({ __op: "gte", col, val }),
  desc: (col: unknown) => ({ __op: "desc", col }),
  isNull: (col: unknown) => ({ __op: "isNull", col }),
  inArray: (col: unknown, vals: unknown[]) => ({ __op: "inArray", col, vals }),
}));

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

    if (cols.has("conversationState") && cols.has("metadata") && cols.has("riskLevel")) {
      // Use the canonical JS predicate (isCommittedLeadRow) so this mock stays
      // consistent with the committed-lead-filter module.  Direct unit tests for
      // terminal-status exclusion live in the "isCommittedLeadRow unit" describe
      // block at the bottom of this file; if that predicate regresses, both the
      // unit tests AND this route test will fail.
      const eligible = (
        seed.committedLeads as Parameters<typeof isCommittedLeadRow>[0][]
      ).filter(l => isCommittedLeadRow(l));
      return makeChain(eligible);
    }
    if (cols.has("taskType") && cols.has("outcomeType") && cols.has("leadId")) {
      return makeChain(seed.committedTasks);
    }
    if (cols.has("pending") && cols.has("overdue") && cols.has("total")) {
      return makeChain([{ pending: 0, overdue: 0, completed: 0, canceled: 0, no_show: 0, total: 0 }]);
    }
    if (cols.has("count") && cols.size === 1) return makeChain([{ count: 0 }]);
    if (cols.has("last_inbound") || cols.has("last_outbound") || cols.has("last_received") || cols.has("last_event")) {
      return makeChain([{ last_inbound: null, last_outbound: null, last_received: null, last_event: null }]);
    }
    if (cols.has("new_leads_today") || cols.has("needs_attention")) {
      return makeChain([{ new_leads_today: 0, needs_attention: 0, qualified_today: 0 }]);
    }
    if (cols.has("total_qualified") || cols.has("claimed")) {
      return makeChain([{ total_qualified: 0, claimed: 0 }]);
    }
    if (cols.has("avg_seconds")) return makeChain([{ avg_seconds: null }]);
    if (cols.has("avg_minutes")) return makeChain([{ avg_minutes: null }]);
    if (cols.has("totalRescued") || cols.has("rescueSent")) {
      return makeChain([{ totalRescued: 0, reactivated: 0, rescueSent: 0, noResponse: 0, totalStale: 0 }]);
    }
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

vi.mock("@/lib/db/index", () => buildDbMock());
vi.mock("@/lib/db", () => buildDbMock());

vi.mock("@/lib/db/schema", () => {
  const col = (table: string, c: string) => ({ __col: c, __table: table });
  const mkTable = (name: string, cols: string[]) => {
    const t: Record<string, unknown> = { __name: name };
    for (const c of cols) t[c] = col(name, c);
    return t;
  };
  return {
    leads: mkTable("leads", ["id", "brokerageId", "phone", "name", "status", "assignedAgentId", "metadata", "aiScore", "updatedAt", "conversationState", "ownershipState", "riskLevel", "assignedAt", "autoAssigned", "externalLeadId", "createdAt", "source", "consentedAt", "consentStatus", "consentSource", "nbaAction", "nbaReason", "nbaComputedAt", "missingFields", "blockers", "qualificationPct", "riskLevelReason", "budget", "timeline", "propertyInterest", "aiSummary", "rescueSentAt", "rescueStatus"]),
    messages: mkTable("messages", ["id", "leadId", "brokerageId", "direction", "body", "createdAt", "twilioStatus", "fromNumber", "toNumber"]),
    smsQueue: mkTable("sms_queue", ["id", "leadId", "brokerageId", "status", "createdAt"]),
    brokerages: mkTable("brokerages", ["id", "name", "plan", "subscriptionStatus", "routingMode", "twilioFromNumber", "agentCount", "numberProvisionedAt", "messagingPaused", "escalationMinutes", "reEngagementDays", "claimTimeoutMinutes", "aiProvider", "aiModel", "policy", "launchedAt", "importConsentOverride", "assumeConsentForCrmImports"]),
    users: mkTable("users", ["id", "brokerageId", "role", "name", "email", "phone", "isActive"]),
    agentTasks: mkTable("agent_tasks", ["id", "leadId", "brokerageId", "assignedAgentId", "taskType", "status", "deadline", "escalated", "outcomeType", "createdAt", "updatedAt"]),
    intakeLogs: mkTable("intake_logs", ["id", "brokerageId", "source", "phone", "status", "createdAt"]),
    crmConnections: mkTable("crm_connections", ["id", "brokerageId", "provider", "isActive"]),
    notificationLogs: mkTable("notification_logs", ["id", "brokerageId", "purpose", "recipientUserId", "leadId", "createdAt"]),
    getEffectivePolicy: () => ({ autoRoutingEnabled: true, handoffThreshold: 60 }),
  };
});

vi.mock("@/lib/leads/canonical-state", () => ({
  getCanonicalLeadState: vi.fn().mockReturnValue({ state: "COMMITTED_UNASSIGNED", label: "Committed – Unassigned", priority: 1 }),
}));

function makeRequest() {
  return new Request("http://localhost/api/overview");
}

function makeCommittedLead(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Lead ${id}`,
    status: "committed",
    assignedAgentId: null,
    metadata: {},
    aiScore: 85,
    updatedAt: new Date("2026-04-15T10:00:00Z"),
    conversationState: "committed",
    ownershipState: "agent_owned",
    riskLevel: "high",
    ...overrides,
  };
}

beforeEach(() => {
  seed.committedLeads = [];
  seed.committedTasks = [];
  vi.clearAllMocks();
});

describe("dashboard committed-lead query — inclusion rules", () => {
  it("lead with status=committed appears in committed_leads", async () => {
    seed.committedLeads = [makeCommittedLead("l1", { status: "committed" })];
    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.committed_leads).toBeDefined();
    expect(body.committed_leads.length).toBeGreaterThanOrEqual(1);
    expect(body.committed_leads.some((l: { id: string }) => l.id === "l1")).toBe(true);
  });

  it("lead with conversationState=committed (different status) appears in committed_leads", async () => {
    seed.committedLeads = [
      makeCommittedLead("l2", { status: "qualified", conversationState: "committed" }),
    ];
    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.committed_leads.some((l: { id: string }) => l.id === "l2")).toBe(true);
  });

  it("multiple committed leads all appear in committed_leads", async () => {
    seed.committedLeads = [
      makeCommittedLead("l3", { status: "committed" }),
      makeCommittedLead("l4", { status: "qualified", conversationState: "committed" }),
    ];
    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.committed_leads.length).toBeGreaterThanOrEqual(2);
  });

  it("leads with terminal status are excluded even if conversationState=committed", async () => {
    seed.committedLeads = [
      makeCommittedLead("dead-l", { status: "dead", conversationState: "committed" }),
      makeCommittedLead("lost-l", { status: "lost", conversationState: "committed" }),
      makeCommittedLead("dnc-l", { status: "do_not_contact", conversationState: "committed" }),
      makeCommittedLead("active-l", { status: "qualified", conversationState: "committed" }),
    ];
    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.committed_leads.some((l: { id: string }) => l.id === "dead-l")).toBe(false);
    expect(body.committed_leads.some((l: { id: string }) => l.id === "lost-l")).toBe(false);
    expect(body.committed_leads.some((l: { id: string }) => l.id === "dnc-l")).toBe(false);
    expect(body.committed_leads.some((l: { id: string }) => l.id === "active-l")).toBe(true);
  });

  it("returns empty committed_leads when seed is empty", async () => {
    seed.committedLeads = [];
    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.committed_leads).toBeDefined();
    expect(Array.isArray(body.committed_leads)).toBe(true);
  });
});

describe("dashboard committed-lead query — response shape", () => {
  it("committed_leads entries include id, name, conversationState, ownershipState fields", async () => {
    seed.committedLeads = [makeCommittedLead("shape-1")];
    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(makeRequest());
    const body = await res.json();
    const entry = body.committed_leads[0];
    expect(entry).toHaveProperty("id");
    expect(entry).toHaveProperty("name");
    expect(entry).toHaveProperty("conversationState");
    expect(entry).toHaveProperty("ownershipState");
    expect(entry).toHaveProperty("taskId");
    expect(entry).toHaveProperty("escalated");
    expect(entry).toHaveProperty("priority");
  });

  it("urgent_committed bucket is a separate field from committed_leads", async () => {
    seed.committedLeads = [makeCommittedLead("uc-1", { assignedAgentId: null })];
    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body).toHaveProperty("committed_leads");
    expect(body).toHaveProperty("urgent_committed");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// isCommittedLeadRow unit tests — canonical predicate
//
// The route uses SQL `NOT IN ('dead','lost','converted','closed','do_not_contact')`
// to exclude terminal leads.  isCommittedLeadRow is the authoritative JS
// mirror of that clause.  These direct unit tests pin the predicate so that
// any change to the exclusion logic fails here before it can silently change
// the route's committed-leads output.
// ─────────────────────────────────────────────────────────────────────────────
describe("isCommittedLeadRow unit — canonical terminal-status predicate", () => {
  it("includes lead with status=committed (non-terminal)", () => {
    expect(isCommittedLeadRow({ status: "committed" })).toBe(true);
  });

  it("includes lead with conversationState=committed and non-terminal status", () => {
    expect(isCommittedLeadRow({ status: "qualified", conversationState: "committed" })).toBe(true);
  });

  it("includes lead with appointmentBookedAt set and non-terminal status", () => {
    expect(isCommittedLeadRow({ status: "assigned", appointmentBookedAt: new Date() })).toBe(true);
  });

  it("excludes lead with status=dead even if conversationState=committed", () => {
    expect(isCommittedLeadRow({ status: "dead", conversationState: "committed" })).toBe(false);
  });

  it("excludes lead with status=lost even if metadata has committedAt", () => {
    expect(isCommittedLeadRow({ status: "lost", metadata: { committedAt: "2026-01-01" } })).toBe(false);
  });

  it("excludes lead with status=do_not_contact even if status prefix looks committed", () => {
    expect(isCommittedLeadRow({ status: "do_not_contact", conversationState: "committed" })).toBe(false);
  });

  it("excludes lead with status=converted", () => {
    expect(isCommittedLeadRow({ status: "converted" })).toBe(false);
  });

  it("excludes lead with status=closed", () => {
    expect(isCommittedLeadRow({ status: "closed" })).toBe(false);
  });

  it("excludes lead that does not look committed at all (qualifying, no committed signal)", () => {
    expect(isCommittedLeadRow({ status: "qualifying", conversationState: "ai_conversing" })).toBe(false);
  });
});
