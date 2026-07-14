import { describe, it, expect } from "vitest";
import {
  buildFirstMessageSuffix,
  appendFirstMessageSuffix,
} from "@/lib/sms/first-message-suffix";

describe("buildFirstMessageSuffix", () => {
  it("includes the brokerage name and the literal 'Reply STOP'", () => {
    const s = buildFirstMessageSuffix("Acme Realty");
    expect(s).toContain("Acme Realty");
    expect(s).toMatch(/Reply STOP/i);
  });

  it("falls back to a generic identity when name is empty", () => {
    const s = buildFirstMessageSuffix("");
    expect(s).toMatch(/AI assistant for our team/i);
    expect(s).toMatch(/Reply STOP/i);
  });

  it("is a concise compliance footer, not a second greeting", () => {
    const s = buildFirstMessageSuffix("Acme Realty");
    expect(s).toMatch(/AI assistant for Acme Realty/);
    // Must NOT re-open with a greeting — that produced a doubled first message.
    expect(s).not.toMatch(/Hi,/);
    expect(s).not.toMatch(/help match you with the right agent/);
    expect(s).toMatch(/Reply STOP anytime to opt out\.$/);
  });
});

describe("appendFirstMessageSuffix", () => {
  it("appends the suffix when firstMessageSentAt is null", () => {
    const out = appendFirstMessageSuffix("Hi Alex, are you buying or selling?", "Acme Realty", null);
    expect(out).toContain("Hi Alex");
    expect(out).toContain("Acme Realty");
    expect(out).toMatch(/Reply STOP/i);
  });

  it("does NOT append the suffix when firstMessageSentAt is set", () => {
    const out = appendFirstMessageSuffix("How's tomorrow at 4pm?", "Acme Realty", new Date());
    expect(out).toBe("How's tomorrow at 4pm?");
    expect(out).not.toMatch(/Reply STOP/i);
  });

  it("strips any pre-existing 'reply stop' sentence and replaces it with the canonical suffix exactly once", () => {
    const body = "Hi — quick q. reply stop to opt out anytime.";
    const out = appendFirstMessageSuffix(body, "Acme", null);
    const matches = out.match(/reply\s+stop/gi) ?? [];
    expect(matches.length).toBe(1);
    expect(out).toMatch(/AI assistant for Acme\. Reply STOP anytime to opt out\.$/);
    expect(out).toContain("Hi — quick q.");
  });

  it("ALWAYS guarantees the canonical identity + STOP suffix on first message, even if body already disclosed STOP", () => {
    const body = "Welcome to Acme — Reply STOP to opt out at any time.";
    const out = appendFirstMessageSuffix(body, "Acme", null);
    expect(out).toMatch(/AI assistant for Acme\. Reply STOP anytime to opt out\.$/);
    const matches = out.match(/reply\s+stop/gi) ?? [];
    expect(matches.length).toBe(1);
  });

  it("guarantees the suffix even when the body is essentially nothing but a STOP disclosure", () => {
    const body = "Reply STOP to opt out.";
    const out = appendFirstMessageSuffix(body, "Acme", null);
    expect(out).toMatch(/AI assistant for Acme/);
    expect(out).toMatch(/Reply STOP anytime to opt out\.$/);
  });
});
