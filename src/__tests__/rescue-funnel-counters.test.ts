/**
 * Rescue funnel counter unit tests.
 *
 * `computeRescueFunnel` is a pure function — no mocks required.
 * These tests pin the exact counter and value semantics so regressions
 * in bucketing logic (e.g. a stale lead being counted as re-engaged) are
 * caught immediately.
 */

import { describe, it, expect } from "vitest";
import { computeRescueFunnel, type FunnelLead } from "@/lib/rescue/funnel";

const NOW = new Date("2026-01-10T12:00:00Z");
const NINE_DAYS_AGO = new Date("2026-01-01T12:00:00Z");

function lead(overrides: Partial<FunnelLead> & { id: string }): FunnelLead {
  return {
    rescueStatus: null,
    rescueSentAt: null,
    status: "new",
    budget: null,
    ...overrides,
  };
}

describe("computeRescueFunnel — stale counter", () => {
  it("counts every stale lead regardless of rescue status", () => {
    const stale = [lead({ id: "a" }), lead({ id: "b" }), lead({ id: "c" })];
    const result = computeRescueFunnel(stale, stale, new Set());
    expect(result.stale.count).toBe(3);
  });

  it("stale value falls back to the default average commission for a null-budget lead", () => {
    const stale = [lead({ id: "x", budget: null })];
    const result = computeRescueFunnel(stale, stale, new Set());
    expect(result.stale.value).toBeGreaterThan(0);
  });

  it("stale value accumulates projected values from budget strings", () => {
    const stale = [lead({ id: "v", budget: "$500,000" })];
    const result = computeRescueFunnel(stale, stale, new Set());
    expect(result.stale.value).toBeGreaterThan(0);
  });
});

describe("computeRescueFunnel — re-engaged counter", () => {
  it("counts leads with rescueSentAt + valid rescueStatus", () => {
    const all = [
      lead({ id: "r1", rescueSentAt: NINE_DAYS_AGO, rescueStatus: "rescue_sent" }),
      lead({ id: "r2", rescueSentAt: NINE_DAYS_AGO, rescueStatus: "reactivated" }),
      lead({ id: "r3", rescueSentAt: NINE_DAYS_AGO, rescueStatus: "no_response" }),
    ];
    const result = computeRescueFunnel(all, [], new Set());
    expect(result.reEngaged.count).toBe(3);
  });

  it("does NOT count leads without rescueSentAt even if status matches", () => {
    const all = [lead({ id: "x", rescueSentAt: null, rescueStatus: "rescue_sent" })];
    const result = computeRescueFunnel(all, [], new Set());
    expect(result.reEngaged.count).toBe(0);
  });

  it("does NOT count leads with rescueSentAt but non-rescue status", () => {
    const all = [lead({ id: "y", rescueSentAt: NINE_DAYS_AGO, rescueStatus: "not_rescued" })];
    const result = computeRescueFunnel(all, [], new Set());
    expect(result.reEngaged.count).toBe(0);
  });
});

describe("computeRescueFunnel — replied counter", () => {
  it("counts leads whose id is in repliedLeadIds", () => {
    const all = [lead({ id: "r1" }), lead({ id: "r2" }), lead({ id: "r3" })];
    const replied = new Set(["r1", "r3"]);
    const result = computeRescueFunnel(all, [], replied);
    expect(result.replied.count).toBe(2);
  });

  it("replied count is 0 when no ids match", () => {
    const all = [lead({ id: "r1" })];
    const result = computeRescueFunnel(all, [], new Set(["unrelated-id"]));
    expect(result.replied.count).toBe(0);
  });
});

describe("computeRescueFunnel — reactivated counter", () => {
  it("counts only leads with rescueStatus === 'reactivated'", () => {
    const all = [
      lead({ id: "a", rescueStatus: "reactivated" }),
      lead({ id: "b", rescueStatus: "rescue_sent" }),
      lead({ id: "c", rescueStatus: "reactivated" }),
    ];
    const result = computeRescueFunnel(all, [], new Set());
    expect(result.reactivated.count).toBe(2);
  });
});

describe("computeRescueFunnel — committed counter", () => {
  it("counts re-engaged leads whose status is committed/qualified/appointment", () => {
    const all = [
      lead({ id: "c1", rescueSentAt: NINE_DAYS_AGO, rescueStatus: "reactivated", status: "committed" }),
      lead({ id: "c2", rescueSentAt: NINE_DAYS_AGO, rescueStatus: "rescue_sent", status: "qualified" }),
      lead({ id: "c3", rescueSentAt: NINE_DAYS_AGO, rescueStatus: "no_response", status: "appointment" }),
      lead({ id: "c4", rescueSentAt: null, rescueStatus: null, status: "committed" }),
    ];
    const result = computeRescueFunnel(all, [], new Set());
    expect(result.committed.count).toBe(3);
  });

  it("does NOT count re-engaged leads with non-committed status", () => {
    const all = [lead({ id: "x", rescueSentAt: NINE_DAYS_AGO, rescueStatus: "rescue_sent", status: "new" })];
    const result = computeRescueFunnel(all, [], new Set());
    expect(result.committed.count).toBe(0);
  });
});

describe("computeRescueFunnel — closed counter", () => {
  it("counts re-engaged leads whose status is converted or closed", () => {
    const all = [
      lead({ id: "d1", rescueSentAt: NINE_DAYS_AGO, rescueStatus: "reactivated", status: "converted" }),
      lead({ id: "d2", rescueSentAt: NINE_DAYS_AGO, rescueStatus: "rescue_sent", status: "closed" }),
      lead({ id: "d3", rescueSentAt: null, rescueStatus: null, status: "converted" }),
    ];
    const result = computeRescueFunnel(all, [], new Set());
    expect(result.closed.count).toBe(2);
  });
});

describe("computeRescueFunnel — full funnel integration", () => {
  it("a single re-engaged lead that replied and committed counts in all buckets", () => {
    const l = lead({
      id: "full",
      rescueSentAt: NINE_DAYS_AGO,
      rescueStatus: "reactivated",
      status: "committed",
      budget: "$400,000",
    });
    const result = computeRescueFunnel([l], [l], new Set(["full"]));
    expect(result.stale.count).toBe(1);
    expect(result.reEngaged.count).toBe(1);
    expect(result.replied.count).toBe(1);
    expect(result.reactivated.count).toBe(1);
    expect(result.committed.count).toBe(1);
    expect(result.closed.count).toBe(0);
  });

  it("empty inputs return all-zero funnel", () => {
    const result = computeRescueFunnel([], [], new Set());
    expect(result.stale.count).toBe(0);
    expect(result.reEngaged.count).toBe(0);
    expect(result.replied.count).toBe(0);
    expect(result.reactivated.count).toBe(0);
    expect(result.committed.count).toBe(0);
    expect(result.closed.count).toBe(0);
  });
});
