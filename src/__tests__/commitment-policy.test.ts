import { describe, it, expect } from "vitest";
import {
  isCommitmentFlowEnabledForBrokerage,
  resolveCommitmentFlowByMode,
  isValidRoutingMode,
  DEFAULT_COMMITMENT_FLOW_BY_MODE,
} from "@/lib/commitment/policy";

describe("commitment policy: defaults", () => {
  it("commitment flow defaults ON for round-robin and rules-based, OFF for broker-only", () => {
    expect(DEFAULT_COMMITMENT_FLOW_BY_MODE["round-robin"]).toBe(true);
    expect(DEFAULT_COMMITMENT_FLOW_BY_MODE["rules-based"]).toBe(true);
    expect(DEFAULT_COMMITMENT_FLOW_BY_MODE["broker-only"]).toBe(false);
  });
});

describe("commitment policy: isValidRoutingMode", () => {
  it("accepts the three legal routing modes", () => {
    expect(isValidRoutingMode("round-robin")).toBe(true);
    expect(isValidRoutingMode("broker-only")).toBe(true);
    expect(isValidRoutingMode("rules-based")).toBe(true);
  });
  it("rejects unknown / non-string values", () => {
    expect(isValidRoutingMode("manual")).toBe(false);
    expect(isValidRoutingMode("")).toBe(false);
    expect(isValidRoutingMode(null)).toBe(false);
    expect(isValidRoutingMode(undefined)).toBe(false);
    expect(isValidRoutingMode(42)).toBe(false);
    expect(isValidRoutingMode({ mode: "round-robin" })).toBe(false);
  });
});

describe("commitment policy: resolveCommitmentFlowByMode", () => {
  it("returns defaults when raw is null/undefined/non-object", () => {
    expect(resolveCommitmentFlowByMode(null)).toEqual(DEFAULT_COMMITMENT_FLOW_BY_MODE);
    expect(resolveCommitmentFlowByMode(undefined)).toEqual(DEFAULT_COMMITMENT_FLOW_BY_MODE);
    expect(resolveCommitmentFlowByMode("string")).toEqual(DEFAULT_COMMITMENT_FLOW_BY_MODE);
    expect(resolveCommitmentFlowByMode([])).toEqual(DEFAULT_COMMITMENT_FLOW_BY_MODE);
  });

  it("merges per-mode overrides on top of defaults", () => {
    const merged = resolveCommitmentFlowByMode({ "round-robin": false });
    expect(merged["round-robin"]).toBe(false);
    expect(merged["rules-based"]).toBe(true);
    expect(merged["broker-only"]).toBe(false);
  });

  it("ignores non-boolean override values", () => {
    const merged = resolveCommitmentFlowByMode({
      "round-robin": "yes",
      "rules-based": 1,
      "broker-only": true,
    });
    expect(merged["round-robin"]).toBe(true);
    expect(merged["rules-based"]).toBe(true);
    expect(merged["broker-only"]).toBe(true);
  });

  it("ignores unknown mode keys", () => {
    const merged = resolveCommitmentFlowByMode({ unknownMode: false });
    expect(merged).toEqual(DEFAULT_COMMITMENT_FLOW_BY_MODE);
  });
});

describe("commitment policy: isCommitmentFlowEnabledForBrokerage", () => {
  it("returns false when commitmentSystemEnabled is explicitly false (kill switch)", () => {
    expect(
      isCommitmentFlowEnabledForBrokerage({
        commitmentSystemEnabled: false,
        commitmentFlowByMode: { "round-robin": true },
        routingMode: "round-robin",
      })
    ).toBe(false);
  });

  it("uses default flow for the brokerage's routing mode when commitmentFlowByMode is missing", () => {
    expect(
      isCommitmentFlowEnabledForBrokerage({
        commitmentSystemEnabled: true,
        commitmentFlowByMode: null,
        routingMode: "round-robin",
      })
    ).toBe(true);
    expect(
      isCommitmentFlowEnabledForBrokerage({
        commitmentSystemEnabled: true,
        commitmentFlowByMode: null,
        routingMode: "broker-only",
      })
    ).toBe(false);
  });

  it("respects per-mode overrides", () => {
    expect(
      isCommitmentFlowEnabledForBrokerage({
        commitmentSystemEnabled: true,
        commitmentFlowByMode: { "round-robin": false },
        routingMode: "round-robin",
      })
    ).toBe(false);

    expect(
      isCommitmentFlowEnabledForBrokerage({
        commitmentSystemEnabled: true,
        commitmentFlowByMode: { "broker-only": true },
        routingMode: "broker-only",
      })
    ).toBe(true);
  });

  it("falls back to round-robin when routingMode is invalid/null", () => {
    expect(
      isCommitmentFlowEnabledForBrokerage({
        commitmentSystemEnabled: true,
        commitmentFlowByMode: null,
        routingMode: null,
      })
    ).toBe(true);
    expect(
      isCommitmentFlowEnabledForBrokerage({
        commitmentSystemEnabled: true,
        commitmentFlowByMode: null,
        routingMode: "manual",
      })
    ).toBe(true);
  });

  it("treats undefined commitmentSystemEnabled as enabled (not explicit off)", () => {
    expect(
      isCommitmentFlowEnabledForBrokerage({
        commitmentSystemEnabled: undefined,
        commitmentFlowByMode: null,
        routingMode: "rules-based",
      })
    ).toBe(true);
  });
});
