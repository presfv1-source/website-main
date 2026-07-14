/**
 * Shared helpers for the Live Demo Simulator (Task #96).
 *
 * These pure helpers live outside the API route handler so they can be safely
 * imported by both the route (`src/app/api/owner/test-lead/route.ts`) and
 * server components (e.g. the Trust Center page). Importing non-route exports
 * directly from a `route.ts` file breaks the Turbopack production build, so the
 * shared logic is kept here.
 */

import type { Session } from "@/lib/auth";

// E.164 NANP form: `+1` + area `500` + exchange `555` + 4-digit subscriber.
// MUST match `isSimulatedDestination` in src/lib/twilio.ts (regex
// `/^\+?1?500555\d{4}$/`). Length is 12 chars: `+1500555` (8) + 4 digits.
export const TEST_LEAD_PHONE_PREFIX = "+1500555";

export const SIMULATOR_PRO_PLANS = new Set(["pro", "enterprise"]);

/**
 * Live Demo Simulator gating (Task #96).
 *
 * The simulator can only be invoked by:
 *   - an owner of the brokerage, OR
 *   - a broker on a "pro" or "enterprise" plan.
 *
 * `broker_essential` brokerages are intentionally excluded — the simulator is
 * a Pro+ feature.  We deliberately don't rely on `requireRole("broker")`
 * because in this codebase `broker_essential`, `broker`, and `broker_pro` all
 * normalize to role=`broker`, so role alone cannot distinguish tiers; we gate
 * on plan instead.
 */
export function canRunSimulator(
  session: Pick<Session, "role"> | null | undefined,
  brokerage: { plan?: string | null } | null | undefined,
): boolean {
  if (!session?.role) return false;
  if (session.role === "owner") return true;
  if (session.role === "broker") {
    return SIMULATOR_PRO_PLANS.has(brokerage?.plan ?? "");
  }
  return false;
}

export function makeTestPhone(): string {
  const tail = String(Math.floor(Math.random() * 10000)).padStart(4, "0");
  return `${TEST_LEAD_PHONE_PREFIX}${tail}`;
}
