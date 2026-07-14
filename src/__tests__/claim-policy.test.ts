import { describe, expect, it } from "vitest";
import {
  getClaimTokenLifecycleError,
  isClaimActorEligible,
} from "@/lib/notifications/claim-policy";

describe("claim-token click-time policy", () => {
  const brokerageId = "brokerage-a";

  it("accepts only an active, non-removed actor in the lead's brokerage", () => {
    expect(isClaimActorEligible({ brokerageId, isActive: true, deletedAt: null }, brokerageId)).toBe(true);
    expect(isClaimActorEligible({ brokerageId, isActive: false, deletedAt: null }, brokerageId)).toBe(false);
    expect(isClaimActorEligible({ brokerageId, isActive: true, deletedAt: new Date() }, brokerageId)).toBe(false);
    expect(isClaimActorEligible({ brokerageId: "brokerage-b", isActive: true, deletedAt: null }, brokerageId)).toBe(false);
    expect(isClaimActorEligible(null, brokerageId)).toBe(false);
  });

  it("rejects reused and expired links before assignment", () => {
    const now = new Date("2026-07-14T18:00:00.000Z");
    expect(getClaimTokenLifecycleError({ usedAt: new Date("2026-07-14T17:00:00.000Z"), expiresAt: new Date("2026-07-15T18:00:00.000Z") }, now)).toBe("already_claimed");
    expect(getClaimTokenLifecycleError({ usedAt: null, expiresAt: new Date("2026-07-14T17:59:59.000Z") }, now)).toBe("expired");
    expect(getClaimTokenLifecycleError({ usedAt: null, expiresAt: new Date("2026-07-14T18:00:01.000Z") }, now)).toBeNull();
  });
});
