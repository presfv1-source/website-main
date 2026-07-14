/**
 * Task #114 — Dashboard committed-lead query regression + parity tests.
 *
 * Three test layers:
 * 1. isCommittedLeadRow / classifyCommittedLead unit tests
 * 2. classifyLeadBucket parity vs getCanonicalLeadState
 * 3. Integration: real GET /api/overview handler with mocked DB
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  isCommittedLeadRow,
  classifyCommittedLead,
  classifyLeadBucket,
} from "@/lib/leads/committed-lead-filter";
import { getCanonicalLeadState } from "@/lib/leads/canonical-state";

// ---------------------------------------------------------------------------
// 1. isCommittedLeadRow
// ---------------------------------------------------------------------------

describe("isCommittedLeadRow — canonical committed predicate (mirrors committedLeadsRows SQL)", () => {
  it("includes status='committed'", () => {
    expect(isCommittedLeadRow({ status: "committed" })).toBe(true);
  });
  it("includes status='appointment' (canonical looksCommitted branch)", () => {
    expect(isCommittedLeadRow({ status: "appointment" })).toBe(true);
  });
  it("includes metadata.committedAt set (even with status='qualifying')", () => {
    expect(isCommittedLeadRow({ status: "qualifying", metadata: { committedAt: "2026-04-20T10:00:00Z" } })).toBe(true);
  });
  it("includes appointmentBookedAt set (even with status='qualified')", () => {
    expect(isCommittedLeadRow({ status: "qualified", appointmentBookedAt: new Date("2026-04-22T14:00:00Z") })).toBe(true);
  });
  it("includes conversationState='committed' with non-terminal status", () => {
    expect(isCommittedLeadRow({ status: "qualified", conversationState: "committed" })).toBe(true);
  });
  it("excludes terminal status even when conversationState='committed'", () => {
    for (const s of ["dead", "lost", "converted", "closed", "do_not_contact"]) {
      expect(isCommittedLeadRow({ status: s, conversationState: "committed" })).toBe(false);
    }
  });
  it("excludes terminal status even when status='appointment'", () => {
    expect(isCommittedLeadRow({ status: "dead", appointmentBookedAt: new Date() })).toBe(false);
    expect(isCommittedLeadRow({ status: "lost", metadata: { committedAt: "now" } })).toBe(false);
  });
  it("does not include awaiting_commitment", () => {
    expect(isCommittedLeadRow({ status: "qualifying", conversationState: "awaiting_commitment" })).toBe(false);
  });
  it("does not include plain new/qualifying leads", () => {
    expect(isCommittedLeadRow({ status: "new" })).toBe(false);
    expect(isCommittedLeadRow({ status: "qualifying" })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. classifyCommittedLead
// ---------------------------------------------------------------------------

describe("classifyCommittedLead", () => {
  it("COMMITTED_ASSIGNED: agent assigned, not human_owned", () => {
    expect(classifyCommittedLead({ assignedAgentId: "a1", ownershipState: "ai_owned" })).toBe("COMMITTED_ASSIGNED");
    expect(classifyCommittedLead({ assignedAgentId: "a1" })).toBe("COMMITTED_ASSIGNED");
  });
  it("AGENT_WORKING: agent assigned + human_owned", () => {
    expect(classifyCommittedLead({ assignedAgentId: "a1", ownershipState: "human_owned" })).toBe("AGENT_WORKING");
  });
  it("COMMITTED_UNASSIGNED: no agent", () => {
    expect(classifyCommittedLead({ assignedAgentId: null, ownershipState: "team_queue" })).toBe("COMMITTED_UNASSIGNED");
    expect(classifyCommittedLead({ assignedAgentId: undefined })).toBe("COMMITTED_UNASSIGNED");
  });
  it("agrees with getCanonicalLeadState on all three cases", () => {
    const rowA = { status: "committed", assignedAgentId: "a1", ownershipState: "ai_owned" };
    expect(classifyCommittedLead(rowA)).toBe("COMMITTED_ASSIGNED");
    expect(getCanonicalLeadState(rowA)).toBe("COMMITTED_ASSIGNED");

    const rowB = { status: "committed", assignedAgentId: "a1", ownershipState: "human_owned" };
    expect(classifyCommittedLead(rowB)).toBe("AGENT_WORKING");
    expect(getCanonicalLeadState(rowB)).toBe("AGENT_WORKING");

    const rowC = { status: "committed", assignedAgentId: null, ownershipState: "team_queue" };
    expect(classifyCommittedLead(rowC)).toBe("COMMITTED_UNASSIGNED");
    expect(getCanonicalLeadState(rowC)).toBe("COMMITTED_UNASSIGNED");
  });
});

// ---------------------------------------------------------------------------
// 3. classifyLeadBucket parity with getCanonicalLeadState
// ---------------------------------------------------------------------------

describe("classifyLeadBucket parity with getCanonicalLeadState", () => {
  const BUCKET_TO_CANONICAL: Record<string, string[]> = {
    new: ["NEW"],
    ai_working: ["AI_CONTACTING", "QUALIFYING"],
    awaiting_commitment: ["AWAITING_COMMITMENT"],
    committed_assigned: ["COMMITTED_ASSIGNED"],
    committed_unassigned: ["COMMITTED_UNASSIGNED"],
    agent_working: ["AGENT_WORKING"],
    human_review: ["HUMAN_REVIEW"],
    messaging_issues: ["OPTED_OUT", "DEAD"],
    completed: ["COMPLETED"],
  };

  const parityRows: { row: Parameters<typeof classifyLeadBucket>[0]; expectedBucket: string }[] = [
    {
      row: { status: "new" },
      expectedBucket: "new",
    },
    {
      row: { status: "qualifying", conversationState: "ai_conversing" },
      expectedBucket: "ai_working",
    },
    {
      row: { status: "contacted" },
      expectedBucket: "ai_working",
    },
    {
      row: { status: "qualifying", conversationState: "awaiting_commitment" },
      expectedBucket: "awaiting_commitment",
    },
    {
      row: { status: "committed", assignedAgentId: "a1", ownershipState: "ai_owned" },
      expectedBucket: "committed_assigned",
    },
    {
      row: { status: "appointment", assignedAgentId: "a1", ownershipState: "ai_owned" },
      expectedBucket: "committed_assigned",
    },
    {
      row: { status: "qualifying", metadata: { committedAt: "2026-04-20T10:00:00Z" }, assignedAgentId: "a1", ownershipState: "ai_owned" },
      expectedBucket: "committed_assigned",
    },
    {
      row: { status: "qualifying", appointmentBookedAt: new Date("2026-04-22T14:00:00Z"), assignedAgentId: "a1", ownershipState: "ai_owned" },
      expectedBucket: "committed_assigned",
    },
    {
      row: { status: "committed", assignedAgentId: null, ownershipState: "team_queue" },
      expectedBucket: "committed_unassigned",
    },
    {
      row: { status: "appointment", assignedAgentId: null },
      expectedBucket: "committed_unassigned",
    },
    {
      row: { status: "committed", assignedAgentId: "a1", ownershipState: "human_owned" },
      expectedBucket: "agent_working",
    },
    {
      row: { status: "qualified", assignedAgentId: "a1", ownershipState: "human_owned" },
      expectedBucket: "agent_working",
    },
    {
      row: { status: "human_review", ownershipState: "human_owned" },
      expectedBucket: "human_review",
    },
    {
      row: { status: "dead" },
      expectedBucket: "messaging_issues",
    },
    {
      row: { status: "lost" },
      expectedBucket: "messaging_issues",
    },
    {
      row: { status: "do_not_contact" },
      expectedBucket: "messaging_issues",
    },
    {
      row: { status: "qualifying", optedOut: true },
      expectedBucket: "messaging_issues",
    },
    {
      row: { status: "qualified", metadata: { humanReviewRequired: true } },
      expectedBucket: "human_review",
    },
    {
      row: { status: "converted" },
      expectedBucket: "completed",
    },
    {
      row: { status: "closed" },
      expectedBucket: "completed",
    },
  ];

  for (const { row, expectedBucket } of parityRows) {
    it(`row ${JSON.stringify(row)} → bucket '${expectedBucket}'`, () => {
      const bucket = classifyLeadBucket(row);
      expect(bucket).toBe(expectedBucket);
      const canonical = getCanonicalLeadState(row);
      expect(BUCKET_TO_CANONICAL[bucket] ?? []).toContain(canonical);
    });
  }

  it("AWAITING_COMMITMENT is first-class and distinct from committed", () => {
    const bucket = classifyLeadBucket({ status: "qualifying", conversationState: "awaiting_commitment" });
    expect(bucket).toBe("awaiting_commitment");
    expect(bucket).not.toBe("committed_assigned");
    expect(bucket).not.toBe("committed_unassigned");
    expect(getCanonicalLeadState({ status: "qualifying", conversationState: "awaiting_commitment" })).toBe("AWAITING_COMMITMENT");
  });
});

// ---------------------------------------------------------------------------
// 4. Integration: real GET /api/overview handler
// ---------------------------------------------------------------------------

interface CommittedLeadRow {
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
  appointmentBookedAt?: Date | null;
  optedOut?: boolean | null;
}

const seed = {
  committedLeads: [] as CommittedLeadRow[],
  canonicalBuckets: null as null | {
    new_count: number; ai_working: number; awaiting_commitment: number;
    committed_assigned: number; committed_unassigned: number;
    needs_human_review: number; messaging_issues: number;
  },
};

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
  agentCount: 3,
};

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn().mockResolvedValue({ userId: "u1", role: "broker", effectiveRole: "broker", brokerageId: "brok-1" }),
  getDemoEnabled: vi.fn().mockResolvedValue(false),
}));
vi.mock("@/lib/guards", () => ({ requireActiveSubscription: vi.fn().mockReturnValue(null) }));
vi.mock("@/lib/db/queries", () => ({
  resolveBrokerage: vi.fn().mockResolvedValue(fakeBrokerage),
  getAgentsForBrokerage: vi.fn().mockResolvedValue([
    { id: "agent-1", name: "Alice", role: "agent", email: "alice@x.com", isActive: true },
  ]),
  getAgentTeamPerformance: vi.fn().mockResolvedValue({ agents: [] }),
}));
vi.mock("@/lib/demo/data", () => ({
  getDemoLeads: vi.fn().mockReturnValue([]),
  getDemoAgents: vi.fn().mockReturnValue([]),
  getDemoBrokerage: vi.fn().mockReturnValue(fakeBrokerage),
}));
vi.mock("drizzle-orm", () => ({
  eq: (c: unknown, v: unknown) => ({ __op: "eq", c, v }),
  and: (...p: unknown[]) => ({ __op: "and", p }),
  sql: Object.assign(() => ({ __op: "sql" }), { raw: (s: string) => ({ __op: "sql_raw", s }) }),
  gte: (c: unknown, v: unknown) => ({ __op: "gte", c, v }),
  desc: (c: unknown) => ({ __op: "desc", c }),
  isNull: (c: unknown) => ({ __op: "isNull", c }),
  inArray: (c: unknown, v: unknown) => ({ __op: "inArray", c, v }),
}));
vi.mock("@/lib/db/index", () => buildDbMock());
vi.mock("@/lib/db", () => buildDbMock());

function buildDbMock() {
  function chain(rows: unknown) {
    const c: Record<string, unknown> = {};
    const p = vi.fn().mockReturnValue(c);
    c.from = p; c.where = p; c.orderBy = p;
    c.leftJoin = p; c.innerJoin = p; c.groupBy = p;
    c.limit = vi.fn().mockResolvedValue(rows);
    c.then = (r: (v: unknown) => void) => r(rows);
    return c;
  }
  function dispatch(proj?: Record<string, unknown>) {
    if (!proj) return chain([]);
    const cols = new Set(Object.keys(proj));
    if (cols.has("conversationState") && cols.has("metadata") && cols.has("riskLevel")) return chain(seed.committedLeads);
    if (cols.has("taskType") && cols.has("outcomeType") && cols.has("leadId")) return chain([]);
    if (cols.has("pending") && cols.has("overdue") && cols.has("total")) return chain([{ pending: 0, overdue: 0, completed: 0, canceled: 0, no_show: 0, total: 0 }]);
    if (cols.has("count") && cols.size === 1) return chain([{ count: 0 }]);
    if (cols.has("last_inbound") || cols.has("last_outbound") || cols.has("last_received") || cols.has("last_event")) return chain([{ last_inbound: null, last_outbound: null, last_received: null, last_event: null }]);
    if (cols.has("new_leads_today") || cols.has("needs_attention")) return chain([{ new_leads_today: 0, needs_attention: 0, qualified_today: 0 }]);
    if (cols.has("total_qualified") || cols.has("claimed")) return chain([{ total_qualified: 0, claimed: 0 }]);
    if (cols.has("avg_seconds")) return chain([{ avg_seconds: null }]);
    if (cols.has("avg_minutes")) return chain([{ avg_minutes: null }]);
    if (cols.has("totalRescued") || cols.has("rescueSent")) return chain([{ totalRescued: 0, reactivated: 0, rescueSent: 0, noResponse: 0, totalStale: 0 }]);
    if (cols.has("new_count") || cols.has("messaging_issues")) {
      return chain([seed.canonicalBuckets ?? { new_count: 0, ai_working: 0, awaiting_commitment: 0, committed_assigned: 0, committed_unassigned: 0, needs_human_review: 0, messaging_issues: 0 }]);
    }
    return chain([]);
  }
  return { db: { select: vi.fn().mockImplementation((p?: Record<string, unknown>) => dispatch(p)), execute: vi.fn().mockResolvedValue({ rows: [] }), query: vi.fn().mockResolvedValue({ rows: [] }) } };
}

vi.mock("@/lib/db/schema", () => {
  const col = (t: string, c: string) => ({ __col: c, __t: t });
  const tbl = (n: string, cs: string[]) => { const t: Record<string, unknown> = { __n: n }; for (const c of cs) t[c] = col(n, c); return t; };
  return {
    leads: tbl("leads", ["id","name","phone","status","brokerageId","assignedAgentId","metadata","aiScore","createdAt","updatedAt","lastContactAt","ownershipState","ownershipChangedAt","agentFirstReplyAt","conversationState","riskLevel","needsActionReason","source","appointmentBookedAt","agentReplyCount","optedOut","appointmentBookedAt"]),
    messages: tbl("messages", ["id","leadId","createdAt","isAiGenerated"]),
    smsQueue: tbl("smsQueue", ["id","brokerageId","status","createdAt"]),
    brokerages: tbl("brokerages", ["id","twilioFromNumber"]),
    intakeLogs: tbl("intake_logs", ["id","brokerageId","source","status","phone","errorMessage","receivedAt"]),
    notificationLogs: tbl("notification_logs", ["id","leadId","channel","status","errorMessage","sentAt"]),
    users: tbl("users", ["id","name","brokerageId","role"]),
    crmConnections: tbl("crm_connections", ["id","brokerageId","provider","status","lastSyncAt"]),
    agentTasks: tbl("agent_tasks", ["id","brokerageId","leadId","agentId","taskType","status","deadline","escalated","outcomeType","createdAt"]),
  };
});

beforeEach(() => { seed.committedLeads = []; seed.canonicalBuckets = null; vi.clearAllMocks(); });

describe("GET /api/overview — committed_leads integration", () => {
  it("returns empty committed_leads when no leads seeded", async () => {
    const { GET } = await import("@/app/api/overview/route");
    const res = await GET(new Request("http://localhost/api/overview"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.committed_leads)).toBe(true);
    expect(body.committed_leads).toHaveLength(0);
  });

  it("includes status='committed' lead", async () => {
    seed.committedLeads = [{
      id: "lead-c1", name: "Jo", status: "committed", assignedAgentId: null,
      metadata: { commitmentDetail: "Friday 3pm" }, aiScore: 80,
      updatedAt: new Date("2026-04-20T12:00:00Z"), conversationState: null,
      ownershipState: "ai_owned", riskLevel: "medium",
    }];
    const { GET } = await import("@/app/api/overview/route");
    const body = await (await GET(new Request("http://localhost/api/overview"))).json();
    expect(body.committed_leads).toHaveLength(1);
    expect(body.committed_leads[0].id).toBe("lead-c1");
  });

  it("includes conversationState='committed' lead with status='qualified'", async () => {
    seed.committedLeads = [{
      id: "lead-conv", name: "Lee", status: "qualified", assignedAgentId: "agent-1",
      metadata: { commitmentDetail: "Monday 10am" }, aiScore: 70,
      updatedAt: new Date("2026-04-21T09:00:00Z"), conversationState: "committed",
      ownershipState: "human_owned", riskLevel: "low",
    }];
    const { GET } = await import("@/app/api/overview/route");
    const body = await (await GET(new Request("http://localhost/api/overview"))).json();
    expect(body.committed_leads).toHaveLength(1);
    expect(body.committed_leads[0].id).toBe("lead-conv");
  });

  it("includes status='appointment' lead (canonical committed)", async () => {
    seed.committedLeads = [{
      id: "lead-appt", name: "Sam", status: "appointment", assignedAgentId: "agent-1",
      metadata: {}, aiScore: 88,
      updatedAt: new Date("2026-04-24T10:00:00Z"), conversationState: null,
      ownershipState: "ai_owned", riskLevel: "low",
      appointmentBookedAt: new Date("2026-04-26T14:00:00Z"),
    }];
    const { GET } = await import("@/app/api/overview/route");
    const body = await (await GET(new Request("http://localhost/api/overview"))).json();
    expect(body.committed_leads).toHaveLength(1);
    expect(body.committed_leads[0].id).toBe("lead-appt");
  });

  it("includes lead with metadata.committedAt (canonical committed)", async () => {
    seed.committedLeads = [{
      id: "lead-meta", name: "Riley", status: "qualifying", assignedAgentId: null,
      metadata: { committedAt: "2026-04-25T12:00:00Z" }, aiScore: 72,
      updatedAt: new Date("2026-04-25T12:00:00Z"), conversationState: null,
      ownershipState: "ai_owned", riskLevel: "medium",
    }];
    const { GET } = await import("@/app/api/overview/route");
    const body = await (await GET(new Request("http://localhost/api/overview"))).json();
    expect(body.committed_leads).toHaveLength(1);
    expect(body.committed_leads[0].id).toBe("lead-meta");
  });

  it("returns both leads when two rows are seeded", async () => {
    seed.committedLeads = [
      { id: "la", name: "Alex", status: "committed", assignedAgentId: null, metadata: {}, aiScore: 60, updatedAt: new Date(), conversationState: "committed", ownershipState: "ai_owned", riskLevel: "high" },
      { id: "lb", name: "Blair", status: "qualified", assignedAgentId: "agent-1", metadata: {}, aiScore: 75, updatedAt: new Date(), conversationState: "committed", ownershipState: "human_owned", riskLevel: "medium" },
    ];
    const { GET } = await import("@/app/api/overview/route");
    const body = await (await GET(new Request("http://localhost/api/overview"))).json();
    expect(body.committed_leads).toHaveLength(2);
    const ids = body.committed_leads.map((r: { id: string }) => r.id);
    expect(ids).toContain("la");
    expect(ids).toContain("lb");
  });
});

// ---------------------------------------------------------------------------
// 5. canonical_buckets parity: API output vs classifyLeadBucket
// ---------------------------------------------------------------------------

describe("GET /api/overview — canonical_buckets parity", () => {
  it("passes through seeded bucket counts in the response", async () => {
    seed.canonicalBuckets = {
      new_count: 3, ai_working: 7, awaiting_commitment: 2,
      committed_assigned: 4, committed_unassigned: 1,
      needs_human_review: 2, messaging_issues: 5,
    };
    const { GET } = await import("@/app/api/overview/route");
    const body = await (await GET(new Request("http://localhost/api/overview"))).json();
    expect(body.canonical_buckets.new).toBe(3);
    expect(body.canonical_buckets.ai_working).toBe(7);
    expect(body.canonical_buckets.awaiting_commitment).toBe(2);
    expect(body.canonical_buckets.committed_assigned).toBe(4);
    expect(body.canonical_buckets.committed_unassigned).toBe(1);
    expect(body.canonical_buckets.needs_human_review).toBe(2);
    expect(body.canonical_buckets.messaging_issues).toBe(5);
  });

  it("bucket counts align with classifyLeadBucket on representative leads", () => {
    const leads = [
      { status: "new" },
      { status: "qualifying", conversationState: "ai_conversing" },
      { status: "qualifying", conversationState: "ai_conversing" },
      { status: "qualifying", conversationState: "awaiting_commitment" },
      { status: "qualifying", conversationState: "awaiting_commitment" },
      { status: "committed", assignedAgentId: "a1", ownershipState: "ai_owned" },
      { status: "appointment", assignedAgentId: "a1", ownershipState: "ai_owned" },
      { status: "committed", assignedAgentId: null },
      { status: "human_review" },
      { status: "human_review" },
      { status: "dead" },
      { status: "lost" },
      { status: "qualifying", optedOut: true },
      { status: "do_not_contact" },
      { status: "do_not_contact" },
    ];
    const counts = { new: 0, ai_working: 0, awaiting_commitment: 0, committed_assigned: 0, committed_unassigned: 0, agent_working: 0, human_review: 0, messaging_issues: 0 };
    for (const lead of leads) {
      const bucket = classifyLeadBucket(lead);
      counts[bucket as keyof typeof counts]++;
    }
    expect(counts.new).toBe(1);
    expect(counts.ai_working).toBe(2);
    expect(counts.awaiting_commitment).toBe(2);
    expect(counts.committed_assigned).toBe(2);
    expect(counts.committed_unassigned).toBe(1);
    expect(counts.human_review).toBe(2);
    expect(counts.messaging_issues).toBe(5);
  });
});
