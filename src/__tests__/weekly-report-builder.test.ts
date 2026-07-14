import { describe, it, expect } from "vitest";
import {
  parseBudgetMidpoint,
  estimatePipelineDollars,
  bucketLeadsByCanonicalState,
  computeFollowUpSla,
  computeResponseStats,
  resolveWeekBounds,
  PIPELINE_DEFAULT_MIDPOINT,
} from "@/lib/reports/weekly-metrics";

describe("parseBudgetMidpoint", () => {
  it("returns null for empty / nullish input", () => {
    expect(parseBudgetMidpoint(null)).toBeNull();
    expect(parseBudgetMidpoint(undefined)).toBeNull();
    expect(parseBudgetMidpoint("")).toBeNull();
    expect(parseBudgetMidpoint("not a budget")).toBeNull();
  });

  it("parses k-suffixed ranges to the midpoint", () => {
    expect(parseBudgetMidpoint("$300k - $500k")).toBe(400_000);
    expect(parseBudgetMidpoint("300k-700k")).toBe(500_000);
  });

  it("parses M-suffixed values", () => {
    expect(parseBudgetMidpoint("$1M+")).toBe(1_000_000);
    expect(parseBudgetMidpoint("$1.5m")).toBe(1_500_000);
  });

  it("parses raw integer ranges", () => {
    expect(parseBudgetMidpoint("300000-500000")).toBe(400_000);
  });

  it("returns single-value midpoint when only one number is present", () => {
    expect(parseBudgetMidpoint("around 750k")).toBe(750_000);
    expect(parseBudgetMidpoint("$425,000")).toBe(425_000);
  });
});

describe("estimatePipelineDollars", () => {
  it("sums parseable budgets and falls back to default for unparseable", () => {
    const total = estimatePipelineDollars([
      { budget: "$300k - $500k" }, // 400k
      { budget: "1.2m" }, // 1_200_000
      { budget: null }, // default 350k
      { budget: "no idea" }, // default 350k
    ]);
    expect(total).toBe(400_000 + 1_200_000 + PIPELINE_DEFAULT_MIDPOINT * 2);
  });

  it("returns 0 for an empty list", () => {
    expect(estimatePipelineDollars([])).toBe(0);
  });
});

describe("bucketLeadsByCanonicalState", () => {
  it("classifies leads into non-overlapping buckets", () => {
    const buckets = bucketLeadsByCanonicalState([
      { status: "committed" }, // committed
      { status: "appointment", appointmentBookedAt: new Date() }, // committed
      { status: "converted" }, // committed (COMPLETED)
      { status: "qualified", assignedAgentId: "u1" }, // qualifiedOnly
      { status: "qualifying", conversationState: "awaiting_commitment" }, // awaitingCommitment
      { status: "new" }, // inProgress (NEW)
      { status: "contacted", conversationState: "contacted" }, // inProgress (AI_CONTACTING)
      { status: "dead" }, // dead
      { optedOut: true, status: "qualified" }, // dead (OPTED_OUT)
    ]);
    expect(buckets.committed).toBe(3);
    expect(buckets.qualifiedOnly).toBe(1);
    expect(buckets.awaitingCommitment).toBe(1);
    expect(buckets.inProgress).toBe(2);
    expect(buckets.dead).toBe(2);
  });

  it("never double-counts a single lead across buckets", () => {
    const leads = [
      { status: "committed" },
      { status: "qualified" },
      { status: "appointment" },
      { status: "converted" },
      { status: "dead" },
    ];
    const b = bucketLeadsByCanonicalState(leads);
    expect(b.committed + b.qualifiedOnly + b.awaitingCommitment + b.inProgress + b.dead).toBe(leads.length);
  });
});

describe("computeFollowUpSla", () => {
  const SLA = 30 * 60; // 30 min

  it("counts only assigned tasks; missed = no reply or beyond SLA", () => {
    const t0 = new Date("2025-01-01T00:00:00Z");
    const within = new Date(t0.getTime() + 10 * 60 * 1000);
    const beyond = new Date(t0.getTime() + 60 * 60 * 1000);
    const sla = computeFollowUpSla(
      [
        { agentId: "a1", agentName: "Alice", assignedAt: t0, agentFirstReplyAt: within },
        { agentId: "a1", agentName: "Alice", assignedAt: t0, agentFirstReplyAt: beyond },
        { agentId: "a2", agentName: "Bob", assignedAt: t0, agentFirstReplyAt: null },
        { agentId: "a3", agentName: "Carol", assignedAt: null, agentFirstReplyAt: null }, // ignored
      ],
      SLA,
    );
    expect(sla.total).toBe(3);
    expect(sla.met).toBe(1);
    expect(sla.pct).toBe(33);

    const alice = sla.byAgent.find((a) => a.agentId === "a1")!;
    expect(alice.total).toBe(2);
    expect(alice.met).toBe(1);
    expect(alice.pct).toBe(50);

    const bob = sla.byAgent.find((a) => a.agentId === "a2")!;
    expect(bob.total).toBe(1);
    expect(bob.met).toBe(0);
    expect(bob.pct).toBe(0);

    expect(sla.byAgent.find((a) => a.agentId === "a3")).toBeUndefined();
  });

  it("returns zeros for empty input", () => {
    const sla = computeFollowUpSla([], SLA);
    expect(sla.total).toBe(0);
    expect(sla.met).toBe(0);
    expect(sla.pct).toBe(0);
    expect(sla.byAgent).toEqual([]);
  });
});

describe("computeResponseStats", () => {
  it("returns avg and median (in seconds) over a fixed list", () => {
    const stats = computeResponseStats([10, 20, 30, 40, 50]);
    expect(stats.avgSec).toBe(30);
    expect(stats.medianSec).toBe(30);
  });

  it("computes median across an even-length list", () => {
    const stats = computeResponseStats([10, 20, 30, 40]);
    expect(stats.medianSec).toBe(25);
  });

  it("ignores negatives and non-finite values", () => {
    const stats = computeResponseStats([-1, NaN, 100, 200]);
    expect(stats.avgSec).toBe(150);
    expect(stats.medianSec).toBe(150);
  });

  it("returns zeros for an empty list", () => {
    expect(computeResponseStats([])).toEqual({ avgSec: 0, medianSec: 0 });
  });
});

describe("resolveWeekBounds", () => {
  const wednesday = new Date("2025-01-08T15:00:00Z"); // a Wed

  it("weeksAgo=0 starts at Monday and ends at now", () => {
    const { weekStart, weekEnd } = resolveWeekBounds(wednesday, 0);
    expect(weekStart.getDay()).toBe(1); // Monday
    expect(weekEnd.getTime()).toBe(wednesday.getTime());
  });

  it("weeksAgo=1 returns the prior Monday-Monday window", () => {
    const { weekStart, weekEnd } = resolveWeekBounds(wednesday, 1);
    const span = (weekEnd.getTime() - weekStart.getTime()) / (24 * 60 * 60 * 1000);
    expect(Math.round(span)).toBe(7);
    expect(weekStart.getDay()).toBe(1);
    expect(weekEnd.getDay()).toBe(1);
  });

  it("is deterministic across repeated calls with the same `now`", () => {
    const a = resolveWeekBounds(wednesday, 2);
    const b = resolveWeekBounds(wednesday, 2);
    expect(a.weekStart.getTime()).toBe(b.weekStart.getTime());
    expect(a.weekEnd.getTime()).toBe(b.weekEnd.getTime());
  });
});
