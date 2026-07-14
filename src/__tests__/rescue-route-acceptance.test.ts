import { describe, it, expect, vi, beforeEach } from "vitest";

const mockGetSession = vi.fn();
const mockBrokerage = { id: "brk-1", twilioFromNumber: "+15125551111" };
const mockGetBrokerageByUserEmail = vi.fn().mockResolvedValue(mockBrokerage);
const mockGetUserById = vi.fn().mockResolvedValue({ role: "owner" });

vi.mock("@/lib/auth", () => ({
  getSession: () => mockGetSession(),
}));

vi.mock("@/lib/db/queries", () => ({
  resolveBrokerage: () => Promise.resolve(mockBrokerage),
  getBrokerageByUserEmail: () => mockGetBrokerageByUserEmail(),
  getBrokerageById: () => Promise.resolve(mockBrokerage),
  getLeadById: () => Promise.resolve(null),
  insertMessage: vi.fn().mockResolvedValue({ id: "msg-1" }),
  updateLead: vi.fn().mockResolvedValue(undefined),
  getUserById: () => mockGetUserById(),
  getAgentsForBrokerage: vi.fn().mockResolvedValue([]),
}));

const dbState: {
  leads: Array<Record<string, unknown>>;
  inboundReplies: Array<{ leadId: string; createdAt: Date }>;
} = {
  leads: [],
  inboundReplies: [],
};

const dbSelectChain = () => ({
  from: () => ({
    where: () => ({
      leftJoin: () => ({
        orderBy: async () => dbState.leads,
      }),
      orderBy: async () => dbState.leads,
      then: (resolve: (v: unknown) => void) => resolve(dbState.leads),
    }),
    leftJoin: () => ({
      where: () => ({
        orderBy: async () => dbState.leads,
      }),
    }),
  }),
});

function leadsChain() {
  const node = {
    from: () => node,
    where: () => node,
    leftJoin: () => node,
    innerJoin: () => node,
    orderBy: () => node,
    limit: () => node,
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(dbState.leads).then(resolve, reject),
  } as unknown as Record<string, unknown>;
  return node as { from: () => unknown };
}

function repliesChain() {
  const result = Promise.resolve(dbState.inboundReplies.map((r) => ({ leadId: r.leadId })));
  return {
    from: () => ({
      innerJoin: () => ({
        where: () => result,
      }),
    }),
  };
}

vi.mock("@/lib/db", () => ({
  db: {
    select: () => leadsChain(),
    selectDistinct: () => repliesChain(),
    insert: () => ({ values: () => ({ returning: () => Promise.resolve([{ id: "run-1" }]) }) }),
    update: () => ({ set: () => ({ where: () => Promise.resolve(undefined) }) }),
  },
}));

import { GET } from "@/app/api/v2/rescue/route";

function makeStaleLead(id: string, budget: string | null, daysAgo = 45): Record<string, unknown> {
  const past = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return {
    id,
    brokerageId: "brk-1",
    phone: `+1512555${id.padStart(4, "0")}`,
    name: `Lead ${id}`,
    email: null,
    source: "test",
    status: "contacted",
    rescueStatus: "rescue_sent",
    rescueSentAt: new Date(Date.now() - 60 * 60 * 1000),
    reactivatedAt: null,
    rescueOutcome: null,
    consentStatus: "opted_in",
    consentedAt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000),
    optedOut: false,
    budget,
    lastContactAt: past,
    createdAt: past,
    updatedAt: new Date(),
    metadata: { lastRescueCampaign: { runId: "run-1", playbook: "30day_motivation_check", sentAt: past.toISOString() } },
    assignedAgentId: null,
  };
}

describe("Rescue route acceptance — full scenario via GET handler", () => {
  beforeEach(() => {
    mockGetSession.mockResolvedValue({
      userId: "user-1",
      email: "owner@test.com",
      role: "owner",
      effectiveRole: "owner",
      platformRole: "user",
      isDemo: false,
    });
    dbState.leads = [
      makeStaleLead("1", "$500k"),
      makeStaleLead("2", "$650k"),
      makeStaleLead("3", "$300k"),
      makeStaleLead("4", "$425k"),
      makeStaleLead("5", null),
    ];
    dbState.inboundReplies = [];
  });

  it("after launch: 5 reEngaged, 0 replied", async () => {
    const req = new Request("http://localhost/api/v2/rescue?statsOnly=1");
    const res = await GET(req as unknown as Parameters<typeof GET>[0]);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { success: boolean; data: { funnel: Record<string, { count: number; value: number }> } };
    expect(json.success).toBe(true);
    expect(json.data.funnel.reEngaged.count).toBe(5);
    expect(json.data.funnel.replied.count).toBe(0);
  });

  it("after 2 inbound replies: replied=2, reEngaged stays 5", async () => {
    dbState.inboundReplies = [
      { leadId: "1", createdAt: new Date() },
      { leadId: "2", createdAt: new Date() },
    ];
    const req = new Request("http://localhost/api/v2/rescue?statsOnly=1");
    const res = await GET(req as unknown as Parameters<typeof GET>[0]);
    const json = (await res.json()) as { success: boolean; data: { funnel: Record<string, { count: number; value: number }> }; error?: { message: string } };
    expect(json.success).toBe(true);
    expect(json.data.funnel.reEngaged.count).toBe(5);
    expect(json.data.funnel.replied.count).toBe(2);
    expect(json.data.funnel.replied.value).toBeGreaterThan(0);
  });

  it("when one replier reactivates and converts: closed=1", async () => {
    dbState.inboundReplies = [
      { leadId: "1", createdAt: new Date() },
      { leadId: "2", createdAt: new Date() },
    ];
    (dbState.leads[0] as Record<string, unknown>).rescueStatus = "reactivated";
    (dbState.leads[0] as Record<string, unknown>).status = "converted";
    const req = new Request("http://localhost/api/v2/rescue?statsOnly=1");
    const res = await GET(req as unknown as Parameters<typeof GET>[0]);
    const json = (await res.json()) as { success: boolean; data: { funnel: Record<string, { count: number; value: number }> } };
    expect(json.data.funnel.replied.count).toBe(2);
    expect(json.data.funnel.reactivated.count).toBe(1);
    expect(json.data.funnel.closed.count).toBe(1);
  });
});
