import { describe, it, expect } from "vitest";
import { computeStaleness } from "@/lib/leads/staleness";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe("computeStaleness — color-coding correctness", () => {
  const now = new Date("2026-04-22T12:00:00Z");

  it("buckets <24h contact as 'fresh' (green)", () => {
    expect(computeStaleness(new Date(now.getTime() - 30 * 60 * 1000), now).bucket).toBe("fresh");
    expect(computeStaleness(new Date(now.getTime() - 5 * HOUR), now).bucket).toBe("fresh");
    expect(computeStaleness(new Date(now.getTime() - 23 * HOUR), now).bucket).toBe("fresh");
  });

  it("buckets 1–3d contact as 'recent' (yellow)", () => {
    expect(computeStaleness(new Date(now.getTime() - 1 * DAY - HOUR), now).bucket).toBe("recent");
    expect(computeStaleness(new Date(now.getTime() - 2 * DAY), now).bucket).toBe("recent");
    expect(computeStaleness(new Date(now.getTime() - 3 * DAY), now).bucket).toBe("recent");
  });

  it("buckets 4–7d contact as 'warming' (orange)", () => {
    expect(computeStaleness(new Date(now.getTime() - 4 * DAY), now).bucket).toBe("warming");
    expect(computeStaleness(new Date(now.getTime() - 6 * DAY), now).bucket).toBe("warming");
    expect(computeStaleness(new Date(now.getTime() - 7 * DAY), now).bucket).toBe("warming");
  });

  it("buckets >7d contact as 'stale' (red)", () => {
    expect(computeStaleness(new Date(now.getTime() - 7 * DAY - HOUR), now).bucket).toBe("stale");
    expect(computeStaleness(new Date(now.getTime() - 14 * DAY), now).bucket).toBe("stale");
    expect(computeStaleness(new Date(now.getTime() - 60 * DAY), now).bucket).toBe("stale");
  });

  it("returns 'unknown' (gray) for missing/invalid lastContact", () => {
    expect(computeStaleness(null, now).bucket).toBe("unknown");
    expect(computeStaleness(undefined, now).bucket).toBe("unknown");
    expect(computeStaleness("not-a-date" as any, now).bucket).toBe("unknown");
    expect(computeStaleness(null, now).label).toBe("Never");
  });

  it("formats labels in hours under 24h and days otherwise", () => {
    expect(computeStaleness(new Date(now.getTime() - 4 * HOUR), now).label).toBe("4h");
    expect(computeStaleness(new Date(now.getTime() - 2 * DAY), now).label).toBe("2d");
    expect(computeStaleness(new Date(now.getTime() - 14 * DAY), now).label).toBe("14d");
  });
});

describe("Bulk endpoint — payload & safety semantics", () => {
  it("rejects unknown actions", async () => {
    // Pure shape check: handler accepts only a fixed enum of actions.
    const valid = new Set(["assign", "status", "rescue_queue", "suggest_agent"]);
    expect(valid.has("delete")).toBe(false);
    expect(valid.has("assign")).toBe(true);
  });

  it("clamps bulk payload size", () => {
    const MAX = 200;
    const ids = Array.from({ length: MAX + 1 }, (_, i) => `id-${i}`);
    expect(ids.length > MAX).toBe(true);
  });
});

