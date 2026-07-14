import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth";
import { resolveBrokerage } from "@/lib/db/queries";
import { sendSms } from "@/lib/twilio";
import { validatePhoneNumber } from "@/lib/phone-validation";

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
      { success: false, error: { code: "FORBIDDEN", message: "Agents cannot send test SMS" } },
      { status: 403 },
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const phone = body.phone as string | undefined;

    if (!phone) {
      return NextResponse.json(
        { success: false, error: { code: "MISSING_PHONE", message: "Please enter your phone number" } },
        { status: 400 },
      );
    }

    const validation = validatePhoneNumber(phone);
    if (!validation.valid) {
      return NextResponse.json(
        { success: false, error: { code: "INVALID_PHONE", message: validation.reason || "Invalid phone number format" } },
        { status: 400 },
      );
    }

    const brokerage = await resolveBrokerage(session.userId);
    if (!brokerage.twilioFromNumber) {
      return NextResponse.json(
        { success: false, error: { code: "NO_NUMBER", message: "Your brokerage does not have a business texting number yet. Complete the texting number setup step first." } },
        { status: 400 },
      );
    }

    // T107: pass `messagingServiceSid` so the owner-test ping mirrors the
    // production send posture (number + Messaging Service routing). The
    // surrounding NO_NUMBER guard preserves the T106 invariant that
    // launch-readiness requires `twilioFromNumber`.
    const result = await sendSms({
      to: validation.normalized,
      body: "Hey, this is the LeadHandler AI assistant. Your number is live and ready to qualify leads. Reply STOP anytime to opt out.",
      from: brokerage.twilioFromNumber,
      messagingServiceSid: brokerage.twilioMessagingServiceSid,
    });

    if (!result.queued) {
      return NextResponse.json(
        { success: false, error: { code: "SEND_FAILED", message: "Could not send test message. Check business texting setup, sender approval, and billing status." } },
        { status: 502 },
      );
    }

    return NextResponse.json({
      success: true,
      data: { sid: result.sid, to: validation.normalized },
    });
  } catch (e) {
    console.error("[onboarding/test-sms]", e);
    const message = e instanceof Error ? e.message : "Failed to send test SMS";
    return NextResponse.json(
      { success: false, error: { code: "SEND_ERROR", message } },
      { status: 500 },
    );
  }
}
