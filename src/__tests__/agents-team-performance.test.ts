import { describe, it, expect, vi, beforeEach } from "vitest";

const mockSelect = vi.fn();
const mockUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    select: (...a: unknown[]) => mockSelect(...a),
    update: (...a: unknown[]) => mockUpdate(...a),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

import { getAgentTeamPerformance, reassignAgentOpenLeads } from "@/lib/db/queries";

function chainable(finalValue: unknown) {
  const obj: Record<string, unknown> = {};
  const passthrough = () => obj;
  obj.select = passthrough;
  obj.from = passthrough;
  obj.where = passthrough;
  obj.leftJoin = passthrough;
  obj.groupBy = passthrough;
  obj.orderBy = passthrough;
  obj.limit = passthrough;
  obj.set = passthrough;
  obj.returning = () => Promise.resolve(finalValue);
  obj.then = (resolve: (v: unknown) => void) => {
    resolve(finalValue);
    return obj;
  };
  return obj;
}

describe("getAgentTeamPerformance", () => {
  it("computes conversion rate, response, activity score, capacity load, and dark/overload counts", async () => {
    const fastTopRow = {
      agentId: "a1",
      name: "Top Performer",
      email: "top@example.com",
      isActive: true,
      capacityPerDay: 8,
      routingWeight: 5,
      role: "agent",
      createdAt: new Date("2025-01-01"),
      assignedInWindow: 10,
      committedInWindow: 5, // 50% conversion
      avgResponseSeconds: 60, // well under SLA
      closedThisMonth: 4,
      lastMessageAt: new Date(Date.now() - 60_000).toISOString(),
      lastAssignedAt: new Date(Date.now() - 3_600_000).toISOString(),
      handoffsInWindow: 8,
      handoffsAccepted: 8,
      openLoad: 12, // 12 / (8*5) = 30% load
    };
    const darkRow = {
      agentId: "a2",
      name: "Dark Agent",
      email: "dark@example.com",
      isActive: true,
      capacityPerDay: 8,
      routingWeight: 5,
      role: "agent",
      createdAt: new Date("2025-01-01"),
      assignedInWindow: 4,
      committedInWindow: 0,
      avgResponseSeconds: null,
      closedThisMonth: 0,
      lastMessageAt: null,
      lastAssignedAt: new Date(Date.now() - 14 * 86400000).toISOString(),
      handoffsInWindow: 4,
      handoffsAccepted: 0,
      openLoad: 4,
    };
    const overloadedRow = {
      agentId: "a3",
      name: "Overloaded",
      email: "over@example.com",
      isActive: true,
      capacityPerDay: 4,
      routingWeight: 5,
      role: "agent",
      createdAt: new Date("2025-01-01"),
      assignedInWindow: 30,
      committedInWindow: 6, // 20% conversion
      avgResponseSeconds: 4000, // >> sla
      closedThisMonth: 2,
      lastMessageAt: new Date(Date.now() - 3600_000).toISOString(),
      lastAssignedAt: new Date(Date.now() - 3600_000).toISOString(),
      handoffsInWindow: 10,
      handoffsAccepted: 4,
      openLoad: 25, // 25 / (4*5) = 125% load
    };

    mockSelect.mockReturnValueOnce(chainable([fastTopRow, darkRow, overloadedRow]));

    const result = await getAgentTeamPerformance("brk-1", { windowDays: 30, callbackSlaMins: 30, darkAfterDays: 7 });

    expect(result.windowDays).toBe(30);
    expect(result.callbackSlaMins).toBe(30);
    expect(result.agents).toHaveLength(3);

    const top = result.agents.find((a) => a.agentId === "a1")!;
    expect(top.conversionRate).toBe(50);
    expect(top.handoffAcceptanceRate).toBe(100);
    expect(top.activityScore).toBeGreaterThanOrEqual(70);
    expect(top.openLoad).toBe(12);
    expect(top.loadPct).toBeLessThan(100);

    const dark = result.agents.find((a) => a.agentId === "a2")!;
    expect(dark.daysSinceLastActive).toBeGreaterThanOrEqual(7);
    expect(dark.handoffAcceptanceRate).toBe(0);
    expect(dark.conversionRate).toBe(0);
    expect(dark.activityScore).toBeLessThan(40);

    const over = result.agents.find((a) => a.agentId === "a3")!;
    expect(over.loadPct).toBeGreaterThan(100);
    expect(over.avgResponseSeconds).toBe(4000);

    expect(result.capacity.agentsActive).toBe(3);
    expect(result.capacity.agentsOverloaded).toBe(1);
    expect(result.capacity.agentsDark).toBe(1);
    expect(result.capacity.totalCapacity).toBe((8 + 8 + 4) * 5);
    expect(result.capacity.totalLoad).toBe(12 + 4 + 25);
  });

  it("excludes inactive agents from capacity totals", async () => {
    const inactive = {
      agentId: "i1",
      name: "Inactive",
      email: "i@example.com",
      isActive: false,
      capacityPerDay: 8,
      routingWeight: 5,
      role: "agent",
      createdAt: new Date(),
      assignedInWindow: 0,
      committedInWindow: 0,
      avgResponseSeconds: null,
      closedThisMonth: 0,
      lastMessageAt: null,
      lastAssignedAt: null,
      handoffsInWindow: 0,
      handoffsAccepted: 0,
      openLoad: 0,
    };
    mockSelect.mockReturnValueOnce(chainable([inactive]));
    const r = await getAgentTeamPerformance("brk-1");
    expect(r.capacity.agentsActive).toBe(0);
    expect(r.capacity.totalCapacity).toBe(0);
  });
});

describe("reassignAgentOpenLeads", () => {
  it("moves open leads to a target agent when the target is in the same brokerage", async () => {
    mockSelect
      .mockReturnValueOnce(chainable([{ id: "lead-1" }, { id: "lead-2" }]))
      .mockReturnValueOnce(chainable([{ id: "target-agent" }]));
    mockUpdate.mockReturnValueOnce(chainable([{ id: "lead-1" }, { id: "lead-2" }]));

    const result = await reassignAgentOpenLeads("brk-1", "from-agent", { toAgentId: "target-agent" });
    expect(result.reassigned).toBe(2);
    expect(result.toAgentId).toBe("target-agent");
  });

  it("falls back to team queue (null) when target agent is not in the brokerage", async () => {
    mockSelect
      .mockReturnValueOnce(chainable([{ id: "lead-1" }]))
      .mockReturnValueOnce(chainable([])); // target not found
    mockUpdate.mockReturnValueOnce(chainable([{ id: "lead-1" }]));

    const result = await reassignAgentOpenLeads("brk-1", "from-agent", { toAgentId: "wrong" });
    expect(result.reassigned).toBe(1);
    expect(result.toAgentId).toBeNull();
  });

  it("returns zero when there are no open leads", async () => {
    mockSelect.mockReturnValueOnce(chainable([]));
    const result = await reassignAgentOpenLeads("brk-1", "from-agent", { toAgentId: null });
    expect(result.reassigned).toBe(0);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