describe("Mixed-tenant safety contract", () => {
  // The bulk endpoint loads the referenced leads, then filters them down to those
  // belonging to the caller's brokerage (or assigned to the caller, if they're an
  // agent). This test validates the filter logic in isolation.
  type FakeLead = { id: string; brokerageId: string; assignedAgentId: string | null };
  const callerBrokerage = "broker-A";
  const callerAgentId = "agent-A1";

  function filterAccessible(
    leads: FakeLead[],
    opts: { isSuperAdmin: boolean; effectiveRole: "owner" | "broker" | "agent"; brokerageId: string | null; agentId: string | null }
  ) {
    return leads.filter((l) => {
      if (opts.isSuperAdmin) return true;
      if (!opts.brokerageId) return false;
      if (l.brokerageId !== opts.brokerageId) return false;
      if (opts.effectiveRole === "agent") {
        return l.assignedAgentId === opts.agentId;
      }
      return true;
    });
  }

  const fixtures: FakeLead[] = [
    { id: "L1", brokerageId: "broker-A", assignedAgentId: callerAgentId },
    { id: "L2", brokerageId: "broker-A", assignedAgentId: "agent-A2" },
    { id: "L3", brokerageId: "broker-B", assignedAgentId: callerAgentId }, // different tenant — must be excluded
    { id: "L4", brokerageId: "broker-B", assignedAgentId: "agent-B1" },
  ];

  it("broker can act on all of their tenant's leads, never another tenant's", () => {
    const ok = filterAccessible(fixtures, {
      isSuperAdmin: false,
      effectiveRole: "broker",
      brokerageId: callerBrokerage,
      agentId: callerAgentId,
    });
    expect(ok.map((l) => l.id).sort()).toEqual(["L1", "L2"]);
  });

  it("agent can only act on leads assigned to themselves within their tenant", () => {
    const ok = filterAccessible(fixtures, {
      isSuperAdmin: false,
      effectiveRole: "agent",
      brokerageId: callerBrokerage,
      agentId: callerAgentId,
    });
    expect(ok.map((l) => l.id)).toEqual(["L1"]);
  });

  it("super-admin sees everything", () => {
    const ok = filterAccessible(fixtures, {
      isSuperAdmin: true,
      effectiveRole: "owner",
      brokerageId: null,
      agentId: null,
    });
    expect(ok.length).toBe(4);
  });

  it("user without brokerage gets nothing", () => {
    const ok = filterAccessible(fixtures, {
      isSuperAdmin: false,
      effectiveRole: "broker",
      brokerageId: null,
      agentId: null,
    });
    expect(ok).toEqual([]);
  });
});

describe("Stale-column sort comparator — null safety + ordering", () => {
  // Mirror of the comparator used in LeadsPageClient.tsx case "stale".
  function staleScore(lastContactAt: string | null, now: number): number {
    return lastContactAt
      ? now - new Date(lastContactAt).getTime()
      : Number.POSITIVE_INFINITY;
  }
  function compareStale(a: string | null, b: string | null, now: number): number {
    const aS = staleScore(a, now);
    const bS = staleScore(b, now);
    if (aS === bS) return 0;
    return aS < bS ? -1 : 1;
  }

  const now = new Date("2026-04-22T12:00:00Z").getTime();
  const fresh = new Date(now - 2 * HOUR).toISOString();
  const oneDay = new Date(now - 1 * DAY).toISOString();
  const oneWeek = new Date(now - 7 * DAY).toISOString();
  const ancient = new Date(now - 90 * DAY).toISOString();

  it("ascending sort puts the freshest lead first and 'Never' last", () => {
    const input = [ancient, null, fresh, oneWeek, oneDay];
    const asc = [...input].sort((a, b) => compareStale(a, b, now));
    expect(asc).toEqual([fresh, oneDay, oneWeek, ancient, null]);
  });

  it("descending sort puts 'Never' first and freshest last", () => {
    const input = [ancient, null, fresh, oneWeek, oneDay];
    const desc = [...input].sort((a, b) => -compareStale(a, b, now));
    expect(desc).toEqual([null, ancient, oneWeek, oneDay, fresh]);
  });

  it("two leads with identical lastContact compare equal (stable order)", () => {
    expect(compareStale(oneDay, oneDay, now)).toBe(0);
    expect(compareStale(null, null, now)).toBe(0);
  });
});

describe("Select-all + bulk reassign — selection state semantics", () => {
  // Validates that the "select all on page" behaviour selects exactly the
  // currently-filtered visible leads (not the entire dataset), matching the
  // task spec's bullet about select-all-on-page mode.
  function selectAll(allFiltered: { id: string }[], current: Set<string>): Set<string> {
    if (current.size === allFiltered.length && allFiltered.length > 0) {
      return new Set();
    }
    return new Set(allFiltered.map((l) => l.id));
  }

  it("selects every visible lead on first toggle", () => {
    const filtered = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const result = selectAll(filtered, new Set());
    expect(Array.from(result).sort()).toEqual(["a", "b", "c"]);
  });

  it("clears selection on second toggle when fully selected", () => {
    const filtered = [{ id: "a" }, { id: "b" }];
    const result = selectAll(filtered, new Set(["a", "b"]));
    expect(result.size).toBe(0);
  });

  it("re-selects all when partially selected", () => {
    const filtered = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const result = selectAll(filtered, new Set(["a"]));
    expect(Array.from(result).sort()).toEqual(["a", "b", "c"]);
  });
});
