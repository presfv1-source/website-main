import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole, canManageBilling } from "@/lib/guards";
import { resolveBrokerage } from "@/lib/db/queries";
import { hasStripe } from "@/lib/config";
import { getSubscriptionDetails } from "@/lib/stripe";

export type PlanId = "free" | "pro";

export type SubscriptionStatus = "active" | "inactive" | "past_due" | "canceled" | "trialing";

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;
    if (!canManageBilling(session)) {
      return NextResponse.json(
        { error: "Forbidden", message: "Only the brokerage owner can view billing." },
        { status: 403 }
      );
    }

    if (session!.isDemo || !hasStripe) {
      return NextResponse.json({
        success: true,
        data: { planId: "free" as PlanId, hasStripe },
      });
    }

    const brokerage = await resolveBrokerage(session!.userId);
    const plan = brokerage?.plan;
    const planId: PlanId =
      plan === "pro" || plan === "essential" || plan === "essentials" ? "pro" : "free";
    const subscriptionStatus = (brokerage?.subscriptionStatus as SubscriptionStatus) ?? "inactive";

    let nextBillingDate: string | null = null;
    let billingAmount: number | null = null;
    let cancelAtPeriodEnd = false;
    let cancelAt: string | null = null;

    if (brokerage?.stripeCustomerId) {
      try {
        const details = await getSubscriptionDetails(brokerage.stripeCustomerId);
        if (details) {
          if (details.currentPeriodEnd) {
            nextBillingDate = new Date(details.currentPeriodEnd * 1000).toISOString();
          }
          billingAmount = details.latestInvoiceAmount != null ? details.latestInvoiceAmount / 100 : null;
          cancelAtPeriodEnd = details.cancelAtPeriodEnd;
          if (details.cancelAt) {
            cancelAt = new Date(details.cancelAt * 1000).toISOString();
          }
        }
      } catch (err) {
        console.error("[billing/plan] Failed to fetch Stripe details:", err);
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        planId,
        hasStripe,
        subscriptionStatus,
        nextBillingDate,
        billingAmount,
        cancelAtPeriodEnd,
        cancelAt,
      },
    });
  } catch {
    return NextResponse.json({
      success: true,
      data: { planId: "free" as PlanId, hasStripe },
    });
  }
}
