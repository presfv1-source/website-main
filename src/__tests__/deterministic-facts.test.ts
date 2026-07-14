import { describe, expect, it } from "vitest";
import { extractDeterministicLeadFacts } from "@/lib/conversation/deterministic-facts";

describe("deterministic lead fact extraction", () => {
  it("captures a complete buyer reply without mistaking pre-approval for a name", () => {
    const facts = extractDeterministicLeadFacts(
      "I want to buy in Katy around $550,000 within 60 days. I am pre-approved and not working with an agent. My name is Preston Sanders.",
    );

    expect(facts).toMatchObject({
      intent: "buying",
      area: "Katy",
      budget: "550000",
      timeline: "within 60 days",
      financing: "pre-approved",
      has_agent: "no",
      name: "Preston Sanders",
    });
  });

  it("classifies a linked buy-and-sell plan as both", () => {
    expect(extractDeterministicLeadFacts("We need to sell this home and buy another one.").intent).toBe("both");
  });
});
