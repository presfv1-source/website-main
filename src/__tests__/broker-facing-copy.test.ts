import { describe, expect, it } from "vitest";
import { humanizeCommitmentDetail, humanizeIntent, humanizeText } from "@/lib/humanize-status";
import { buildConsultationEvent } from "@/lib/calendar/ics";

describe("broker-facing copy", () => {
  it("translates internal qualification values into plain language", () => {
    expect(humanizeText("agent_silent")).toBe("Agent has not followed up yet.");
    expect(humanizeText("intent_unclear")).toBe("Intent is not confirmed yet.");
    expect(humanizeIntent("buyer")).toBe("Buying");
    expect(humanizeIntent("unknown")).toBe("Not captured");
    expect(humanizeCommitmentDetail("callback_window: Tuesday at 9:00 AM")).toBe(
      "Call — Tuesday at 9:00 AM",
    );
  });

  it("creates a calendar event that reads like a human follow-up", () => {
    const event = buildConsultationEvent({
      leadName: "Jordan Lee",
      leadPhone: "+15551234567",
      commitmentDetail: "callback_window: Tuesday at 9:00 AM",
      deadline: new Date("2026-07-14T13:00:00.000Z"),
      agentName: "Alex Morgan",
      leadId: "lead-123",
      notes: "Buyer is pre-approved.",
    });

    expect(event.title).toBe("Callback with Jordan Lee");
    expect(event.description).toContain("Scheduled: Call — Tuesday at 9:00 AM");
    expect(event.description).toContain("Open lead:");
    expect(event.description).not.toContain("View in LeadHandler");
    expect(event.title).not.toContain("+15551234567");
  });
});
