import { describe, it, expect } from "vitest";
import { parseBudget, projectedLeadValue } from "@/lib/rescue/value";
import { PLAYBOOKS, getPlaybook, suggestPlaybook } from "@/lib/rescue/playbooks";

describe("parseBudget", () => {
  it("returns null for empty input", () => {
    expect(parseBudget(null)).toBeNull();
    expect(parseBudget("")).toBeNull();
    expect(parseBudget(undefined as unknown as string)).toBeNull();
  });

  it("parses single dollar amount with k suffix", () => {
    expect(parseBudget("$425k")).toBe(425_000);
    expect(parseBudget("$350K")).toBe(350_000);
  });

  it("parses millions", () => {
    expect(parseBudget("$1.2M")).toBe(1_200_000);
    expect(parseBudget("$1m")).toBe(1_000_000);
  });

  it("takes the max of a range", () => {
    expect(parseBudget("$500k-$650k")).toBe(650_000);
    expect(parseBudget("500k - 650k")).toBe(650_000);
    expect(parseBudget("$300k to $400k")).toBe(400_000);
  });

  it("falls back to plain numbers", () => {
    expect(parseBudget("450000")).toBe(450_000);
  });

  it("returns null for unparseable strings", () => {
    expect(parseBudget("budget unknown")).toBeNull();
  });
});

describe("projectedLeadValue", () => {
  it("uses default commission * close rate when no budget", () => {
    expect(projectedLeadValue(null)).toBe(2700);
    expect(projectedLeadValue(undefined)).toBe(2700);
  });

  it("computes 3% commission * 30% close rate from parsed budget", () => {
    expect(projectedLeadValue("$500k")).toBe(Math.round(500_000 * 0.03 * 0.3));
  });

  it("uses range max for projection", () => {
    expect(projectedLeadValue("$400k-$600k")).toBe(Math.round(600_000 * 0.03 * 0.3));
  });
});

describe("suggestPlaybook", () => {
  it("suggests checkin for short stale", () => {
    expect(suggestPlaybook(10)).toBe("checkin_30");
    expect(suggestPlaybook(29)).toBe("checkin_30");
  });

  it("suggests price_drop for medium stale", () => {
    expect(suggestPlaybook(30)).toBe("price_drop_60");
    expect(suggestPlaybook(45)).toBe("price_drop_60");
  });

  it("suggests market_update for long stale", () => {
    expect(suggestPlaybook(60)).toBe("market_update_90");
    expect(suggestPlaybook(120)).toBe("market_update_90");
  });
});

describe("getPlaybook", () => {
  it("returns null for invalid id", () => {
    expect(getPlaybook(null)).toBeNull();
    expect(getPlaybook("nonexistent")).toBeNull();
  });

  it("returns playbook for valid id", () => {
    expect(getPlaybook("checkin_30")).toBe(PLAYBOOKS.checkin_30);
    expect(getPlaybook("price_drop_60")).toBe(PLAYBOOKS.price_drop_60);
    expect(getPlaybook("market_update_90")).toBe(PLAYBOOKS.market_update_90);
  });

  it("each playbook has prompt hint and fallback", () => {
    for (const p of Object.values(PLAYBOOKS)) {
      expect(p.promptHint.length).toBeGreaterThan(20);
      expect(p.fallback("Alex")).toContain("Alex");
      expect(p.fallback("")).toBeTruthy();
    }
  });
});
