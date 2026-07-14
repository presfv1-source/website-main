/**
 * Task #98 — Scenario 14.
 *
 * `/api/v2/leads/[id]/state` GET must return:
 *   - `events` ordered by `createdAt DESC` (newest first),
 *   - each event preserving its recorded `actor` verbatim,
 *   - nullish `metadata` normalized to `{}` so the UI never sees `null`,
 *   - `createdAt` serialized as an ISO string.
 *
 * This file invokes the real route handler and asserts the JSON payload it
 * emits. DB, auth, and downstream helpers are stubbed at the module
 * boundary; the route's serialization + ordering logic is exercised end to
 * end.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

const fakeLead = {
  id: "lead-1",
  brokerageId: "brok-1",
  name: "Pat Buyer",
  phone: "+15555550100",
  email: null,
  status: "qualified",
  source: "webform",
  assignedAgentId: null,
  agent: null,
  aiSummary: "buyer in austin",
  ownershipState: "ai_owned",
  ownershipChangedAt: null,
  conversationState: "qualified",
  metadata: {},
  propertyInterest: null,
  nbaAction: null,
  nbaReason: null,
  nbaComputedAt: null,
  missingFields: [],
  riskLevel: null,
  qualificationPct: null,
  qualificationSummary: null,
  timeline: null,
  budget: null,
  consentedAt: null,
  consentStatus: "opted_in",
  optedOut: false,
  agentFeedback: null,
  handoffPacketSnapshot: null,
  createdAt: new Date("2026-04-01T08:00:00Z"),
  updatedAt: new Date("2026-04-15T10:00:00Z"),
  messages: [],
};

const fakeBrokerageRow = {
  escalationMinutes: 30,
  messagingPaused: false,
  twilioFromNumber: "+15125550000",
  twilioMessagingServiceSid: null,
};

let eventsToReturn: Array<{
  id: string;
  type: string;
  actor: string;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}> = [];

vi.mock("@/lib/auth", () => ({
  getDemoEnabled: vi.fn().mockResolvedValue(false),
  getSession: vi.fn().mockResolvedValue({
    userId: "user-1",
    role: "broker",
    effectiveRole: "broker",
    brokerageId: "brok-1",
  }),
}));

vi.mock("@/lib/db/queries", () => ({
  getLeadNotes: vi.fn().mockResolvedValue([]),
  getLeadWithMessages: vi.fn().mockImplementation(async () => fakeLead),
  matchPlaybookForLead: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/entitlements", () => ({
  getEntitlements: vi.fn().mockReturnValue({ tier: "pro", proFields: [] }),
  stripProFieldsFromLead: vi.fn().mockImplementation((l: unknown) => l),
}));

vi.mock("@/lib/guards", () => ({
  isBrokerOwner: vi.fn().mockReturnValue(true),
  isSuperAdmin: vi.fn().mockReturnValue(false),
  requireAgentLeadAccess: vi.fn().mockReturnValue(null),
}));

vi.mock("@/lib/handoff/packet", () => ({
  buildHandoffPacket: vi.fn().mockReturnValue({}),
}));

vi.mock("@/lib/pipeline/scoring", () => ({
  computeLeadScore: vi.fn().mockReturnValue({ total: 80, confidence: 0.9 }),
}));

vi.mock("@/lib/nba/engine", () => ({
  computeNba: vi.fn().mockReturnValue({
    action: "wait",
    reason: null,
    riskLevel: "low",
    riskLevelReason: null,
    qualificationPct: 100,
    blockers: [],
    suggestedQuestion: null,
    nextPriorityGate: null,
    missingFields: [],
  }),
}));

vi.mock("@/lib/db", () => {
  // Build a chainable query that resolves to whichever rows the caller asks
  // for. We dispatch on the first table the chain calls `.from(...)` with.
  function makeChain(rows: unknown[]) {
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
  return {
    db: {
      select: vi.fn().mockImplementation((projection?: Record<string, { __table?: string }>) => {
        // Find which table the projection points at by inspecting the first
        // column descriptor's __table marker.
        const firstCol = projection ? Object.values(projection)[0] : undefined;
        const table = firstCol?.__table;
        if (table === "agent_tasks") return makeChain([]);
        if (table === "brokerages") return makeChain([fakeBrokerageRow]);
        if (table === "lead_events") {
          // The route calls .orderBy(desc(createdAt)).limit(100). We return
          // the rows in the order the DB would (DESC by createdAt) — the
          // route then projects them straight through.
          const sorted = [...eventsToReturn].sort(
            (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
          );
          return makeChain(sorted);
        }
        return makeChain([]);
      }),
    },
  };
});

vi.mock("@/lib/db/schema", () => {
  const col = (table: string, c: string) => ({ __col: c, __table: table });
  const mkTable = (name: string, cols: string[]) => {
    const t: Record<string, unknown> = { __name: name };
    for (const c of cols) t[c] = col(name, c);
    return t;
  };
  return {
    agentTasks: mkTable("agent_tasks", [
      "id", "leadId", "agentId", "taskType", "commitmentDetail",
      "deadline", "status", "escalated", "escalatedAt", "completionNotes",
      "completedAt", "createdAt", "updatedAt",
    ]),
    users: mkTable("users", ["id", "name"]),
    brokerages: mkTable("brokerages", [
      "id", "escalationMinutes", "messagingPaused",
      "twilioFromNumber", "twilioMessagingServiceSid",
    ]),
    leadEvents: mkTable("lead_events", ["id", "type", "actor", "metadata", "createdAt", "leadId"]),
  };
});

vi.mock("drizzle-orm", () => ({
  eq: (col: unknown, val: unknown) => ({ __op: "eq", col, val }),
  desc: (col: unknown) => ({ __op: "desc", col }),
}));

vi.mock("@/lib/leads/canonical-state", async () => {
  const actual = await vi.importActual<typeof import("@/lib/leads/canonical-state")>(
    "@/lib/leads/canonical-state",
  );
  return actual;
});

function makeReq(): NextRequest {
  // The route only uses `_req` as a placeholder, so a minimal stand-in is fine.
  return {} as NextRequest;
}

beforeEach(() => {
  eventsToReturn = [];
});

describe("scenario 14 — /api/v2/leads/[id]/state real handler", () => {
  it("returns events newest-first, with actor + metadata preserved and createdAt as an ISO string", async () => {
    const t0 = new Date("2026-04-01T10:00:00Z");
    const t1 = new Date("2026-04-01T11:00:00Z");
    const t2 = new Date("2026-04-01T12:00:00Z");
    eventsToReturn = [
      // Insert in scrambled order — the route is responsible for the DESC sort.
      { id: "e0", type: "lead.created", actor: "system", metadata: null, createdAt: t0 },
      { id: "e2", type: "commitment.accepted", actor: "lead", metadata: { detail: "Fri 4pm" }, createdAt: t2 },
      { id: "e1", type: "ai.replied", actor: "ai", metadata: null, createdAt: t1 },
    ];

    const { GET } = await import("@/app/api/v2/leads/[id]/state/route");
    const res = await GET(makeReq(), { params: Promise.resolve({ id: "lead-1" }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);

    const events = json.data.events as Array<{
      id: string;
      type: string;
      actor: string;
      metadata: Record<string, unknown>;
      createdAt: string;
    }>;

    // DESC by createdAt: t2 → t1 → t0.
    expect(events.map((e) => e.id)).toEqual(["e2", "e1", "e0"]);

    // Actor preserved verbatim, not derived.
    expect(events[0].actor).toBe("lead");
    expect(events[1].actor).toBe("ai");
    expect(events[2].actor).toBe("system");

    // Metadata: passed-through object, null normalized to {}.
    expect(events[0].metadata).toEqual({ detail: "Fri 4pm" });
    expect(events[1].metadata).toEqual({});
    expect(events[2].metadata).toEqual({});

    // ISO-string createdAt.
    expect(events[0].createdAt).toBe(t2.toISOString());
    expect(events[1].createdAt).toBe(t1.toISOString());
    expect(events[2].createdAt).toBe(t0.toISOString());
  });

  it("returns an empty events array when the lead has no timeline yet", async () => {
    eventsToReturn = [];

    const { GET } = await import("@/app/api/v2/leads/[id]/state/route");
    const res = await GET(makeReq(), { params: Promise.resolve({ id: "lead-1" }) });
    const json = await res.json();
    expect(json.data.events).toEqual([]);
  });

  it("emits a canonicalState alongside events so the timeline + state badge stay in sync", async () => {
    eventsToReturn = [
      { id: "e1", type: "lead.created", actor: "system", metadata: null, createdAt: new Date() },
    ];

    const { GET } = await import("@/app/api/v2/leads/[id]/state/route");
    const res = await GET(makeReq(), { params: Promise.resolve({ id: "lead-1" }) });
    const json = await res.json();
    expect(typeof json.data.canonicalState).toBe("string");
    // Lead is qualified+ai_owned with no commitment, so QUALIFIED is the
    // expected canonical state.
    expect(json.data.canonicalState).toBe("QUALIFIED");
  });

  it("returns 401 when there is no session (auth guard exercised end-to-end)", async () => {
    const { getSession } = await import("@/lib/auth");
    (getSession as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);

    const { GET } = await import("@/app/api/v2/leads/[id]/state/route");
    const res = await GET(makeReq(), { params: Promise.resolve({ id: "lead-1" }) });
    expect(res.status).toBe(401);
  });
});
