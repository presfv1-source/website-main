import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth";
import { requireBrokerOwner } from "@/lib/guards";
import { resolveBrokerage } from "@/lib/db/queries";
import { createCheckout } from "@/lib/stripe";

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionToken(request);
    const deny = requireBrokerOwner(session);
    if (deny) return deny;
    const body = await request.json().catch(() => ({}));
    const priceId =
      typeof body?.priceId === "string"
        ? body.priceId
        : typeof body?.planId === "string"
        ? body.planId
        : undefined;
    const trial = body?.trial === true;
    const paidAgentSeats =
      typeof body?.paidAgentSeats === "number"
        ? body.paidAgentSeats
        : typeof body?.agentCount === "number"
        ? body.agentCount
        : undefined;

    const brokerage = await resolveBrokerage(session!.userId, session!.email);
    const url = await createCheckout(
      priceId,
      session!.userId,
      session!.email,
      brokerage?.stripeCustomerId ?? null,
      trial,
      paidAgentSeats
    );
    return NextResponse.json({ success: true, data: { url } });
  } catch (err) {
    console.error("[stripe/checkout POST]", err);
    const message =
      err instanceof Error && err.message.includes("Additional agent seat pricing")
        ? err.message
        : "Checkout failed";
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message } },
      { status: message === "Checkout failed" ? 500 : 503 }
    );
  }
}
