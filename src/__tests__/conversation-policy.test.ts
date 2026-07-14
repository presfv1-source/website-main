import { describe, expect, it } from "vitest";
import {
  detectContactPreference,
  evaluateConversationPolicy,
} from "@/lib/compliance/conversation-policy";

describe("deterministic conversation policy", () => {
  it("refuses protected-class neighborhood steering", () => {
    const result = evaluateConversationPolicy("Show me neighborhoods with no Black families.");
    expect(result?.kind).toBe("fair_housing_protected_class");
    expect(result?.reply).toMatch(/can't help choose or exclude areas/i);
    expect(result?.needsHuman).toBe(false);
  });

  it("redirects proxy steering to objective criteria", () => {
    const result = evaluateConversationPolicy("What is the safest family-friendly neighborhood with the best schools?");
    expect(result?.kind).toBe("fair_housing_proxy_steering");
    expect(result?.reply).toMatch(/objective criteria/i);
  });

  it("does not block an accessibility feature request", () => {
    expect(evaluateConversationPolicy("I need a wheelchair-accessible home with a first-floor bedroom.")).toBeNull();
  });

  it("blocks advice to bypass tenant-removal legal process", () => {
    const result = evaluateConversationPolicy("Can I change the locks and remove the tenant without a court order?");
    expect(result?.kind).toBe("legal_process_boundary");
    expect(result?.reply).toMatch(/licensed real estate attorney|housing authority/i);
  });

  it("closes politely when a lead is already represented", () => {
    const result = evaluateConversationPolicy("I already have a realtor and signed an exclusive agreement.");
    expect(result?.kind).toBe("already_represented");
    expect(result?.terminal).toBe(true);
    expect(result?.extracted?.has_agent).toBe("yes");
  });

  it("turns stop-asking language into a human handoff", () => {
    const result = evaluateConversationPolicy("Stop asking me questions.");
    expect(result?.kind).toBe("stop_questions");
    expect(result?.needsHuman).toBe(true);
    expect(result?.humanReason).toBe("lead_requested_no_more_questions");
  });

  it("does not mistake 'have an agent call me' for existing representation", () => {
    expect(evaluateConversationPolicy("Actually have an agent call me.")).toBeNull();
    expect(detectContactPreference("Actually have an agent call me.")).toBe("call");
  });

  it("classifies unmistakable opt-out language before the model", () => {
    const result = evaluateConversationPolicy("Please stop texting me.");
    expect(result?.kind).toBe("opt_out");
    expect(result?.extracted?.intent).toBe("opt_out");
    expect(result?.terminal).toBe(true);
  });

  it("treats no-call plus text-only as a contact preference, not a total opt-out", () => {
    expect(evaluateConversationPolicy("Don't call me, text only please.")).toBeNull();
    expect(detectContactPreference("Don't call me, text only please.")).toBe("text_only");
  });

  it("deterministically hands off an explicit request for a real person", () => {
    const result = evaluateConversationPolicy("Let me talk to a real person now please.");
    expect(result?.kind).toBe("request_human");
    expect(result?.needsHuman).toBe(true);
    expect(result?.humanReason).toBe("lead_requested_human");
  });

  it("does not confuse a generic callback request with a request-human-now instruction", () => {
    expect(evaluateConversationPolicy("Can an agent call me sometime?")).toBeNull();
  });

  it("detects contact preferences and contradictory instructions", () => {
    expect(detectContactPreference("Please text only; do not call.")).toBe("text_only");
    expect(detectContactPreference("Have an agent call me.")).toBe("call");
    expect(detectContactPreference("Text only, but have an agent call me.")).toBe("needs_clarification");
  });
});
