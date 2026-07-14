import { db } from "./db";
import { brokerages, users } from "./db/schema";
import { eq, and, sql } from "drizzle-orm";
import { SEAT_PRICING } from "./marketingContent";
import { getSubscriptionSeatQuantity } from "./stripe";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface SeatUsage {
  used: number;
  includedSeats: number;
  paidSeatLimit: number;
  paidSeatSource: "stripe" | "cached" | "default";
  effectiveLimit: number;
  remaining: number;
  isOverLimit: boolean;
  canAddAgent: boolean;
  perAdditionalSeatFee: number;
}

export interface BrokerageSeatContext {
  id: string;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  subscriptionStatus?: string | null;
  /**
   * Trusted paid-seat cache, written ONLY by the Stripe webhook from the
   * subscription item quantity. Distinct from the user-entered
   * `agentCount` team-size estimate, which is NOT a billing entitlement.
   */
  paidSeatQuantity?: number | null;
}

/**
 * Count agent-role users in a brokerage. Owners and brokers do not
 * consume an agent seat (they're managing the team, not working leads).
 */
async function countAgentSeats(brokerageId: string): Promise<number> {
  // Only active agents consume a seat. Deactivated users (e.g. via
  // `removeAgent`, which sets `isActive=false`) free their seat so
  // owners can replace a departing agent without an upgrade.
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(
      and(
        eq(users.brokerageId, brokerageId),
        eq(users.role, "agent"),
        eq(users.isActive, true),
      ),
    );
  return row?.n ?? 0;
}

/**
 * Resolve the paid seat limit for a brokerage.
 *
 * Source-of-truth order:
 *   1. The live Stripe subscription quantity (the canonical paid count).
 *   2. The persisted `brokerages.paidSeatQuantity` written by the
 *      Stripe webhook — used only when Stripe is briefly unreachable.
 *      We deliberately do NOT fall back to user-entered values like
 *      `agentCount`, since those are unverified team-size estimates and
 *      using them as an entitlement source would let owners self-grant
 *      paid seats without billing.
 *   3. The included-seat default from `SEAT_PRICING`.
 *
 * The result is floored at `SEAT_PRICING.includedSeats` so a Pro
 * customer always gets at least the seats their plan advertises, even
 * if Stripe momentarily reports a smaller quantity.
 */
export async function getPaidSeatLimit(
  brokerage: BrokerageSeatContext,
): Promise<{ limit: number; source: "stripe" | "cached" | "default" }> {
  const includedSeats = SEAT_PRICING.includedSeats;
  if (brokerage.stripeCustomerId) {
    const qty = await getSubscriptionSeatQuantity(
      brokerage.stripeCustomerId,
      brokerage.stripeSubscriptionId ?? null,
    );
    if (qty != null) {
      return { limit: Math.max(includedSeats, qty), source: "stripe" };
    }
  }
  // Only trust the cached paid quantity if the subscription is still
  // in a billing-active state. A canceled or inactive subscription
  // means Stripe is no longer collecting for those extra seats, so the
  // cache shouldn't grant entitlement.
  const cacheTrustworthy =
    !brokerage.subscriptionStatus ||
    brokerage.subscriptionStatus === "active" ||
    brokerage.subscriptionStatus === "trialing" ||
    brokerage.subscriptionStatus === "past_due";
  if (
    cacheTrustworthy &&
    brokerage.paidSeatQuantity &&
    brokerage.paidSeatQuantity > 0
  ) {
    return {
      limit: Math.max(includedSeats, brokerage.paidSeatQuantity),
      source: "cached",
    };
  }
  return { limit: includedSeats, source: "default" };
}

/**
 * Compute seat usage for a brokerage.
 *
 * Grandfathering rule: if a brokerage already has more agents than the
 * paid seat limit (because seats were added before this enforcement
 * shipped), those existing agents stay accessible — they just can't add
 * any *new* agents until they upgrade.
 */
export async function getSeatUsage(
  brokerage: BrokerageSeatContext,
): Promise<SeatUsage> {
  const used = await countAgentSeats(brokerage.id);
  const { limit: paidSeatLimit, source: paidSeatSource } =
    await getPaidSeatLimit(brokerage);
  return buildSeatUsage(used, paidSeatLimit, paidSeatSource);
}

function buildSeatUsage(
  used: number,
  paidSeatLimit: number,
  paidSeatSource: "stripe" | "cached" | "default",
): SeatUsage {
  const includedSeats = SEAT_PRICING.includedSeats;
  return {
    used,
    includedSeats,
    paidSeatLimit,
    paidSeatSource,
    effectiveLimit: Math.max(paidSeatLimit, used),
    remaining: Math.max(0, paidSeatLimit - used),
    isOverLimit: used > paidSeatLimit,
    canAddAgent: used < paidSeatLimit,
    perAdditionalSeatFee: SEAT_PRICING.perAdditionalSeatFee,
  };
}

/**
 * Atomically reserve a seat and execute `action` inside the same
 * transaction, so concurrent agent-add requests can't both pass the
 * check and overshoot the paid limit.
 *
 * Implementation:
 *   1. `SELECT ... FOR UPDATE` on the brokerage row inside a tx —
 *      serializes any concurrent reservations for the same brokerage.
 *   2. Recount active agents using the tx (so the count reflects
 *      anything an in-flight sibling tx already committed).
 *   3. If a seat is available, run the caller's `action` inside the
 *      same tx; otherwise abort and return the live usage so the
 *      caller can surface the upgrade-to-add-more-seats message.
 *
 * The paid seat limit is resolved BEFORE the transaction (Stripe is an
 * external call and shouldn't run inside a DB tx), but the recount and
 * insert are atomic.
 */
export async function reserveAgentSeat<T>(
  brokerage: BrokerageSeatContext,
  action: (tx: Tx) => Promise<T>,
): Promise<{ ok: true; result: T } | { ok: false; usage: SeatUsage }> {
  const { limit: paidSeatLimit, source: paidSeatSource } =
    await getPaidSeatLimit(brokerage);

  return await db.transaction(async (tx) => {
    // Lock the brokerage row to serialize concurrent reservations.
    await tx
      .select({ id: brokerages.id })
      .from(brokerages)
      .where(eq(brokerages.id, brokerage.id))
      .for("update");

    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(users)
      .where(
        and(
          eq(users.brokerageId, brokerage.id),
          eq(users.role, "agent"),
          eq(users.isActive, true),
        ),
      );
    const used = row?.n ?? 0;
    const usage = buildSeatUsage(used, paidSeatLimit, paidSeatSource);

    if (!usage.canAddAgent) {
      return { ok: false as const, usage };
    }

    const result = await action(tx);
    return { ok: true as const, result };
  });
}

export function seatLimitMessage(usage: SeatUsage): string {
  return `You've used ${usage.used} of ${usage.paidSeatLimit} paid agent seats. Upgrade your subscription to add more — each additional seat is $${usage.perAdditionalSeatFee}/mo.`;
}
