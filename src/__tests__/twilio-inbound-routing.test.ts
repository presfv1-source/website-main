import { describe, it, expect } from "vitest";
import { chooseInboundBrokerageRoute } from "@/lib/twilio-inbound-routing";

const brokerage = (id: string) => ({ id, name: `Brokerage ${id}` });

describe("chooseInboundBrokerageRoute", () => {
  it("routes by configured number when exactly one brokerage matches", () => {
    const result = chooseInboundBrokerageRoute({
      to: "+15125550100",
      numberMatches: [brokerage("a")],
    });
    expect(result.ok).toBe(true);
    expect(result.brokerageId).toBe("a");
    expect(result.matchedBy).toBe("number");
    expect(result.reason).toBeNull();
  });

  it("fails closed with duplicate_number when a number is on multiple brokerages", () => {
    const result = chooseInboundBrokerageRoute({
      to: "+15125550100",
      numberMatches: [brokerage("a"), brokerage("b")],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("duplicate_number");
  });

  it("falls back to the messaging service match in lenient (SMS) mode", () => {
    const result = chooseInboundBrokerageRoute({
      to: "+15125550100",
      messagingServiceSid: "MG123",
      numberMatches: [],
      serviceMatches: [brokerage("svc")],
    });
    expect(result.ok).toBe(true);
    expect(result.brokerageId).toBe("svc");
    expect(result.matchedBy).toBe("messaging_service");
  });

  it("fails closed when number and messaging service point at different brokerages", () => {
    const result = chooseInboundBrokerageRoute({
      to: "+15125550100",
      messagingServiceSid: "MG123",
      numberMatches: [brokerage("a")],
      serviceMatches: [brokerage("b")],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("conflicting_number_vs_service");
  });

  it("uses single-tenant lead-phone fallback only when explicitly allowed", () => {
    const allowed = chooseInboundBrokerageRoute({
      to: "+15125550100",
      numberMatches: [],
      leadPhoneMatches: [brokerage("lead")],
      allowLeadPhoneFallback: true,
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.matchedBy).toBe("lead_phone");

    const disallowed = chooseInboundBrokerageRoute({
      to: "+15125550100",
      numberMatches: [],
      leadPhoneMatches: [brokerage("lead")],
      allowLeadPhoneFallback: false,
    });
    expect(disallowed.ok).toBe(false);
    expect(disallowed.reason).toBe("no_match");
  });

  it("fails closed with ambiguous_lead_phone when a phone maps to multiple brokerages", () => {
    const result = chooseInboundBrokerageRoute({
      to: "+15125550100",
      numberMatches: [],
      leadPhoneMatches: [brokerage("a"), brokerage("b")],
      allowLeadPhoneFallback: true,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("ambiguous_lead_phone");
  });

  it("strict (voice) mode is number-only and never falls back to service or lead phone", () => {
    const noMatch = chooseInboundBrokerageRoute({
      to: "+15125550100",
      messagingServiceSid: "MG123",
      numberMatches: [],
      serviceMatches: [brokerage("svc")],
      leadPhoneMatches: [brokerage("lead")],
      allowLeadPhoneFallback: true,
      requireConfiguredNumber: true,
    });
    expect(noMatch.ok).toBe(false);
    expect(noMatch.reason).toBe("no_match");

    const matched = chooseInboundBrokerageRoute({
      to: "+15125550100",
      numberMatches: [brokerage("a")],
      requireConfiguredNumber: true,
    });
    expect(matched.ok).toBe(true);
    expect(matched.matchedBy).toBe("number");
  });

  it("reports missing_sender when neither number nor service is present", () => {
    const result = chooseInboundBrokerageRoute({
      to: "",
      numberMatches: [],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("missing_sender");
  });
});
