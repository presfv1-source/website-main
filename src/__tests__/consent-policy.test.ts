import { describe, it, expect } from "vitest";
import {
  canAutoContactLead,
  isImportedSource,
  sanitizeIncomingConsent,
  isNaturalLanguageOptOut,
} from "@/lib/sms/consent-policy";

describe("canAutoContactLead", () => {
  it("never allows opted_out regardless of source/override", () => {
    expect(canAutoContactLead({ consentStatus: "opted_out", source: "webform", importConsentOverride: true }).allowed).toBe(false);
    expect(canAutoContactLead({ consentStatus: "opted_out", source: "crm_import", importConsentOverride: true }).reason).toBe("consent_opted_out");
  });

  it("allows known consent values", () => {
    for (const s of ["opted_in", "explicit", "implied"]) {
      expect(canAutoContactLead({ consentStatus: s, source: "crm_import", importConsentOverride: false }).allowed).toBe(true);
    }
  });

  it("blocks imported unknown consent without override", () => {
    const r = canAutoContactLead({ consentStatus: "unknown", source: "followupboss", importConsentOverride: false });
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe("consent_unknown_no_override");
  });

  it("blocks imported blank consent without override (treats blank as unknown)", () => {
    const r = canAutoContactLead({ consentStatus: "", source: "crm_import", importConsentOverride: false });
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe("consent_unknown_no_override");
  });

  it("allows imported unknown consent WITH override", () => {
    expect(canAutoContactLead({ consentStatus: "unknown", source: "kvcore", importConsentOverride: true }).allowed).toBe(true);
  });

  it("allows non-import unknown consent (lead-initiated channels)", () => {
    expect(canAutoContactLead({ consentStatus: "unknown", source: "webform", importConsentOverride: false }).allowed).toBe(true);
    expect(canAutoContactLead({ consentStatus: "unknown", source: "sms", importConsentOverride: false }).allowed).toBe(true);
  });
});

describe("isImportedSource", () => {
  it("recognizes CRM/import sources", () => {
    for (const s of ["crm_import", "import", "followupboss", "kvcore", "sierra", "liondesk", "Some CRM Sync"]) {
      expect(isImportedSource(s)).toBe(true);
    }
  });
  it("rejects lead-initiated sources", () => {
    for (const s of ["webform", "sms", "inbound", "call", null, undefined, ""]) {
      expect(isImportedSource(s as string)).toBe(false);
    }
  });
});

describe("sanitizeIncomingConsent", () => {
  it("passes through recognized values including opted_out", () => {
    expect(sanitizeIncomingConsent("opted_in")).toBe("opted_in");
    expect(sanitizeIncomingConsent("OPTED_OUT")).toBe("opted_out");
    expect(sanitizeIncomingConsent("Implied")).toBe("implied");
  });

  it("never fabricates implied/explicit from blank or unknown input", () => {
    expect(sanitizeIncomingConsent("")).toBe("unknown");
    expect(sanitizeIncomingConsent(null)).toBe("unknown");
    expect(sanitizeIncomingConsent(undefined)).toBe("unknown");
    expect(sanitizeIncomingConsent("garbage")).toBe("unknown");
  });
});

describe("isNaturalLanguageOptOut", () => {
  it("matches clear natural-language opt-out phrases", () => {
    for (const s of [
      "please stop",
      "Please STOP texting me",
      "stop texting me",
      "stop contacting me",
      "unsubscribe me",
      "don't text me",
      "do not contact me",
      "take me off your list",
      "remove me from the list",
      "leave me alone",
    ]) {
      expect(isNaturalLanguageOptOut(s)).toBe(true);
    }
  });

  it("does NOT match normal conversation", () => {
    for (const s of [
      "yes I'm interested",
      "can we meet tomorrow?",
      "thanks for the info",
      "please don't stop helping me find a house",
      "",
      null,
      undefined,
    ]) {
      expect(isNaturalLanguageOptOut(s as string)).toBe(false);
    }
  });
});
