import { describe, expect, it } from "vitest";
import {
  buildAgentCommitmentLockedSms,
  buildAgentLeadRoutedSms,
  buildAgentNudgeReminderSms,
  type AgentSmsLeadCtx,
} from "@/lib/notifications/agent-sms-templates";

const BARE_LEADHANDLER_LINK_LINE = /^\s*(?:https?:\/\/)?(?:www\.)?leadhandler\.ai\/\S+\s*$/m;

const lead: AgentSmsLeadCtx = {
  id: "lead-1",
  name: "Sarah Miller",
  phone: "+14095551234",
  source: "zillow",
  intent: "buying",
  budget: "$500k",
  timeline: "0-3 months",
  area: "Katy",
  metadata: { shortId: "abc123XY" },
};

describe("agent SMS links", () => {
  it("never renders a bare URL line in agent-facing templates", () => {
    const outputs = [
      buildAgentLeadRoutedSms({ lead }),
      buildAgentCommitmentLockedSms({
        lead,
        committedAtIso: "2026-07-10T15:00:00.000Z",
        timezone: "America/Chicago",
        claimUrl: "https://leadhandler.ai/c/claimToken123",
      }),
      buildAgentNudgeReminderSms({
        lead,
        committedAtIso: "2026-07-10T15:00:00.000Z",
        timezone: "America/Chicago",
        nextStepShort: "Call before 6 PM",
      }),
    ];

    for (const output of outputs) {
      expect(output).not.toMatch(BARE_LEADHANDLER_LINK_LINE);
      expect(output).toMatch(/(?:^|\s)leadhandler\.ai\/(?:l\/abc123XY|c\/claimToken123)(?:\s|$|[.)])/);
      expect(output).not.toContain("https://leadhandler.ai");
    }
  });

  it("puts the claim link inline in the committed callback SMS", () => {
    const output = buildAgentCommitmentLockedSms({
      lead,
      committedAtIso: "2026-07-10T15:00:00.000Z",
      timezone: "America/Chicago",
      claimUrl: "https://leadhandler.ai/c/claimToken123",
    });

    expect(output).toContain("Claim lead: leadhandler.ai/c/claimToken123");
    expect(output).not.toContain("https://leadhandler.ai/l/abc123XY");
    expect(output).not.toMatch(BARE_LEADHANDLER_LINK_LINE);
  });
});
