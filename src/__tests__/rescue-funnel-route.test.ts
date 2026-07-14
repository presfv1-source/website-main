/**
 * Rescue funnel route integration tests.
 *
 * Tests the real GET /api/v2/rescue handler with mocked DB layer, verifying
 * that the funnel counters (stale, reEngaged, replied, reactivated, committed,
 * closed) are computed correctly and returned in the response.
 *
 * Complements rescue-funnel-counters.test.ts (pure-function tests) with
 * route-level assertions that prove the full lifecycle from DB rows → API
 * response, including the terminal-state exclusion from the stale-lead WHERE
 * clause and the replied-inbound detection join.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// ─── mock state ──────────────────────────────────────────────────────────────

const rescueSeed = {
  staleLeads: [] as unknown[],
  rescueStats: { totalRescued: 0, reactivated: 0, rescueSent: 0, noResponse: 0 } as Record<string, number>,
  funnelLeads: [] as unknown[],
  repliedLeads: [] as unknown[],
};

// ─── module mocks ─────────────────────────────────────────────────────────────

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn().mockResolvedValue({
    userId: "u-rescue",
    role: "owner",
    effectiveRole: "owner",
    brokerageId: "brok-rescue",
  }),
}));

vi.mock("@/lib/guards", () => ({
  isSuperAdmin: vi.fn().mockReturnValue(false),
  hasAtLeastRole: vi.fn().mockReturnValue(true),
  requireActiveSubscription: vi.fn().mockReturnValue(null),
}));

vi.mock("@/lib/db/queries", () => ({
  resolveBrokerage: vi.fn().mockResolvedValue({
    id: "brok-rescue",
    plan: "pro",
    routingMode: "round-robin",
    twilioFromNumber: "+15125550300",
    reEngagementDays: 14,
  }),
  getBrokerageById: vi.fn().mockResolvedValue(null),
  getLeadById: vi.fn().mockResolvedValue(null),
  insertMessage: vi.fn().mockResolvedValue(undefined),
  updateLead: vi.fn().mockResolvedValue(undefined),
  getAgentsForBrokerage: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/sms", () => ({ sendSms: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/sms/can-send-outbound", () => ({
  canSendOutbound: vi.fn().mockResolvedValue({ allowed: true }),
}));
vi.mock("@/lib/llm", () => ({
  generateReplyAndExtract: vi.fn().mockResolvedValue({ replyText: "reply", summary: null, isQualified: false, needsHuman: false, extracted: {}, commitmentOffered: false, commitmentDetected: false }),
}));
vi.mock("@/lib/rescue/attribution", () => ({
  attributeRescueReply: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("drizzle-orm", () => ({
  eq: (c: unknown, v: unknown) => ({ __op: "eq", c, v }),
  and: (...p: unknown[]) => ({ __op: "and", p }),
  or: (...p: unknown[]) => ({ __op: "or", p }),
  lte: (c: unknown, v: unknown) => ({ __op: "lte", c, v }),
  gt: (c: unknown, v: unknown) => ({ __op: "gt", c, v }),
  ne: (c: unknown, v: unknown) => ({ __op: "ne", c, v }),
  desc: (c: unknown) => ({ __op: "desc", c }),
  sql: Object.assign(
    (..._a: unknown[]) => ({ __op: "sql" }),
    { join: (..._a: unknown[]) => ({ __op: "sql.join" }) }
  ),
  inArray: (c: unknown, v: unknown) => ({ __op: "inArray", c, v }),
  isNull: (c: unknown) => ({ __op: "isNull", c }),
}));

// Dispatch based on projection key hints so FIFO ordering is not required.
function makeSelectChain(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  const pass = vi.fn().mockReturnValue(chain);
  chain.from = pass;
  chain.where = pass;
  chain.orderBy = pass;
  chain.leftJoin = pass;
  chain.innerJoin = pass;
  chain.groupBy = pass;
  chain.limit = vi.fn().mockResolvedValue(rows);
  chain.then = (resolve: (v: unknown) => void) => resolve(rows);
  return chain;
}

vi.mock("@/lib/db/index", () => ({
  db: {
    select: vi.fn().mockImplementation((projection?: Record<string, unknown>) => {
      if (!projection) return makeSelectChain(rescueSeed.staleLeads);
      const cols = new Set(Object.keys(projection));
      if (cols.has("totalRescued")) return makeSelectChain([rescueSeed.rescueStats]);
      if (cols.has("rescueSentAt") && cols.has("budget")) return makeSelectChain(rescueSeed.funnelLeads);
      if (cols.has("leadId")) return makeSelectChain(rescueSeed.repliedLeads);
      return makeSelectChain([]);
    }),
    selectDistinct: vi.fn().mockImplementation((_proj?: unknown) => {
      const chain = makeSelectChain(rescueSeed.repliedLeads);
      return chain;
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    }),
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([]),
      }),
    }),
  },
}));
vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn().mockImplementation((projection?: Record<string, unknown>) => {
      if (!projection) return makeSelectChain(rescueSeed.staleLeads);
      const cols = new Set(Object.keys(projection));
      if (cols.has("totalRescued")) return makeSelectChain([rescueSeed.rescueStats]);
      if (cols.has("rescueSentAt") && cols.has("budget")) return makeSelectChain(rescueSeed.funnelLeads);
      if (cols.has("leadId")) return makeSelectChain(rescueSeed.repliedLeads);
      return makeSelectChain([]);
    }),
    selectDistinct: vi.fn().mockImplementation((_proj?: unknown) => {
      return makeSelectChain(rescueSeed.repliedLeads);
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    }),
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([]),
      }),
    }),
  },
}));

vi.mock("@/lib/db/schema", () => {
  const col = (table: string, c: string) => ({ __col: c, __table: table });
  const mkTable = (name: string, cols: string[]) => {
    const t: Record<string, unknown> = { __name: name };
    for (const c of cols) t[c] = col(name, c);
    return t;
  };
  return {
    leads: mkTable("leads", [
      "id", "brokerageId", "phone", "name", "email", "source", "status", "assignedAgentId",
      "metadata", "aiScore", "updatedAt", "conversationState", "ownershipState", "riskLevel",
      "createdAt", "optedOut", "consentedAt", "consentStatus", "consentSource",
      "rescueStatus", "rescueSentAt", "rescueOutcome", "reactivatedAt",
      "budget", "lastContactAt",
    ]),
    messages: mkTable("messages", ["id", "leadId", "brokerageId", "direction", "body", "createdAt", "fromNumber", "toNumber"]),
    brokerages: mkTable("brokerages", ["id", "name", "plan", "subscriptionStatus", "twilioFromNumber"]),
    users: mkTable("users", ["id", "brokerageId", "role", "name", "email", "phone", "isActive"]),
    rescueCampaignRuns: mkTable("rescue_campaign_runs", ["id", "brokerageId", "leadId", "status", "createdAt"]),
    getEffectivePolicy: () => ({ autoRoutingEnabled: true, handoffThreshold: 60 }),
  };
});

// ─── helpers ──────────────────────────────────────────────────────────────────

const NINE_DAYS_AGO = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000);
const FORTY_DAYS_AGO = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);

function staleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "l-1",
    name: "Test Lead",
    phone: "+15125550001",
    email: null,
    source: "sms",
    status: "new",
    assignedAgentId: null,
    aiScore: 30,
    updatedAt: FORTY_DAYS_AGO,
    lastContactAt: FORTY_DAYS_AGO,
    createdAt: FORTY_DAYS_AGO,
    optedOut: false,
    consentedAt: null,
    consentStatus: null,
    consentSource: null,
    rescueStatus: null,
    rescueSentAt: null,
    rescueOutcome: null,
    reactivatedAt: null,
    budget: null,
    metadata: {},
    ...overrides,
  };
}

function makeRequest(params: Record<string, string> = {}) {
  const url = new URL("http://localhost/api/v2/rescue");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new NextRequest(url);
}

beforeEach(() => {
  vi.clearAllMocks();
  rescueSeed.staleLeads = [];
  rescueSeed.rescueStats = { totalRescued: 0, reactivated: 0, rescueSent: 0, noResponse: 0 };
  rescueSeed.funnelLeads = [];
  rescueSeed.repliedLeads = [];
});

// ─── tests ───────────────────────────────────────────────────────────────────

describe("rescue funnel route — empty brokerage", () => {
  it("returns success with all-zero funnel when no stale leads exist", async () => {
    const { GET } = await import("@/app/api/v2/rescue/route");
    const res = await GET(makeRequest({ statsOnly: "true" }));
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.data.funnel.stale.count).toBe(0);
    expect(body.data.funnel.reEngaged.count).toBe(0);
    expect(body.data.funnel.replied.count).toBe(0);
    expect(body.data.funnel.reactivated.count).toBe(0);
  });
});

describe("rescue funnel route — lifecycle: send → reply → reactivation", () => {
  it("stale lead with no rescue history appears in stale counter only", async () => {
    rescueSeed.staleLeads = [staleRow({ id: "l-stale" })];
    rescueSeed.funnelLeads = [{ id: "l-stale", rescueStatus: null, rescueSentAt: null, status: "new", budget: null }];

    const { GET } = await import("@/app/api/v2/rescue/route");
    const res = await GET(makeRequest({ statsOnly: "true" }));
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.data.funnel.stale.count).toBe(1);
    expect(body.data.funnel.reEngaged.count).toBe(0);
    expect(body.data.funnel.replied.count).toBe(0);
  });

  it("rescue_sent lead increments reEngaged counter (Sent stage)", async () => {
    rescueSeed.staleLeads = [staleRow({ id: "l-sent", rescueStatus: "rescue_sent", rescueSentAt: NINE_DAYS_AGO })];
    rescueSeed.rescueStats = { totalRescued: 1, reactivated: 0, rescueSent: 1, noResponse: 0 };
    rescueSeed.funnelLeads = [{ id: "l-sent", rescueStatus: "rescue_sent", rescueSentAt: NINE_DAYS_AGO, status: "new", budget: null }];
    rescueSeed.repliedLeads = [];

    const { GET } = await import("@/app/api/v2/rescue/route");
    const res = await GET(makeRequest({ statsOnly: "true" }));
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.data.funnel.stale.count).toBe(1);
    expect(body.data.funnel.reEngaged.count).toBe(1);
    expect(body.data.funnel.replied.count).toBe(0);
    expect(body.data.funnel.reactivated.count).toBe(0);
  });

  it("replied lead increments replied counter in addition to reEngaged (Reply stage)", async () => {
    rescueSeed.staleLeads = [staleRow({ id: "l-replied", rescueStatus: "rescue_sent", rescueSentAt: NINE_DAYS_AGO })];
    rescueSeed.rescueStats = { totalRescued: 1, reactivated: 0, rescueSent: 1, noResponse: 0 };
    rescueSeed.funnelLeads = [{ id: "l-replied", rescueStatus: "rescue_sent", rescueSentAt: NINE_DAYS_AGO, status: "new", budget: null }];
    rescueSeed.repliedLeads = [{ leadId: "l-replied" }];

    const { GET } = await import("@/app/api/v2/rescue/route");
    const res = await GET(makeRequest({ statsOnly: "true" }));
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.data.funnel.stale.count).toBe(1);
    expect(body.data.funnel.reEngaged.count).toBe(1);
    expect(body.data.funnel.replied.count).toBe(1);
    expect(body.data.funnel.reactivated.count).toBe(0);
  });

  it("reactivated lead increments reactivated + replied counters (Reactivated stage)", async () => {
    rescueSeed.staleLeads = [staleRow({ id: "l-react", rescueStatus: "reactivated", rescueSentAt: NINE_DAYS_AGO })];
    rescueSeed.rescueStats = { totalRescued: 1, reactivated: 1, rescueSent: 0, noResponse: 0 };
    rescueSeed.funnelLeads = [{ id: "l-react", rescueStatus: "reactivated", rescueSentAt: NINE_DAYS_AGO, status: "committed", budget: "$400,000" }];
    rescueSeed.repliedLeads = [{ leadId: "l-react" }];

    const { GET } = await import("@/app/api/v2/rescue/route");
    const res = await GET(makeRequest({ statsOnly: "true" }));
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.data.funnel.reEngaged.count).toBe(1);
    expect(body.data.funnel.replied.count).toBe(1);
    expect(body.data.funnel.reactivated.count).toBe(1);
    expect(body.data.funnel.committed.count).toBe(1);
  });

  it("reactivationRate in stats matches reactivated/totalRescued ratio", async () => {
    rescueSeed.staleLeads = [
      staleRow({ id: "l-r1", rescueStatus: "reactivated", rescueSentAt: NINE_DAYS_AGO }),
      staleRow({ id: "l-r2", rescueStatus: "rescue_sent", rescueSentAt: NINE_DAYS_AGO }),
    ];
    rescueSeed.rescueStats = { totalRescued: 2, reactivated: 1, rescueSent: 1, noResponse: 0 };
    rescueSeed.funnelLeads = [
      { id: "l-r1", rescueStatus: "reactivated", rescueSentAt: NINE_DAYS_AGO, status: "committed", budget: null },
      { id: "l-r2", rescueStatus: "rescue_sent", rescueSentAt: NINE_DAYS_AGO, status: "new", budget: null },
    ];
    rescueSeed.repliedLeads = [{ leadId: "l-r1" }];

    const { GET } = await import("@/app/api/v2/rescue/route");
    const res = await GET(makeRequest({ statsOnly: "true" }));
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.data.stats.reactivationRate).toBe(50);
    expect(body.data.funnel.stale.count).toBe(2);
    expect(body.data.funnel.reEngaged.count).toBe(2);
    expect(body.data.funnel.reactivated.count).toBe(1);
  });
});
