import { NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth";
import { requireBrokerOwner } from "@/lib/guards";
import { resolveBrokerage } from "@/lib/db/queries";
import { cancelSubscription, reactivateSubscription } from "@/lib/stripe";

export async function POST() {
  try {
    const session = await getSessionToken();
    const deny = requireBrokerOwner(session);
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    if (!brokerage.stripeSubscriptionId) {
      return NextResponse.json(
        { success: false, error: { code: "NO_SUBSCRIPTION", message: "No active subscription to cancel." } },
        { status: 400 }
      );
    }

    const result = await cancelSubscription(brokerage.stripeSubscriptionId);
    if (!result.success) {
      return NextResponse.json(
        { success: false, error: { code: "CANCEL_FAILED", message: result.error ?? "Cancellation failed" } },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        endDate: result.endDate ? new Date(result.endDate * 1000).toISOString() : null,
      },
    });
  } catch (err) {
    console.error("[billing/cancel]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Cancellation failed" } },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  try {
    const session = await getSessionToken();
    const deny = requireBrokerOwner(session);
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    if (!brokerage.stripeSubscriptionId) {
      return NextResponse.json(
        { success: false, error: { code: "NO_SUBSCRIPTION", message: "No subscription to reactivate." } },
        { status: 400 }
      );
    }

    const result = await reactivateSubscription(brokerage.stripeSubscriptionId);
    if (!result.success) {
      return NextResponse.json(
        { success: false, error: { code: "REACTIVATE_FAILED", message: result.error ?? "Reactivation failed" } },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[billing/reactivate]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Reactivation failed" } },
      { status: 500 }
    );
  }
}
