import { describe, expect, it } from "vitest";
import { buildLeadOperatingState, getQualificationGates } from "./operating-state";

// Full buyer qualification facts — reused by tests that need a lead whose
// gates are complete so the state machine can move past "needs more info".
const COMPLETE_BUYER_FACTS = {
  intent: "buyer",
  area: "Katy",
  timeline: "30 days",
  budget: "$600k",
  financing: "pre-approved",
  agentStatus: "no agent",
};

describe("buildLeadOperatingState", () => {
  it("blocks callback action when required buyer facts are missing", () => {
    const state = buildLeadOperatingState({
      id: "lead-1",
      name: "Jordan Buyer",
      status: "qualifying",
      conversationState: "ai_conversing",
      ownershipState: "ai_owned",
      metadata: {
        intent: "buyer",
        area: "League City",
        timeline: "60 days",
      },
    });

    expect(state.currentState).toBe("needs_more_info");
    expect(state.commitmentStatus).toBe("blocked");
    expect(state.nextAction).toBe("ask_missing_info");
    expect(state.nextActionLabel).not.toMatch(/callback|book|schedule/i);
    expect(state.missingQualificationFields).toEqual(
      expect.arrayContaining(["Budget / financing", "Agent Status"]),
    );
    expect(state.qualificationCompleteCount).toBe(3);
    // budget + financing share one label so they collapse into one gate: 5 total.
    expect(state.qualificationTotalCount).toBe(5);
  });

  it("shows committed next step when a lead is committed and assigned", () => {
    const state = buildLeadOperatingState({
      id: "lead-2",
      name: "Sam Seller",
      status: "committed",
      conversationState: "committed",
      ownershipState: "ai_owned",
      assignedAgentId: "agent-1",
      assignedAgentName: "Avery Agent",
      metadata: {
        commitmentDetail: "Today at 4:00 PM",
      },
    });

    expect(state.currentState).toBe("committed_next_step");
    expect(state.queueTab).toBe("committed");
    expect(state.commitmentStatus).toBe("committed");
    expect(state.owner).toBe("Avery Agent");
  });

  it("moves an overdue assigned commitment into Agent Follow-Up", () => {
    const state = buildLeadOperatingState({
      id: "lead-2-overdue",
      name: "Overdue Callback",
      status: "committed",
      conversationState: "committed",
      ownershipState: "ai_owned",
      assignedAgentId: "agent-1",
      assignedAgentName: "Avery Agent",
      activeTaskType: "callback",
      activeTaskStatus: "pending",
      activeTaskDeadline: "2020-01-01T10:00:00.000Z",
      metadata: { commitmentDetail: "Yesterday at 10:00 AM" },
    });

    expect(state.canonicalState).toBe("AGENT_WORKING");
    expect(state.queueTab).toBe("agent_follow_up");
    expect(state.slaStatus).toBe("overdue");
  });

  it("moves human-owned leads without first reply into agent follow-up required", () => {
    const state = buildLeadOperatingState({
      id: "lead-3",
      name: "Taylor Lead",
      status: "qualified",
      ownershipState: "human_owned",
      assignedAgentId: "agent-1",
      assignedAgentName: "Avery Agent",
      agentFirstReplyAt: null,
      metadata: { ...COMPLETE_BUYER_FACTS },
    });

    expect(state.currentState).toBe("agent_follow_up_required");
    expect(state.queueTab).toBe("agent_follow_up");
    expect(state.handoffStatus).toBe("overdue");
    expect(state.nextActionLabel).toBe("Verify agent follow-up");
  });

  it("relaxes to watch once the agent has replied", () => {
    const state = buildLeadOperatingState({
      id: "lead-3b",
      name: "Taylor Lead",
      status: "qualified",
      ownershipState: "human_owned",
      assignedAgentId: "agent-1",
      assignedAgentName: "Avery Agent",
      agentFirstReplyAt: "2026-07-08T10:00:00.000Z",
      metadata: { ...COMPLETE_BUYER_FACTS },
    });

    expect(state.currentState).toBe("agent_follow_up_required");
    expect(state.slaStatus).toBe("watch");
    expect(state.handoffStatus).toBe("assigned");
    expect(state.attentionLevel).toBe("watch");
  });

  it("suppresses all outbound for opted-out leads", () => {
    const state = buildLeadOperatingState({
      id: "lead-4",
      name: "Opted Out",
      status: "qualifying",
      optedOut: true,
      metadata: {},
    });

    expect(state.canonicalState).toBe("OPTED_OUT");
    expect(state.currentState).toBe("closed_or_paused");
    expect(state.nextAction).toBe("suppress_outbound");
    expect(state.nextActionLabel).toBe("Outbound blocked");
    expect(state.slaStatus).toBe("blocked");
    expect(state.attentionLevel).toBe("blocked");
    expect(state.tone).toBe("danger");
    expect(state.why).toMatch(/opted out/i);
  });

  it("marks dead leads as closed with no action", () => {
    const state = buildLeadOperatingState({
      id: "lead-5",
      name: "Lost Lead",
      status: "lost",
      metadata: {},
    });

    expect(state.canonicalState).toBe("DEAD");
    expect(state.currentState).toBe("closed_or_paused");
    expect(state.nextAction).toBe("no_action");
    expect(state.tone).toBe("neutral");
  });

  it("marks converted leads as complete", () => {
    const state = buildLeadOperatingState({
      id: "lead-6",
      name: "Converted Lead",
      status: "converted",
      metadata: {},
    });

    expect(state.canonicalState).toBe("COMPLETED");
    expect(state.currentState).toBe("closed_or_paused");
    expect(state.owner).toBe("Closed");
    expect(state.commitmentStatus).toBe("committed");
    expect(state.handoffStatus).toBe("complete");
  });

  it("routes human-review leads to the Now queue and pauses AI", () => {
    const state = buildLeadOperatingState({
      id: "lead-7",
      name: "Review Lead",
      status: "human_review",
      ownershipState: "human_owned",
      metadata: {},
    });

    expect(state.canonicalState).toBe("HUMAN_REVIEW");
    expect(state.currentState).toBe("agent_follow_up_required");
    expect(state.queueTab).toBe("now");
    expect(state.nextAction).toBe("review_now");
    expect(state.aiStatus).toBe("paused");
    expect(state.tone).toBe("warn");
  });

  it("never leaks technical language into broker-facing review copy", () => {
    const state = buildLeadOperatingState({
      id: "lead-8",
      name: "Review Lead",
      status: "human_review",
      ownershipState: "human_owned",
      needsActionReason: "Twilio webhook rejected the payload for this SID",
      metadata: {},
    });

    expect(state.why).toBe("Needs your attention.");
    expect(state.why).not.toMatch(/twilio|webhook|payload|sid/i);
  });

  it("escalates committed-but-unassigned leads as urgent", () => {
    const state = buildLeadOperatingState({
      id: "lead-9",
      name: "Committed Lead",
      status: "committed",
      metadata: { commitmentDetail: "Tomorrow 10:00 AM" },
    });

    expect(state.canonicalState).toBe("COMMITTED_UNASSIGNED");
    expect(state.queueTab).toBe("agent_follow_up");
    expect(state.nextAction).toBe("assign_agent");
    expect(state.owner).toBe("Unassigned");
    expect(state.slaStatus).toBe("overdue");
    expect(state.attentionLevel).toBe("urgent");
    expect(state.why).toContain("Tomorrow 10:00 AM");
  });

  it("waits on the lead when a follow-up window has been offered", () => {
    const state = buildLeadOperatingState({
      id: "lead-10",
      name: "Awaiting Lead",
      status: "qualifying",
      conversationState: "awaiting_commitment",
      metadata: { ...COMPLETE_BUYER_FACTS },
    });

    expect(state.canonicalState).toBe("AWAITING_COMMITMENT");
    expect(state.currentState).toBe("committed_next_step");
    expect(state.queueTab).toBe("committed");
    expect(state.commitmentStatus).toBe("awaiting_lead");
    expect(state.nextAction).toBe("offer_or_confirm_callback");
    expect(state.aiStatus).toBe("working");
  });

  it("demands an owner for qualified leads with no agent", () => {
    const state = buildLeadOperatingState({
      id: "lead-11",
      name: "Qualified Lead",
      status: "qualified",
      ownershipState: "ai_owned",
      metadata: { ...COMPLETE_BUYER_FACTS },
    });

    expect(state.canonicalState).toBe("QUALIFIED");
    expect(state.queueTab).toBe("now");
    expect(state.nextAction).toBe("assign_agent");
    expect(state.slaStatus).toBe("overdue");
    expect(state.attentionLevel).toBe("urgent");
    expect(state.handoffStatus).toBe("needs_assignment");
  });

  it("pushes assigned qualified leads toward securing a callback", () => {
    const state = buildLeadOperatingState({
      id: "lead-12",
      name: "Qualified Lead",
      status: "qualified",
      ownershipState: "ai_owned",
      assignedAgentId: "agent-1",
      assignedAgentName: "Avery Agent",
      metadata: { ...COMPLETE_BUYER_FACTS },
    });

    expect(state.canonicalState).toBe("QUALIFIED");
    expect(state.nextAction).toBe("offer_or_confirm_callback");
    expect(state.nextActionLabel).toBe("Secure callback");
    expect(state.commitmentStatus).toBe("eligible");
    expect(state.owner).toBe("Avery Agent");
  });

  it("keeps fully-qualified AI conversations in the AI Working lane", () => {
    const state = buildLeadOperatingState({
      id: "lead-13",
      name: "Working Lead",
      status: "qualifying",
      conversationState: "ai_conversing",
      metadata: { ...COMPLETE_BUYER_FACTS },
    });

    expect(state.canonicalState).toBe("QUALIFYING");
    expect(state.currentState).toBe("ai_qualifying");
    expect(state.queueTab).toBe("ai_working");
    expect(state.nextAction).toBe("monitor_ai");
    expect(state.commitmentStatus).toBe("eligible");
  });

  it("leaves early AI contact alone even with missing facts", () => {
    const state = buildLeadOperatingState({
      id: "lead-14",
      name: "Contacted Lead",
      status: "contacted",
      metadata: {},
    });

    expect(state.canonicalState).toBe("AI_CONTACTING");
    expect(state.currentState).toBe("ai_qualifying");
    expect(state.queueTab).toBe("ai_working");
    expect(state.nextAction).toBe("monitor_ai");
  });

  it("treats a brand-new lead as captured with AI as the owner", () => {
    const state = buildLeadOperatingState({
      id: "lead-15",
      name: "New Lead",
      metadata: {},
    });

    expect(state.canonicalState).toBe("NEW");
    expect(state.currentState).toBe("new_lead_captured");
    expect(state.owner).toBe("AI assistant");
    expect(state.nextAction).toBe("monitor_ai");
  });
});

