import Stripe from "stripe";
import { hasStripe } from "./config";
import { env } from "./env.mjs";
import { SEAT_PRICING } from "./marketingContent";

let stripeInstance: Stripe | null = null;

function getStripe(): Stripe | null {
  if (!hasStripe || !env.server.STRIPE_SECRET_KEY?.trim()) return null;
  if (!stripeInstance) {
    stripeInstance = new Stripe(env.server.STRIPE_SECRET_KEY);
  }
  return stripeInstance;
}

const PRICE_PRO = process.env.STRIPE_PRICE_ID_PRO ?? process.env.NEXT_PUBLIC_STRIPE_PRICE_ID_PRO ?? "";
const PRICE_ESSENTIALS = process.env.STRIPE_PRICE_ID_ESSENTIALS ?? "";
const PRICE_ADDITIONAL_AGENT = env.server.STRIPE_PRICE_ID_ADDITIONAL_AGENT ?? "";
const MAX_SELF_SERVICE_AGENT_SEATS = 250;

export function planIdToPriceId(planId: string): string | null {
  if (planId === "pro") return PRICE_PRO || null;
  if (planId === "essentials" || planId === "essential") return PRICE_ESSENTIALS || PRICE_PRO || null;
  return PRICE_PRO || null;
}

export function priceIdToPlan(priceId: string): "pro" {
  return "pro";
}

function handleStripeError(err: unknown, context: string): never {
  if (err instanceof Stripe.errors.StripeError) {
    console.error(`[stripe] ${context}: ${err.type} — ${err.message}`);
    if (err.type === "StripeRateLimitError") {
      throw new Error("Too many requests to billing provider. Please try again in a moment.");
    }
    if (err.type === "StripeConnectionError") {
      throw new Error("Unable to connect to billing provider. Please try again.");
    }
    throw new Error(err.message || "Billing operation failed.");
  }
  if (
    err instanceof Error &&
    (err.message.includes("Additional agent seat pricing") ||
      err.message.includes("No active billing subscription") ||
      err.message.includes("Subscription does not belong") ||
      err.message.includes("This subscription cannot be updated"))
  ) {
    console.error(`[stripe] ${context}: ${err.message}`);
    throw err;
  }
  console.error(`[stripe] ${context}:`, err);
  throw new Error("An unexpected billing error occurred. Please try again.");
}

function normalizePaidAgentSeats(paidAgentSeats?: number): number {
  if (typeof paidAgentSeats !== "number" || !Number.isFinite(paidAgentSeats)) {
    return SEAT_PRICING.includedSeats;
  }
  return Math.min(
    MAX_SELF_SERVICE_AGENT_SEATS,
    Math.max(SEAT_PRICING.includedSeats, Math.round(paidAgentSeats)),
  );
}

function requireAdditionalSeatPrice(additionalSeats: number): void {
  if (additionalSeats > 0 && !PRICE_ADDITIONAL_AGENT) {
    throw new Error("Additional agent seat pricing is not configured. Please contact support.");
  }
}

function buildSubscriptionLineItems(
  priceId: string,
  paidAgentSeats?: number,
): {
  lineItems: Stripe.Checkout.SessionCreateParams.LineItem[];
  requestedSeats: number;
} {
  const requestedSeats = normalizePaidAgentSeats(paidAgentSeats);
  const additionalSeats = Math.max(0, requestedSeats - SEAT_PRICING.includedSeats);
  requireAdditionalSeatPrice(additionalSeats);

  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    { price: priceId, quantity: 1 },
  ];
  if (additionalSeats > 0) {
    lineItems.push({ price: PRICE_ADDITIONAL_AGENT, quantity: additionalSeats });
  }
  return { lineItems, requestedSeats };
}

export interface CheckoutOptions {
  successUrl?: string;
  cancelUrl?: string;
  allowPromotionCodes?: boolean;
  billingAddressCollection?: Stripe.Checkout.SessionCreateParams.BillingAddressCollection;
}

