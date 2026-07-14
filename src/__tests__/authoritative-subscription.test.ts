import { describe, it, expect } from "vitest";
import { requireActiveSubscription } from "@/lib/guards";
import type { Session } from "@/lib/auth";

function session(overrides: Partial<Session>): Session {
  return {
    userId: "u1",
    role: "owner",
    effectiveRole: "owner",
    name: "Owner",
    email: "owner@example.com",
    isDemo: false,
    agentId: undefined,
    dbUserId: "db1",
    brokerageId: "brk1",
    platformRole: null,
    subscriptionStatus: undefined,
    trialEndDate: undefined,
    ...overrides,
  };
}

describe("requireActiveSubscription — brokerage DB is authoritative", () => {
  it("allows access when the DB-sourced session status is active", () => {
    const deny = requireActiveSubscription(session({ subscriptionStatus: "active" }));
    expect(deny).toBeNull();
  });

  it("denies (402) when the DB-sourced session status is past_due", () => {
    const deny = requireActiveSubscription(session({ subscriptionStatus: "past_due" }));
    expect(deny).not.toBeNull();
    expect(deny!.status).toBe(402);
  });

  it("an explicit brokerage status overrides the session value", () => {
    // Session says active (e.g. stale Clerk cache), but the authoritative
    // brokerage row passed explicitly says canceled → must deny.
    const deny = requireActiveSubscription(session({ subscriptionStatus: "active" }), "canceled");
    expect(deny).not.toBeNull();
    expect(deny!.status).toBe(402);
  });

  it("treats a missing status as inactive and denies", () => {
    const deny = requireActiveSubscription(session({ subscriptionStatus: undefined }));
    expect(deny).not.toBeNull();
    expect(deny!.status).toBe(402);
  });

  it("super-admins bypass the subscription gate regardless of status", () => {
    const deny = requireActiveSubscription(session({ subscriptionStatus: "canceled", platformRole: "super_admin" }));
    expect(deny).toBeNull();
  });
});
