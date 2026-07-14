import { NextRequest, NextResponse } from "next/server";
import { createHmac } from "crypto";
import { clerkClient } from "@clerk/nextjs/server";
import Stripe from "stripe";
import { hasStripe } from "@/lib/config";
import { env } from "@/lib/env.mjs";
import {
  getBrokerageByUserEmail,
  getBrokerageByStripeCustomerId,
  getBrokerageForClerkUser,
  updateBrokerage,
} from "@/lib/db/queries";
import { db } from "@/lib/db";
import { processedStripeEvents } from "@/lib/db/schema";
import { SEAT_PRICING } from "@/lib/marketingContent";
import { eq } from "drizzle-orm";

const WEBHOOK_SECRET = env.server.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
const IS_PROD = process.env.NODE_ENV === "production";
const ADDITIONAL_AGENT_PRICE_ID = env.server.STRIPE_PRICE_ID_ADDITIONAL_AGENT ?? "";

async function unclaimStripeEvent(eventId: string): Promise<void> {
  try {
    await db.delete(processedStripeEvents).where(eq(processedStripeEvents.eventId, eventId));
  } catch (err) {
    console.error("[webhooks/stripe] Failed to unclaim event after error:", err);
  }
}

async function claimStripeEvent(eventId: string, eventType?: string): Promise<"claimed" | "duplicate" | "error"> {
  try {
    const result = await db
      .insert(processedStripeEvents)
      .values({ eventId, eventType })
      .onConflictDoNothing();
    return (result.rowCount ?? 0) > 0 ? "claimed" : "duplicate";
  } catch (err) {
    console.error("[webhooks/stripe] Dedup claim failed:", err);
    return "error";
  }
}

function verifyStripeSignature(
  rawBody: string,
  signature: string | null
): boolean {
  if (!WEBHOOK_SECRET || !signature) return false;
  const parts = signature.split(",").reduce<Record<string, string>>(
    (acc, part) => {
      const [k, v] = part.split("=");
      if (k && v) acc[k.trim()] = v.trim();
      return acc;
    },
    {}
  );
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;
  const payload = `${t}.${rawBody}`;
  const expected = createHmac("sha256", WEBHOOK_SECRET)
    .update(payload)
    .digest("hex");
  return expected === v1;
}

function priceIdToPlanId(priceId: string): "pro" {
  const essentials =
    process.env.STRIPE_PRICE_ID_ESSENTIALS ??
    process.env.NEXT_PUBLIC_STRIPE_PRICE_ID_ESSENTIALS ??
    "";
  const pro =
    process.env.STRIPE_PRICE_ID_PRO ??
    process.env.NEXT_PUBLIC_STRIPE_PRICE_ID_PRO ??
    "";
  if (priceId && essentials && priceId === essentials) return "pro";
  if (priceId && pro && priceId === pro) return "pro";
  console.warn(`[webhooks/stripe] Unknown price ID: ${priceId} — defaulting to pro`);
  return "pro";
}

function getSubscriptionItemPriceId(item: { price?: { id?: string } | string }): string | undefined {
  return typeof item.price === "string" ? item.price : item.price?.id;
}

function getPaidSeatQuantityFromItems(
  items: { data?: { price?: { id?: string } | string; quantity?: number }[] } | undefined,
): number | undefined {
  const rows = items?.data ?? [];
  if (rows.length === 0) return undefined;

  if (ADDITIONAL_AGENT_PRICE_ID) {
    const additionalItem = rows.find((item) => getSubscriptionItemPriceId(item) === ADDITIONAL_AGENT_PRICE_ID);
    const additionalSeats =
      typeof additionalItem?.quantity === "number" && additionalItem.quantity > 0
        ? additionalItem.quantity
        : 0;
    return SEAT_PRICING.includedSeats + additionalSeats;
  }

  const firstQty = rows[0]?.quantity;
  if (typeof firstQty !== "number" || firstQty <= 0) return undefined;
  return Math.max(SEAT_PRICING.includedSeats, firstQty);
}

/** Map Stripe subscription status string to our SubscriptionStatus. */
function mapSubscriptionStatus(
  stripeStatus: string | undefined
): string {
  switch (stripeStatus) {
    case "active":
      return "active";
    case "trialing":
      return "trialing";
    case "past_due":
      return "past_due";
    case "canceled":
    case "unpaid":
      return "canceled";
    case "incomplete":
    case "incomplete_expired":
      return "inactive";
    default:
      return "unknown";
  }
}

