import { describe, it, expect } from "vitest";
import {
  buildPrimaryActions,
  buildCommandSummary,
  type PrimaryActionKey,
} from "@/lib/ui/labels";
import type { LeadCanonicalState } from "@/lib/leads/canonical-state";

/**
 * 6-state workflow audit for the agent/broker primary CTAs.
 *
 * Two invariants are protected here:
 *   1. NO DEAD BUTTONS — every key returned by buildPrimaryActions must map to
 *      a real handler in LeadDrawer.runHeaderAction. LIVE_KEYS mirrors that
 *      switch; if a handler is removed, this test fails before the UI ships a
 *      decorative button.
 *   2. STATE-ACCURATE COPY — each canonical state shows the label that matches
 *      what its handler actually does (the "smarter agent buttons" contract),
 *      and the drawer (buildPrimaryActions) stays consistent with the detail
 *      hero (buildCommandSummary) for the shared assign/claim states.
 */

// Keys handled by LeadDrawer.runHeaderAction (the live drawer surface), plus
// "none" which means "no primary button is rendered".
const LIVE_KEYS = new Set<PrimaryActionKey>([
  "open_conversation",
  "message",
  "start_outreach",
  "send_followup",
  "send_re_engagement",
  "confirm",
  "reschedule",
  "book_callback",
  "call_now",
  "assign_agent",
  "reassign_agent",
  "mark_followed_up",
  "close_lead",
  "archive",
  "reopen",
  "none",
]);

const ALL_STATES: LeadCanonicalState[] = [
  "NEW",
  "AI_CONTACTING",
  "QUALIFYING",
  "QUALIFIED",
  "AWAITING_COMMITMENT",
  "COMMITTED_UNASSIGNED",
  "COMMITTED_ASSIGNED",
  "AGENT_WORKING",
  "COMPLETED",
  "STALE",
  "DEAD",
  "OPTED_OUT",
  "HUMAN_REVIEW",
];

describe("CTA audit — no dead buttons", () => {
  for (const canonicalState of ALL_STATES) {
    for (const hasAssignedAgent of [false, true]) {
      for (const taskOverdue of [false, true]) {
        it(`${canonicalState} (assigned=${hasAssignedAgent}, overdue=${taskOverdue}) only emits live handler keys`, () => {
          const actions = buildPrimaryActions({
            canonicalState,
            hasAssignedAgent,
            taskOverdue,
            legacyStatus: null,
          });
          if (actions.primary) {
            expect(LIVE_KEYS.has(actions.primary.key)).toBe(true);
            expect(actions.primary.label.trim().length).toBeGreaterThan(0);
          }
          if (actions.secondary) {
            expect(LIVE_KEYS.has(actions.secondary.key)).toBe(true);
            expect(actions.secondary.label.trim().length).toBeGreaterThan(0);
          }
        });
      }
    }
  }
});

describe("CTA audit — 6-state lifecycle copy contract", () => {
  it("QUALIFIED + unassigned → Claim lead (assign) / Book callback", () => {
    const a = buildPrimaryActions({
      canonicalState: "QUALIFIED",
      hasAssignedAgent: false,
    });
    expect(a.primary).toEqual({ label: "Claim lead", key: "assign_agent" });
    expect(a.secondary).toEqual({ label: "Book callback", key: "book_callback" });
  });

  it("QUALIFIED + assigned → Reassign (no misleading 'Claim')", () => {
    const a = buildPrimaryActions({
      canonicalState: "QUALIFIED",
      hasAssignedAgent: true,
    });
    expect(a.primary).toEqual({ label: "Reassign", key: "reassign_agent" });
  });

  it("COMMITTED_UNASSIGNED → Claim callback (assign) / Reschedule", () => {
    const a = buildPrimaryActions({
      canonicalState: "COMMITTED_UNASSIGNED",
      hasAssignedAgent: false,
    });
    expect(a.primary).toEqual({ label: "Claim callback", key: "assign_agent" });
    expect(a.secondary?.key).toBe("reschedule");
  });

  it("COMMITTED_UNASSIGNED + overdue → Reassign / Reschedule", () => {
    const a = buildPrimaryActions({
      canonicalState: "COMMITTED_UNASSIGNED",
      hasAssignedAgent: false,
      taskOverdue: true,
    });
    expect(a.primary?.key).toBe("reassign_agent");
    expect(a.secondary?.key).toBe("reschedule");
  });

  it("COMMITTED_ASSIGNED → Confirm appointment (confirm) / Reschedule", () => {
    const a = buildPrimaryActions({
      canonicalState: "COMMITTED_ASSIGNED",
      hasAssignedAgent: true,
    });
    expect(a.primary).toEqual({ label: "Confirm appointment", key: "confirm" });
    expect(a.secondary?.key).toBe("reschedule");
  });

  it("COMMITTED_ASSIGNED + overdue → Call now / Reschedule", () => {
    const a = buildPrimaryActions({
      canonicalState: "COMMITTED_ASSIGNED",
      hasAssignedAgent: true,
      taskOverdue: true,
    });
    expect(a.primary?.key).toBe("call_now");
    expect(a.secondary?.key).toBe("reschedule");
  });

  it("terminal states expose no primary button", () => {
    for (const s of ["COMPLETED", "DEAD", "OPTED_OUT"] as LeadCanonicalState[]) {
      const a = buildPrimaryActions({ canonicalState: s, hasAssignedAgent: false });
      expect(a.primary).toBeNull();
    }
    // Won/closed leads archive; dead/opted-out leads reopen.
    expect(
      buildPrimaryActions({ canonicalState: "COMPLETED", hasAssignedAgent: false }).secondary?.key,
    ).toBe("archive");
    expect(
      buildPrimaryActions({ canonicalState: "DEAD", hasAssignedAgent: false }).secondary?.key,
    ).toBe("reopen");
  });

  it("a converted/closed legacy status never leaks a Reschedule onto a closed lead", () => {
    const a = buildPrimaryActions({
      canonicalState: "COMMITTED_ASSIGNED",
      hasAssignedAgent: true,
      legacyStatus: "converted",
    });
    expect(a.primary).toBeNull();
    expect(a.secondary?.key).toBe("archive");
  });
});

describe("CTA audit — drawer/hero parity for shared assign states", () => {
  const cases: Array<{
    canonicalState: LeadCanonicalState;
    hasAssignedAgent: boolean;
    expectedKey: PrimaryActionKey;
  }> = [
    { canonicalState: "QUALIFIED", hasAssignedAgent: false, expectedKey: "assign_agent" },
    { canonicalState: "QUALIFIED", hasAssignedAgent: true, expectedKey: "reassign_agent" },
    { canonicalState: "COMMITTED_UNASSIGNED", hasAssignedAgent: false, expectedKey: "assign_agent" },
  ];

  for (const c of cases) {
    it(`${c.canonicalState} (assigned=${c.hasAssignedAgent}) drawer primary key matches hero ctaKey`, () => {
      const drawer = buildPrimaryActions({
        canonicalState: c.canonicalState,
        hasAssignedAgent: c.hasAssignedAgent,
      });
      const hero = buildCommandSummary({
        canonicalState: c.canonicalState,
        hasAssignedAgent: c.hasAssignedAgent,
      });
      expect(drawer.primary?.key).toBe(c.expectedKey);
      expect(hero.ctaKey).toBe(c.expectedKey);
    });
  }
});