export async function createCheckout(
  priceIdOrPlanId?: string,
  userId?: string,
  email?: string,
  existingCustomerId?: string | null,
  trial?: boolean,
  paidAgentSeats?: number,
  options: CheckoutOptions = {},
): Promise<string> {
  const stripe = getStripe();
  if (!stripe) {
    console.error("[stripe] createCheckout: Stripe not configured — STRIPE_SECRET_KEY is missing");
    throw new Error("Stripe is not configured. Please contact support.");
  }

  const priceId = priceIdOrPlanId
    ? (planIdToPriceId(priceIdOrPlanId) ?? priceIdOrPlanId)
    : planIdToPriceId("pro");
  if (!priceId) {
    console.error("[stripe] createCheckout: No price ID configured");
    throw new Error("No pricing configured. Please contact support.");
  }

  try {
    const baseUrl = env.client.NEXT_PUBLIC_APP_URL;
    const { lineItems, requestedSeats } = buildSubscriptionLineItems(priceId, paidAgentSeats);
    const metadata = { paid_agent_seats: String(requestedSeats) };

    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: "subscription",
      line_items: lineItems,
      success_url: options.successUrl ?? `${baseUrl}/app/onboarding?subscribed=1`,
      cancel_url: options.cancelUrl ?? `${baseUrl}/app/choose-plan?canceled=1`,
      client_reference_id: userId ?? undefined,
      metadata,
      subscription_data: { metadata },
    };

    if (trial) {
      sessionParams.subscription_data = {
        ...sessionParams.subscription_data,
        trial_period_days: 14,
      };
    }

    if (options.allowPromotionCodes != null) {
      sessionParams.allow_promotion_codes = options.allowPromotionCodes;
    }

    if (options.billingAddressCollection) {
      sessionParams.billing_address_collection = options.billingAddressCollection;
    }

    if (existingCustomerId) {
      sessionParams.customer = existingCustomerId;
    } else if (email) {
      sessionParams.customer_email = email;
    }

    const session = await stripe.checkout.sessions.create(sessionParams);
    return session.url ?? "";
  } catch (err) {
    return handleStripeError(err, "createCheckout");
  }
}

