import { describe, expect, it } from "vitest";
import { buildOwnerLeadSummarySms } from "@/lib/notifications/owner-sms-templates";

const BARE_LEADHANDLER_LINK_LINE = /^\s*(?:https?:\/\/)?(?:www\.)?leadhandler\.ai\/\S+\s*$/m;

describe("owner lead summary SMS links", () => {
  it("puts qualified claim links inline instead of on a separate line", () => {
    const output = buildOwnerLeadSummarySms({
      leadName: "Preston",
      leadPhone: "+14092043334",
      intent: "buying",
      budget: "$700k",
      timeline: "around August",
      area: "League City",
      summary: "[QUALIFIED] callback locked",
      claimUrl: "https://leadhandler.ai/c/secure-token-123",
    });

    expect(output).toContain("Claim this lead: leadhandler.ai/c/secure-token-123 (assigns to you).");
    expect(output).not.toMatch(BARE_LEADHANDLER_LINK_LINE);
    expect(output).not.toContain("Claim this lead (assigns to you):\n");
    expect(output).not.toContain("https://leadhandler.ai");
  });

  it("uses the same inline claim format for needs-attention QA leads", () => {
    const output = buildOwnerLeadSummarySms({
      leadName: "QA Lead",
      leadPhone: "+18325550123",
      intent: "selling",
      summary: "[NEEDS ATTENTION] human review required",
      claimUrl: "https://leadhandler.ai/c/secure-qa-token",
    });

    expect(output).toContain("Needs attention: QA Lead");
    expect(output).toContain("Claim this lead: leadhandler.ai/c/secure-qa-token (assigns to you).");
    expect(output).not.toMatch(BARE_LEADHANDLER_LINK_LINE);
    expect(output).not.toContain("https://leadhandler.ai");
  });

  it("does not render a claim link for ordinary unqualified lead summaries", () => {
    const output = buildOwnerLeadSummarySms({
      leadName: "New Lead",
      leadPhone: "+14095551234",
      summary: "early conversation",
      claimUrl: "https://leadhandler.ai/app/claim?id=not-ready",
    });

    expect(output).toContain("New lead: New Lead");
    expect(output).toContain("Review and assign in LeadHandler.");
    expect(output).not.toContain("leadhandler.ai/app/claim");
    expect(output).not.toMatch(BARE_LEADHANDLER_LINK_LINE);
  });

  it("removes canned alert filler and duplicate punctuation", () => {
    const output = buildOwnerLeadSummarySms({
      leadName: "Preston Sanders",
      leadPhone: "+14092043334",
      summary: "[NEEDS ATTENTION] Something here needs a quick look - we've flagged it.. Preston is looking to buy in Katy.",
      claimUrl: "https://leadhandler.ai/c/secure-token",
    });

    expect(output).toContain("-> Preston is looking to buy in Katy.");
    expect(output).not.toMatch(/Something here|flagged it|\.\./i);
  });
});
