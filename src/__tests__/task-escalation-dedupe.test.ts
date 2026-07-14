import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Task #93 round-8: per-overdue-task owner-notification dedupe.
//
// The /api/cron/task-escalation cron runs every minute. The architect rejected
// the prior implementation because it sent TWO owner notifications per task
// (initial + secondEscalation). The fix is single-notification semantics
// gated on `ownerEscalationNotifiedAt`. These tests are intentionally
// structural — they assert the source-level invariants that guarantee
// dedupe, without standing up the full DB stack required for an end-to-end
// cron run.

const ROUTE_PATH = join(
  process.cwd(),
  "src/app/api/cron/task-escalation/route.ts",
);
const SOURCE = readFileSync(ROUTE_PATH, "utf8");

describe("/api/cron/task-escalation — per-task owner-notification dedupe (round-8)", () => {
  it("does not contain a second-escalation notification block", () => {
    // The legacy `task.escalated && !task.secondEscalation` gate must be gone.
    expect(SOURCE).not.toMatch(/!\s*task\.secondEscalation/);
    // sendEscalationAlert(task, brokerage, true) — the second-escalation
    // call site — must not exist.
    expect(SOURCE).not.toMatch(/sendEscalationAlert\([^)]*,\s*true\s*\)/);
  });

  it("gates owner notification on ownerEscalationNotifiedAt (single source of truth)", () => {
    // The notification gate must check ownerEscalationNotifiedAt — without
    // this, repeated cron runs would re-notify.
    expect(SOURCE).toMatch(/!\s*task\.ownerEscalationNotifiedAt/);
    // And the gate must set ownerEscalationNotifiedAt before exiting the
    // notification branch (so the next run sees it as already-notified).
    expect(SOURCE).toMatch(/ownerEscalationNotifiedAt:\s*new Date\(\)/);
  });

  it("emits exactly one owner.escalated lead_event per overdue task", () => {
    // Count `owner.escalated` event emissions in the file. Round-7 had two
    // (warning + urgent). Round-8 has one.
    const matches = SOURCE.match(/type:\s*"owner\.escalated"/g) ?? [];
    expect(matches.length).toBe(1);
  });

  it("retains the task.overdue event for analytics (separate from owner.escalated)", () => {
    // task.overdue fires every cycle that the task transitions pending→overdue,
    // but the owner.escalated event is the one that actually pages the broker.
    expect(SOURCE).toMatch(/type:\s*"task\.overdue"/);
  });

  it("returns only `escalated` (not `secondEscalated`) in the cron response", () => {
    // The response shape no longer reports secondEscalated — round-8 removed it.
    expect(SOURCE).toMatch(/return\s*\{\s*marked,\s*escalated\s*\}/);
    expect(SOURCE).not.toMatch(/return\s*\{\s*marked,\s*escalated,\s*secondEscalated\s*\}/);
  });
});
