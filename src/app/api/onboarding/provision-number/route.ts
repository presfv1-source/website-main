import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth";
import { resolveBrokerage } from "@/lib/db/queries";
import { purchaseNumber, getNumber } from "@/lib/twilio-numbers";

export async function POST(request: NextRequest) {
  const session = await getSessionToken(request);
  if (!session) {
    return NextResponse.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 },
    );
  }
  if (session.role === "agent") {
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Agents cannot provision numbers" } },
      { status: 403 },
    );
  }

  try {
    const brokerage = await resolveBrokerage(session.userId);

    const existing = await getNumber(brokerage.id);
    if (existing) {
      return NextResponse.json({
        success: true,
        data: { phoneNumber: existing, alreadyProvisioned: true },
      });
    }

    const body = await request.json().catch(() => ({}));
    const areaCode = body.areaCode as string | undefined;

    const result = await purchaseNumber(brokerage.id, areaCode);
    if (!result) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "PROVISION_FAILED",
            message: "No numbers available. Try a different area code or try again shortly.",
          },
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      success: true,
      data: { phoneNumber: result.phoneNumber, sid: result.sid },
    });
  } catch (e) {
    console.error("[onboarding/provision-number]", e);
    const message = e instanceof Error ? e.message : "Failed to provision number";
    return NextResponse.json(
      { success: false, error: { code: "PROVISION_ERROR", message } },
      { status: 500 },
    );
  }
}
