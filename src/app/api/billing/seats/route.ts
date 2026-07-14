import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth";
import { canManageBilling, requireBrokerOwner } from "@/lib/guards";
import { resolveBrokerage, updateBrokerage } from "@/lib/db/queries";
import { SEAT_PRICING } from "@/lib/marketingContent";
import { getSeatUsage } from "@/lib/seats";
import { updateSubscriptionSeatQuantity } from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readPaidAgentSeats(body: unknown): number | null {
  if (!body || typeof body !== "object") return null;
  const data = body as { paidAgentSeats?: unknown; agentCount?: unknown };
  const raw = data.paidAgentSeats ?? data.agentCount;
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(value)) return null;
  return Math.round(value);
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await getSessionToken(request);
    const deny = requireBrokerOwner(session);
    if (deny) return deny;
    if (!canManageBilling(session)) {
      return NextResponse.json(
        { success: false, error: { code: "FORBIDDEN", message: "Only the brokerage owner can manage billing." } },
        { status: 403 },
      );
    }

    const brokerage = await resolveBrokerage(session!.userId, session!.email);
    if (!brokerage?.stripeCustomerId) {
      return NextResponse.json(
        { success: false, error: { code: "NO_BILLING_ACCOUNT", message: "No billing account found." } },
        { status: 400 },
      );
    }

    const body = await request.json().catch(() => ({}));
    const requestedSeats = readPaidAgentSeats(body);
    if (requestedSeats == null) {
      return NextResponse.json(
        { success: false, error: { code: "INVALID_SEATS", message: "Enter a valid paid agent seat count." } },
        { status: 400 },
      );
    }
    if (requestedSeats > 250) {
      return NextResponse.json(
        { success: false, error: { code: "SEAT_LIMIT", message: "Contact support for more than 250 paid seats." } },
        { status: 400 },
      );
    }

    const currentUsage = await getSeatUsage(brokerage);
    const minimumSeats = Math.max(SEAT_PRICING.includedSeats, currentUsage.used);
    if (requestedSeats < minimumSeats) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "SEATS_BELOW_ACTIVE_AGENTS",
            message: `You currently have ${currentUsage.used} active agent${currentUsage.used === 1 ? "" : "s"}. Deactivate agents before lowering paid seats below ${minimumSeats}.`,
          },
        },
        { status: 400 },
      );
    }

    const result = await updateSubscriptionSeatQuantity(
      brokerage.stripeCustomerId,
      brokerage.stripeSubscriptionId,
      requestedSeats,
    );

    await updateBrokerage(brokerage.id, {
      paidSeatQuantity: result.paidSeatQuantity,
      stripeSubscriptionId: result.subscriptionId,
    });

    const updatedUsage = await getSeatUsage({
      ...brokerage,
      paidSeatQuantity: result.paidSeatQuantity,
      stripeSubscriptionId: result.subscriptionId,
    });

    return NextResponse.json({ success: true, data: updatedUsage });
  } catch (err) {
    console.error("[billing/seats PATCH]", err);
    const message =
      err instanceof Error && err.message.includes("Additional agent seat pricing")
        ? err.message
        : err instanceof Error && err.message.includes("No active billing subscription")
        ? err.message
        : "Failed to update paid seats.";
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message } },
      { status: message === "Failed to update paid seats." ? 500 : 400 },
    );
  }
}
