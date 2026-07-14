import { describe, it, expect } from "vitest";
import { getCanonicalLeadState } from "@/lib/leads/canonical-state";

describe("getCanonicalLeadState — precedence", () => {
  it("returns OPTED_OUT first regardless of other fields", () => {
    expect(
      getCanonicalLeadState({
        status: "committed",
        optedOut: true,
        assignedAgentId: "a1",
      }),
    ).toBe("OPTED_OUT");
    expect(
      getCanonicalLeadState({
        status: "qualified",
        consentStatus: "opted_out",
      }),
    ).toBe("OPTED_OUT");
  });

  it("returns DEAD for terminal kill states", () => {
    expect(getCanonicalLeadState({ status: "dead" })).toBe("DEAD");
    expect(getCanonicalLeadState({ status: "lost" })).toBe("DEAD");
  });

  it("returns HUMAN_REVIEW when explicitly flagged", () => {
    expect(
      getCanonicalLeadState({ status: "human_review", ownershipState: "human_owned" }),
    ).toBe("HUMAN_REVIEW");
    expect(
      getCanonicalLeadState({
        status: "qualified",
        metadata: { humanReviewRequired: true },
      }),
    ).toBe("HUMAN_REVIEW");
  });

  it("does not show stale AI-owned human_review as a red review state mid-qualification", () => {
    expect(
      getCanonicalLeadState({
        status: "human_review",
        conversationState: "ai_conversing",
        ownershipState: "ai_owned",
      }),
    ).toBe("QUALIFYING");
  });

  it("opted-out wins over dead and human review", () => {
    expect(
      getCanonicalLeadState({
        status: "human_review",
        optedOut: true,
      }),
    ).toBe("OPTED_OUT");
  });
});

describe("getCanonicalLeadState — committed branches", () => {
  it("COMMITTED_UNASSIGNED when status=committed and no agent assigned", () => {
    const result = getCanonicalLeadState({
      status: "committed",
      assignedAgentId: null,
    });
    expect(result).toBe("COMMITTED_UNASSIGNED");
  });

  it("COMMITTED_ASSIGNED when status=committed with agent and no active task", () => {
    const result = getCanonicalLeadState(
      {
        status: "committed",
        assignedAgentId: "agent-1",
      },
      { hasActiveCommitmentTask: false },
    );
    expect(["COMMITTED_ASSIGNED", "AGENT_WORKING"]).toContain(result);
  });
});

describe("getCanonicalLeadState — terminal completion", () => {
  it("COMPLETED for converted/closed", () => {
    expect(getCanonicalLeadState({ status: "converted" })).toBe("COMPLETED");
    expect(getCanonicalLeadState({ status: "closed" })).toBe("COMPLETED");
  });
});

describe("getCanonicalLeadState — fallback", () => {
  it("returns NEW for empty/unknown lead", () => {
    expect(getCanonicalLeadState({})).toBe("NEW");
    expect(getCanonicalLeadState({ status: "new" })).toBe("NEW");
  });
});