async function syncToClerk(
  email: string,
  updates: {
    plan?: "pro";
    subscription_status?: string;
  }
): Promise<void> {
  try {
    const client = await clerkClient();
    const users = await client.users.getUserList({
      emailAddress: [email],
    });
    const user = users.data[0];
    if (user) {
      await client.users.updateUser(user.id, {
        publicMetadata: { ...user.publicMetadata, ...updates },
      });
    }
  } catch (e) {
    console.error(
      "[webhooks/stripe] Clerk sync:",
      e instanceof Error ? e.message : e
    );
  }
}

async function getEmailFromCustomerId(
  customerId: string
): Promise<string | null> {
  if (!hasStripe || !env.server.STRIPE_SECRET_KEY) return null;
  try {
    const StripeLib = await import("stripe");
    const stripe = new StripeLib.default(env.server.STRIPE_SECRET_KEY);
    const customer = await stripe.customers.retrieve(customerId);
    return (customer as Stripe.Customer).email?.trim() ?? null;
  } catch (e) {
    console.error(
      "[webhooks/stripe] customer lookup:",
      e instanceof Error ? e.message : e
    );
    return null;
  }
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("stripe-signature") ?? null;

  // Fail closed in production when secret is missing — never accept unsigned billing events.
  if (!WEBHOOK_SECRET) {
    if (IS_PROD) {
      console.error("[webhooks/stripe] STRIPE_WEBHOOK_SECRET is not configured in production — rejecting");
      try {
        const { sendInternalAlert } = await import("@/lib/email");
        await sendInternalAlert(
          "Stripe webhook secret missing in production",
          "STRIPE_WEBHOOK_SECRET is not configured. All Stripe webhooks are being rejected.",
          { immediate: true }
        );
      } catch { }
      return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
    }
  } else if (!verifyStripeSignature(rawBody, signature)) {
    console.error("[webhooks/stripe] Invalid signature");
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    const event = JSON.parse(rawBody) as {
      id?: string;
      type?: string;
      data?: { object?: Record<string, unknown> };
    };

    const eventId = event.id;
    const type = event?.type;
    const obj = event?.data?.object as Record<string, unknown> | undefined;

    if (eventId) {
      const claimResult = await claimStripeEvent(eventId, type);
      if (claimResult === "duplicate") {
        return NextResponse.json({ received: true, duplicate: true }, { status: 200 });
      }
      if (claimResult === "error") {
        return NextResponse.json({ error: "Temporary failure, please retry" }, { status: 500 });
      }
    }

    // Critical-sync-with-budget: the brokerage DB write (subscription status,
    // seat quantity, grace clocks) must be DURABLE before we ack — a swallowed
    // failure here desyncs billing state and pauses messaging for a paying
    // brokerage. So we AWAIT processing and translate a failure into
    // unclaim + 500 so Stripe retries. But Stripe's webhook deadline is ~10s
    // and slow enrichment (Stripe customer/subscription retrieves, Clerk
    // sync) once accumulated 9 days of timeouts and got the endpoint
    // auto-disabled — so if processing exceeds the budget we ack 200 and let
    // it finish in the background (event stays claimed; the async catch
    // unclaims + alerts if it ultimately fails).
    // 1500ms: DB-only critical sync completes in milliseconds and gets true
    // awaited 500-on-failure semantics; slow Stripe/Clerk enrichment paths
    // (which once timed the endpoint out entirely) fall to the async branch
    // well inside Stripe's deadline (fast-ack contract: < 2s).
    const AWAIT_BUDGET_MS = 1500;
    const work = processStripeEvent(type, obj);
    const outcome = await Promise.race([
      work.then(
        () => ({ kind: "done" as const }),
        (e: unknown) => ({ kind: "error" as const, error: e }),
      ),
      new Promise<{ kind: "timeout" }>((resolve) => {
        const t = setTimeout(() => resolve({ kind: "timeout" }), AWAIT_BUDGET_MS);
        (t as unknown as { unref?: () => void }).unref?.();
      }),
    ]);

    if (outcome.kind === "error") {
      console.error("[webhooks/stripe] Critical sync failed — unclaiming for retry:", outcome.error);
      if (eventId) await unclaimStripeEvent(eventId);
      try {
        const { sendInternalAlert } = await import("@/lib/email");
        await sendInternalAlert(
          "Stripe Webhook Processing Failed",
          `Event: ${eventId ?? "unknown"} (${type ?? "unknown"})\nError: ${outcome.error instanceof Error ? outcome.error.message : String(outcome.error)}\n\nReturned 500 — Stripe will retry automatically.`,
          { immediate: true },
        );
      } catch { }
      return NextResponse.json({ error: "Processing failed, please retry" }, { status: 500 });
    }

    if (outcome.kind === "timeout") {
      console.warn(`[webhooks/stripe] Processing exceeded ${AWAIT_BUDGET_MS}ms — acking 200, finishing async (event ${eventId ?? "unknown"})`);
      attachAsyncFailureHandler(work, eventId, type);
    }

    return NextResponse.json({ received: true }, { status: 200 });
  } catch (e) {
    console.error("[webhooks/stripe] Error parsing event:", e);
    return NextResponse.json({ error: "Invalid event payload" }, { status: 400 });
  }
}