export async function createPortal(
  userId?: string,
  email?: string,
  stripeCustomerId?: string | null
): Promise<string> {
  const stripe = getStripe();
  if (!stripe) {
    console.error("[stripe] createPortal: Stripe not configured");
    throw new Error("Stripe is not configured. Please contact support.");
  }

  try {
    let customerId = stripeCustomerId ?? undefined;

    if (!customerId && email) {
      const customers = await stripe.customers.list({ email, limit: 1 });
      customerId = customers.data[0]?.id;
    }

    if (!customerId) {
      console.error("[stripe] createPortal: No customer found");
      throw new Error("No billing account found. Please contact support.");
    }

    const baseUrl = env.client.NEXT_PUBLIC_APP_URL;
    const session = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${baseUrl}/app/billing`,
    });
    return session.url;
  } catch (err) {
    if (err instanceof Error && err.message.includes("No billing account")) throw err;
    return handleStripeError(err, "createPortal");
  }
}

function itemPriceId(item: Stripe.SubscriptionItem): string | null {
  const price = item.price;
  return typeof price?.id === "string" ? price.id : null;
}

function itemQuantity(item: Stripe.SubscriptionItem | undefined): number {
  return typeof item?.quantity === "number" && item.quantity > 0 ? item.quantity : 0;
}

/**
 * Resolve total paid agent seats from a subscription, backward-compatible
 * with legacy single-price subscriptions.
 *
 * New model: a base Pro item (quantity 1) plus an optional additional-agent
 * item whose quantity is the number of seats beyond the included base. Total
 * seats = includedSeats + add-on quantity.
 *
 * Legacy model: a single Pro item whose quantity is the total seat count.
 * Those resolve to at least the included-seats floor.
 */
function resolvePaidSeatQuantityFromSubscription(sub: Stripe.Subscription): number | null {
  const items = sub.items.data;
  if (items.length === 0) return null;

  if (PRICE_ADDITIONAL_AGENT) {
    const addOnItem = items.find((item) => itemPriceId(item) === PRICE_ADDITIONAL_AGENT);
    if (addOnItem) {
      return SEAT_PRICING.includedSeats + itemQuantity(addOnItem);
    }

    // Backward-compatible for subscriptions created before the add-on price
    // model existed, where the base Pro item quantity represented total seats.
    const baseItem = items.find((item) => itemPriceId(item) !== PRICE_ADDITIONAL_AGENT);
    const baseQty = itemQuantity(baseItem);
    if (baseQty > 1) return Math.max(SEAT_PRICING.includedSeats, baseQty);
    return SEAT_PRICING.includedSeats;
  }

  const qty = items[0]?.quantity;
  if (typeof qty !== "number" || qty <= 0) return null;
  return Math.max(SEAT_PRICING.includedSeats, qty);
}

/**
 * Fetch the paid seat quantity from the customer's active subscription.
 *
 * Convention: the `quantity` on the Pro subscription item represents the
 * total number of paid agent seats. Returns `null` if Stripe isn't
 * configured, the customer has no subscription, or the call fails — the
 * caller should fall back to the included-seats default in that case.
 */
export async function getSubscriptionSeatQuantity(
  customerId: string,
  subscriptionId?: string | null,
): Promise<number | null> {
  if (!hasStripe) return null;
  const stripe = getStripe();
  if (!stripe) return null;
  try {
    let sub: Stripe.Subscription | null = null;
    if (subscriptionId) {
      sub = await stripe.subscriptions.retrieve(subscriptionId);
    } else {
      const subs = await stripe.subscriptions.list({ customer: customerId, limit: 1 });
      sub = subs.data[0] ?? null;
    }
    if (!sub) return null;
    if (sub.status === "canceled" || sub.status === "incomplete_expired") return null;
    return resolvePaidSeatQuantityFromSubscription(sub);
  } catch (err) {
    console.error("[stripe] getSubscriptionSeatQuantity:", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function getSubscription(customerId: string): Promise<Stripe.Subscription | null> {
  if (!hasStripe) return null;
  const stripe = getStripe();
  if (!stripe) return null;
  try {
    const subs = await stripe.subscriptions.list({ customer: customerId, limit: 1 });
    return subs.data[0] ?? null;
  } catch (err) {
    console.error("[stripe] getSubscription:", err instanceof Error ? err.message : err);
    return null;
  }
}

function isSubscriptionUpdatable(sub: Stripe.Subscription): boolean {
  return sub.status !== "canceled" && sub.status !== "incomplete_expired";
}

function subscriptionCustomerId(sub: Stripe.Subscription): string | null {
  if (typeof sub.customer === "string") return sub.customer;
  return sub.customer?.id ?? null;
}

async function findSubscriptionForSeatUpdate(
  stripe: Stripe,
  customerId: string,
  subscriptionId?: string | null,
): Promise<Stripe.Subscription> {
  if (subscriptionId) {
    const sub = await stripe.subscriptions.retrieve(subscriptionId);
    if (subscriptionCustomerId(sub) !== customerId) {
      throw new Error("Subscription does not belong to the billing customer.");
    }
    if (!isSubscriptionUpdatable(sub)) {
      throw new Error("This subscription cannot be updated.");
    }
    return sub;
  }

  const subs = await stripe.subscriptions.list({
    customer: customerId,
    limit: 10,
    status: "all",
  });
  const sub = subs.data.find(isSubscriptionUpdatable);
  if (!sub) {
    throw new Error("No active billing subscription found.");
  }
  return sub;
}

export async function updateSubscriptionSeatQuantity(
  customerId: string,
  subscriptionId: string | null | undefined,
  paidAgentSeats: number,
): Promise<{ subscriptionId: string; paidSeatQuantity: number }> {
  const stripe = getStripe();
  if (!stripe) {
    console.error("[stripe] updateSubscriptionSeatQuantity: Stripe not configured");
    throw new Error("Stripe is not configured. Please contact support.");
  }

  try {
    const targetSeats = normalizePaidAgentSeats(paidAgentSeats);
    const additionalSeats = Math.max(0, targetSeats - SEAT_PRICING.includedSeats);
    requireAdditionalSeatPrice(additionalSeats);

    const sub = await findSubscriptionForSeatUpdate(stripe, customerId, subscriptionId);
    const items = sub.items.data;
    const addOnItem = PRICE_ADDITIONAL_AGENT
      ? items.find((item) => itemPriceId(item) === PRICE_ADDITIONAL_AGENT)
      : undefined;
    const baseItem = items.find((item) => itemPriceId(item) !== PRICE_ADDITIONAL_AGENT);
    const updateItems: Stripe.SubscriptionUpdateParams.Item[] = [];

    // Normalize older subscriptions that used the base Pro quantity as total seats.
    if (baseItem && itemQuantity(baseItem) !== 1) {
      updateItems.push({ id: baseItem.id, quantity: 1 });
    }

    if (additionalSeats > 0) {
      if (addOnItem) {
        updateItems.push({ id: addOnItem.id, quantity: additionalSeats });
      } else {
        updateItems.push({ price: PRICE_ADDITIONAL_AGENT, quantity: additionalSeats });
      }
    } else if (addOnItem) {
      updateItems.push({ id: addOnItem.id, deleted: true });
    }

    if (updateItems.length > 0) {
      await stripe.subscriptions.update(sub.id, {
        items: updateItems,
        proration_behavior: "always_invoice",
      });
    }

    return { subscriptionId: sub.id, paidSeatQuantity: targetSeats };
  } catch (err) {
    if (err instanceof Error && !(err instanceof Stripe.errors.StripeError)) {
      console.error("[stripe] updateSubscriptionSeatQuantity:", err.message);
      throw err;
    }
    return handleStripeError(err, "updateSubscriptionSeatQuantity");
  }
}

export interface SubscriptionDetails {
  status: string;
  planId: "pro";
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean;
  cancelAt: number | null;
  latestInvoiceAmount: number | null;
  subscriptionId: string | null;
}

export async function getSubscriptionDetails(customerId: string): Promise<SubscriptionDetails | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  try {
    const subs = await stripe.subscriptions.list({
      customer: customerId,
      limit: 1,
      expand: ["data.latest_invoice"],
    });
    const sub = subs.data[0];
    if (!sub) return null;

    const invoice = sub.latest_invoice as Stripe.Invoice | null;

    return {
      status: sub.status,
      planId: "pro",
      currentPeriodEnd: sub.current_period_end ?? null,
      cancelAtPeriodEnd: sub.cancel_at_period_end ?? false,
      cancelAt: sub.cancel_at ?? null,
      latestInvoiceAmount: invoice?.amount_due ?? null,
      subscriptionId: sub.id,
    };
  } catch (err) {
    console.error("[stripe] getSubscriptionDetails:", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function cancelSubscription(
  subscriptionId: string
): Promise<{ success: boolean; endDate?: number; error?: string }> {
  const stripe = getStripe();
  if (!stripe) return { success: false, error: "Stripe not configured" };

  try {
    const sub = await stripe.subscriptions.update(subscriptionId, {
      cancel_at_period_end: true,
    });

    return { success: true, endDate: sub.current_period_end };
  } catch (err) {
    console.error("[stripe] cancelSubscription:", err instanceof Error ? err.message : err);
    return { success: false, error: err instanceof Error ? err.message : "Cancellation failed" };
  }
}

export async function reactivateSubscription(
  subscriptionId: string
): Promise<{ success: boolean; error?: string }> {
  const stripe = getStripe();
  if (!stripe) return { success: false, error: "Stripe not configured" };

  try {
    await stripe.subscriptions.update(subscriptionId, {
      cancel_at_period_end: false,
    });
    return { success: true };
  } catch (err) {
    console.error("[stripe] reactivateSubscription:", err instanceof Error ? err.message : err);
    return { success: false, error: err instanceof Error ? err.message : "Reactivation failed" };
  }
}
