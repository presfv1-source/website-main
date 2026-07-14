/**
 * Task #98 — Scenarios 1, 2, 5, 6 (canonical state invariants).
 *
 * `getCanonicalLeadState` is the single source of truth for "what state is
 * this lead in?" for every dashboard, weekly report, NBA gate, and
 * compliance check. The accountability spine relies on the state machine
 * progressing in this exact order:
 *
 *     NEW
 *      → QUALIFYING
 *      → AWAITING_COMMITMENT   (slot offered, lead has not picked yet)
 *      → COMMITTED_UNASSIGNED  (committed, no agent)
 *      → COMMITTED_ASSIGNED    (committed, agent assigned, on-time)
 *      → AGENT_WORKING         (assigned + overdue OR human_owned)
 *
 * This file pins each transition so a downstream refactor cannot silently
 * collapse two states or skip the AWAITING_COMMITMENT gate.
 */

import { describe, it, expect } from "vitest";
import { getCanonicalLeadState, describeCanonicalState } from "@/lib/leads/canonical-state";

describe("scenario 1 — qualification reaches AWAITING_COMMITMENT", () => {
  it("conversationState='awaiting_commitment' (status=qualified) maps to AWAITING_COMMITMENT", () => {
    const s = getCanonicalLeadState({
      status: "qualified",
      conversationState: "awaiting_commitment",
      ownershipState: "ai_owned",
      assignedAgentId: null,
    });
    expect(s).toBe("AWAITING_COMMITMENT");
  });

  it("AWAITING_COMMITMENT is also reachable via conversationState='commitment_pending'", () => {
    const s = getCanonicalLeadState({
      status: "qualified",
      conversationState: "commitment_pending",
      ownershipState: "ai_owned",
      assignedAgentId: null,
    });
    expect(s).toBe("AWAITING_COMMITMENT");
  });

  it("a freshly qualified lead WITHOUT awaiting_commitment is QUALIFIED, not COMMITTED_*", () => {
    // Guard against a regression where qualification accidentally promotes
    // straight to committed without a slot pick.
    const s = getCanonicalLeadState({
      status: "qualified",
      conversationState: "qualified",
      ownershipState: "ai_owned",
      assignedAgentId: null,
    });
    expect(s).toBe("QUALIFIED");
  });
});

describe("scenario 2 — slot pick promotes to COMMITTED_ASSIGNED", () => {
  it("status='committed' + assignedAgentId + on-time → COMMITTED_ASSIGNED", () => {
    const s = getCanonicalLeadState(
      {
        status: "committed",
        conversationState: "committed",
        ownershipState: "ai_owned",
        assignedAgentId: "agent-1",
      },
      { hasActiveCommitmentTask: true, taskOverdue: false },
    );
    expect(s).toBe("COMMITTED_ASSIGNED");
  });

  it("appointmentBookedAt is sufficient to be considered committed", () => {
    const s = getCanonicalLeadState(
      {
        status: "qualified",
        conversationState: "qualified",
        ownershipState: "ai_owned",
        assignedAgentId: "agent-1",
        appointmentBookedAt: new Date(),
      },
      { hasActiveCommitmentTask: true },
    );
    expect(s).toBe("COMMITTED_ASSIGNED");
  });

  it("metadata.committedAt also flips committed branch on", () => {
    const s = getCanonicalLeadState({
      status: "qualified",
      conversationState: "qualified",
      ownershipState: "ai_owned",
      assignedAgentId: "agent-1",
      metadata: { committedAt: new Date().toISOString() },
    });
    expect(s).toBe("COMMITTED_ASSIGNED");
  });
});

describe("scenario 5 — committed + no agent → COMMITTED_UNASSIGNED", () => {
  it("committed without an assigned agent maps to COMMITTED_UNASSIGNED (not AWAITING_COMMITMENT)", () => {
    const s = getCanonicalLeadState({
      status: "committed",
      conversationState: "committed",
      ownershipState: "ai_owned",
      assignedAgentId: null,
    });
    expect(s).toBe("COMMITTED_UNASSIGNED");
  });

  it("COMMITTED_UNASSIGNED has 'warn' tone (drives owner-dashboard urgency)", () => {
    const d = describeCanonicalState("COMMITTED_UNASSIGNED");
    expect(d.tone).toBe("warn");
  });
});

describe("scenario 6 — overdue / handed-off committed → AGENT_WORKING", () => {
  it("committed + assigned + taskOverdue=true → AGENT_WORKING (not COMMITTED_ASSIGNED)", () => {
    const s = getCanonicalLeadState(
      {
        status: "committed",
        conversationState: "committed",
        ownershipState: "ai_owned",
        assignedAgentId: "agent-1",
      },
      { hasActiveCommitmentTask: true, taskOverdue: true },
    );
    expect(s).toBe("AGENT_WORKING");
  });

  it("committed + ownershipState='human_owned' → AGENT_WORKING", () => {
    const s = getCanonicalLeadState(
      {
        status: "committed",
        conversationState: "committed",
        ownershipState: "human_owned",
        assignedAgentId: "agent-1",
      },
      { hasActiveCommitmentTask: true },
    );
    expect(s).toBe("AGENT_WORKING");
  });
});

describe("compliance precedence — OPTED_OUT > everything else (covers scenario 7 invariant)", () => {
  it("opted_out wins even when committed", () => {
    const s = getCanonicalLeadState({
      status: "committed",
      conversationState: "committed",
      ownershipState: "ai_owned",
      assignedAgentId: "agent-1",
      optedOut: true,
    });
    expect(s).toBe("OPTED_OUT");
  });

  it("consentStatus='opted_out' also wins over committed", () => {
    const s = getCanonicalLeadState({
      status: "committed",
      conversationState: "committed",
      ownershipState: "ai_owned",
      assignedAgentId: "agent-1",
      consentStatus: "opted_out",
    });
    expect(s).toBe("OPTED_OUT");
  });
});

describe("describeCanonicalState — UI label registry is total", () => {
  it("every canonical state has a non-empty label and a real tone", () => {
    const states = [
      "OPTED_OUT", "DEAD", "HUMAN_REVIEW", "COMPLETED",
      "AGENT_WORKING", "COMMITTED_ASSIGNED", "COMMITTED_UNASSIGNED",
      "AWAITING_COMMITMENT", "QUALIFIED", "QUALIFYING",
      "AI_CONTACTING", "STALE", "NEW",
    ] as const;
    for (const s of states) {
      const d = describeCanonicalState(s);
      expect(d.label.length).toBeGreaterThan(0);
      expect(["neutral", "info", "warn", "success", "danger"]).toContain(d.tone);
    }
  });
});
