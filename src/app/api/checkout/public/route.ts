import { NextRequest, NextResponse } from "next/server";
import { env } from "@/lib/env.mjs";
import { rateLimitByIp } from "@/lib/rate-limit";
import { hasStripe } from "@/lib/config";
import { createCheckout } from "@/lib/stripe";
import { SEAT_PRICING } from "@/lib/marketingContent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRICE_PRO =
  process.env.STRIPE_PRICE_ID_PRO ?? process.env.NEXT_PUBLIC_STRIPE_PRICE_ID_PRO ?? "";

function readRequestedSeats(body: unknown): number {
  if (!body || typeof body !== "object") return SEAT_PRICING.includedSeats;
  const data = body as { paidAgentSeats?: unknown; agentCount?: unknown };
  const raw = data.paidAgentSeats ?? data.agentCount;
  const seats = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(seats)) return SEAT_PRICING.includedSeats;
  return Math.round(seats);
}

export async function POST(req: NextRequest) {
  const rl = rateLimitByIp(req, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Too many requests. Please try again shortly." },
      { status: 429 },
    );
  }

  if (!hasStripe || !env.server.STRIPE_SECRET_KEY?.trim()) {
    return NextResponse.json(
      { success: false, error: "Checkout is not available right now. Please contact support." },
      { status: 503 },
    );
  }
  if (!PRICE_PRO) {
    return NextResponse.json(
      { success: false, error: "Pricing is not configured. Please contact support." },
      { status: 503 },
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const paidAgentSeats = readRequestedSeats(body);
    if (paidAgentSeats < SEAT_PRICING.includedSeats || paidAgentSeats > 250) {
      return NextResponse.json(
        { success: false, error: "Choose between 5 and 250 agent seats." },
        { status: 400 },
      );
    }

    const baseUrl = env.client.NEXT_PUBLIC_APP_URL;
    const url = await createCheckout(
      "pro",
      undefined,
      undefined,
      null,
      false,
      paidAgentSeats,
      {
        successUrl: `${baseUrl}/signup?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${baseUrl}/#pricing`,
        allowPromotionCodes: true,
        billingAddressCollection: "auto",
      },
    );
    return NextResponse.json({ success: true, url });
  } catch (err) {
    console.error("[checkout/public]", err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error && err.message.includes("Additional agent seat pricing")
            ? err.message
            : "Could not start checkout. Please try again.",
      },
      { status: err instanceof Error && err.message.includes("Additional agent seat pricing") ? 503 : 500 },
    );
  }
}