describe("getQualificationGates", () => {
  it("uses the seller gate set for seller leads", () => {
    const gates = getQualificationGates({
      id: "lead-16",
      name: "Sam Seller",
      status: "qualifying",
      metadata: {
        intent: "sell my home",
        sellerAddress: "123 Main St",
        sellingTimeline: "90 days",
      },
    });

    expect(gates).toHaveLength(6);
    expect(gates.every((gate) => gate.requiredFor === "seller")).toBe(true);
    const missing = gates.filter((gate) => !gate.complete).map((gate) => gate.label);
    expect(missing).toEqual(
      expect.arrayContaining(["Motivation", "Price Expectation", "Agent Status"]),
    );
    const complete = gates.filter((gate) => gate.complete).map((gate) => gate.label);
    expect(complete).toEqual(
      expect.arrayContaining(["Property address", "Timeline"]),
    );
  });

  it("falls back to buyer gates when intent is unknown (documented default)", () => {
    // A lead that never said buy or sell is measured against the buyer gates
    // (budget + financing collapse into one combined gate → 5 total), so
    // brand-new leads read "0 of 5" until intent is captured.
    const gates = getQualificationGates({
      id: "lead-17",
      name: "Mystery Lead",
      status: "qualifying",
      metadata: {},
    });

    expect(gates).toHaveLength(5);
    expect(gates.every((gate) => gate.requiredFor === "unknown")).toBe(true);
    expect(gates.every((gate) => !gate.complete)).toBe(true);
  });
});