/** Failure handling for events that ran past the response budget: unclaim so
 *  a manual dashboard resend can reprocess, and alert a human. */
function attachAsyncFailureHandler(
  work: Promise<unknown>,
  eventId: string | undefined,
  type: string | undefined,
): void {
  void work.catch(async (e) => {
    console.error("[webhooks/stripe] Async processing failed:", e);
    if (eventId) await unclaimStripeEvent(eventId);
    try {
      const { sendInternalAlert } = await import("@/lib/email");
      await sendInternalAlert(
        "Stripe Webhook Processing Failed",
        `An error occurred while processing a Stripe webhook event.\n\nEvent: ${eventId ?? "unknown"} (${type ?? "unknown"})\nError: ${e instanceof Error ? e.message : String(e)}\n\nEvent has been unclaimed so a manual resend from the dashboard will reprocess.`,
        { immediate: true }
      );
    } catch { }
  });
}

async function processStripeEvent(
  type: string | undefined,
  obj: Record<string, unknown> | undefined,
): Promise<void> {
    // ── checkout.session.completed ──
    if (type === "checkout.session.completed" && obj) {
      const email = (
        obj.customer_email ??
        (obj.customer_details as { email?: string } | undefined)?.email
      ) as string | undefined;

      let planId: "pro" = "pro";
      const line0 = (
        obj.line_items as
          | { data?: { price?: string | { id?: string } }[] }
          | undefined
      )?.data?.[0];
      const priceId =
        typeof line0?.price === "string"
          ? line0.price
          : line0?.price?.id;
      if (priceId) planId = priceIdToPlanId(priceId);

      let subscriptionStatus = "active";
      let trialStartDate: Date | undefined;
      let trialEndDate: Date | undefined;
      let initialSeatQuantity: number | undefined;

      const subscriptionId = obj.subscription as string | undefined;
      if (subscriptionId && hasStripe && env.server.STRIPE_SECRET_KEY) {
        try {
          const StripeLib = await import("stripe");
          const stripe = new StripeLib.default(env.server.STRIPE_SECRET_KEY);
          const sub = await stripe.subscriptions.retrieve(subscriptionId);
          if (sub.status === "trialing") {
            subscriptionStatus = "trialing";
            trialStartDate = sub.trial_start ? new Date(sub.trial_start * 1000) : new Date();
            trialEndDate = sub.trial_end ? new Date(sub.trial_end * 1000) : undefined;
          }
          initialSeatQuantity = getPaidSeatQuantityFromItems(sub.items);
        } catch (e) {
          console.error("[webhooks/stripe] Failed to fetch subscription for trial check:", e);
        }
      }

      const customerId = obj.customer as string | undefined;
      const clientRefId = obj.client_reference_id as string | undefined;

      if (!email?.trim() && !clientRefId) {
        console.warn(`[webhooks/stripe] checkout.session.completed missing both customer_email and client_reference_id`);
      }

      let brokerage = email?.trim()
        ? await getBrokerageByUserEmail(email.trim())
        : null;

      if (!brokerage && clientRefId) {
        brokerage = await getBrokerageForClerkUser(clientRefId);
      }

      if (brokerage) {
        await updateBrokerage(brokerage.id, {
          plan: planId,
          subscriptionStatus,
          ...(customerId ? { stripeCustomerId: customerId } : {}),
          ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
          ...(initialSeatQuantity ? { paidSeatQuantity: initialSeatQuantity } : {}),
          ...(trialStartDate ? { trialStartDate } : {}),
          ...(trialEndDate ? { trialEndDate } : {}),
        });
      }

      if (email?.trim()) {
        await syncToClerk(email.trim(), {
          plan: planId,
          subscription_status: subscriptionStatus,
        });
      }
    }

    // ── customer.subscription.created / updated ──
    // Both events go through the same handler: status mapping, plan id, and seat
    // quantity all live on the subscription object regardless of which event fired.
    if ((type === "customer.subscription.created" || type === "customer.subscription.updated") && obj) {
      const customerId = obj.customer as string | undefined;
      const status = obj.status as string | undefined;
      const subscriptionId = obj.id as string | undefined;
      const mappedStatus = mapSubscriptionStatus(status);

      let planId: "pro" = "pro";
      const items = obj.items as {
        data?: { price?: { id?: string } | string; quantity?: number }[];
      } | undefined;
      const firstItem = items?.data?.[0];
      const itemPriceId = typeof firstItem?.price === "string"
        ? firstItem.price
        : firstItem?.price?.id;
      if (itemPriceId) {
        planId = priceIdToPlanId(itemPriceId);
      }
      // Cache the paid seat count so seat enforcement has a fallback when
      // Stripe is unreachable. New convention: base subscription item plus
      // optional additional-agent item. Legacy single-item quantity is still
      // accepted and floored to the included seat count.
      const seatQuantity = getPaidSeatQuantityFromItems(items);

      let trialUpdate: { trialStartDate?: Date; trialEndDate?: Date } = {};
      if (status === "trialing") {
        const trialStart = obj.trial_start as number | undefined;
        const trialEnd = obj.trial_end as number | undefined;
        if (trialStart) trialUpdate.trialStartDate = new Date(trialStart * 1000);
        if (trialEnd) trialUpdate.trialEndDate = new Date(trialEnd * 1000);
      }

      if (customerId) {
        const brokerage = await getBrokerageByStripeCustomerId(customerId);
        const email = await getEmailFromCustomerId(customerId);
        if (brokerage) {
          // Stamp / clear the past-due timestamp so the owner grace window is
          // anchored to the moment status first transitions into past_due.
          let pastDueUpdate: { subscriptionPastDueSince?: Date | null } = {};
          if (mappedStatus === "past_due" && brokerage.subscriptionStatus !== "past_due") {
            pastDueUpdate.subscriptionPastDueSince = new Date();
          } else if (
            (mappedStatus === "active" || mappedStatus === "trialing") &&
            brokerage.subscriptionPastDueSince
          ) {
            pastDueUpdate.subscriptionPastDueSince = null;
          }
          await updateBrokerage(brokerage.id, {
            plan: planId,
            subscriptionStatus: mappedStatus,
            ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
            ...(seatQuantity ? { paidSeatQuantity: seatQuantity } : {}),
            ...trialUpdate,
            ...pastDueUpdate,
          });
        }
        if (email) {
          await syncToClerk(email, {
            plan: planId,
            subscription_status: mappedStatus,
          });
        }
      }
    }

    // ── customer.subscription.deleted ──
    if (type === "customer.subscription.deleted" && obj) {
      const customerId = obj.customer as string | undefined;
      if (customerId) {
        const brokerage = await getBrokerageByStripeCustomerId(customerId);
        const email = await getEmailFromCustomerId(customerId);
        if (brokerage) {
          await updateBrokerage(brokerage.id, {
            plan: "pro",
            subscriptionStatus: "canceled",
            // Clear the cached paid-seat count on cancellation so seat
            // enforcement falls back to the included-seat default.
            paidSeatQuantity: null,
            // Cancellation supersedes any prior past-due grace window.
            subscriptionPastDueSince: null,
          });

          // The Twilio number is intentionally retained on cancellation: Stripe
          // also fires this event for terminal dunning, so auto-releasing would
          // burn the number for a customer who could just be slow updating a
          // card. Operators release manually for true churn.
          if (brokerage.twilioNumberSid) {
            try {
              const { sendInternalAlert } = await import("@/lib/email");
              await sendInternalAlert(
                `Subscription canceled — Twilio number retained for ${brokerage.id}`,
                `Brokerage ${brokerage.id} (${email ?? "unknown"}) had its subscription canceled.\n\nThe assigned Twilio number (${brokerage.twilioNumberSid}) was NOT auto-released so a recovered customer doesn't lose continuity. Release it manually if this is a true churn.`,
                { immediate: false }
              );
            } catch { }
          }
        }
        if (email) {
          await syncToClerk(email, {
            plan: "pro",
            subscription_status: "canceled",
          });
        }
      }
    }

    // ── invoice.payment_failed ──
    if (type === "invoice.payment_failed" && obj) {
      const customerId = obj.customer as string | undefined;
      const attemptCount = (obj.attempt_count as number | undefined) ?? 1;
      const nextAttempt = obj.next_payment_attempt as number | undefined;
      if (customerId) {
        const brokerage = await getBrokerageByStripeCustomerId(customerId);
        const email = await getEmailFromCustomerId(customerId);
        if (brokerage) {
          await updateBrokerage(brokerage.id, {
            subscriptionStatus: "past_due",
            // Only stamp the timestamp the first time we transition into
            // past_due — subsequent failed retries shouldn't reset the grace clock.
            ...(brokerage.subscriptionStatus !== "past_due" || !brokerage.subscriptionPastDueSince
              ? { subscriptionPastDueSince: new Date() }
              : {}),
          });
        }
        if (email) {
          await syncToClerk(email, { subscription_status: "past_due" });
        }

        try {
          const { sendInternalAlert } = await import("@/lib/email");
          const nextAttemptDate = nextAttempt
            ? new Date(nextAttempt * 1000).toISOString()
            : "no further retries scheduled";
          await sendInternalAlert(
            `Payment Failed (attempt ${attemptCount}) — ${email ?? customerId}`,
            `Stripe payment failed.\n\nCustomer: ${email ?? customerId}\nBrokerage: ${brokerage?.id ?? "unknown"}\nAttempt: ${attemptCount}\nNext retry: ${nextAttemptDate}\n\nIf attempts are exhausted, the subscription will be canceled by Stripe per your dunning settings.`,
            { immediate: attemptCount >= 3 }
          );
        } catch { }
      }
    }

    // ── customer.subscription.trial_will_end ──
    if (type === "customer.subscription.trial_will_end" && obj) {
      const customerId = obj.customer as string | undefined;
      const trialEnd = obj.trial_end as number | undefined;
      if (customerId) {
        const email = await getEmailFromCustomerId(customerId);
        try {
          const { sendInternalAlert } = await import("@/lib/email");
          await sendInternalAlert(
            `Trial ending soon — ${email ?? customerId}`,
            `A customer trial is ending soon.\n\nCustomer: ${email ?? customerId}\nTrial ends: ${trialEnd ? new Date(trialEnd * 1000).toISOString() : "unknown"}\n\nIf they have a payment method, they will be charged automatically. Otherwise the subscription will be canceled.`
          );
        } catch { }
      }
    }

    // ── charge.refunded ──
    if (type === "charge.refunded" && obj) {
      const customerId = obj.customer as string | undefined;
      const amountRefunded = obj.amount_refunded as number | undefined;
      const amountTotal = obj.amount as number | undefined;
      const fullRefund = amountRefunded != null && amountTotal != null && amountRefunded >= amountTotal;
      if (customerId) {
        const brokerage = await getBrokerageByStripeCustomerId(customerId);
        const email = await getEmailFromCustomerId(customerId);
        try {
          const { sendInternalAlert } = await import("@/lib/email");
          await sendInternalAlert(
            `Refund issued (${fullRefund ? "full" : "partial"}) — ${email ?? customerId}`,
            `A refund was issued.\n\nCustomer: ${email ?? customerId}\nBrokerage: ${brokerage?.id ?? "unknown"}\nAmount refunded: $${((amountRefunded ?? 0) / 100).toFixed(2)}\nFull refund: ${fullRefund ? "yes" : "no"}\n\nReview the customer's subscription status and access if needed.`,
            { immediate: true }
          );
        } catch { }
      }
    }

    // ── invoice.payment_succeeded ──
    if (type === "invoice.payment_succeeded" && obj) {
      const customerId = obj.customer as string | undefined;
      const subscriptionId = obj.subscription as string | undefined;
      if (customerId) {
        const brokerage = await getBrokerageByStripeCustomerId(customerId);
        const email = await getEmailFromCustomerId(customerId);

        let planId: "pro" = "pro";
        const lines = obj.lines as { data?: { price?: { id?: string } | string }[] } | undefined;
        const firstLine = lines?.data?.[0];
        const linePriceId = typeof firstLine?.price === "string"
          ? firstLine.price
          : firstLine?.price?.id;
        if (linePriceId) {
          planId = priceIdToPlanId(linePriceId);
        }

        if (brokerage) {
          await updateBrokerage(brokerage.id, {
            plan: planId,
            subscriptionStatus: "active",
            ...(subscriptionId ? { stripeSubscriptionId: subscriptionId as string } : {}),
            // A successful payment clears any prior past-due state.
            ...(brokerage.subscriptionPastDueSince ? { subscriptionPastDueSince: null } : {}),
          });
        }
        if (email) {
          await syncToClerk(email, {
            plan: planId,
            subscription_status: "active",
          });
        }
      }
    }
}
