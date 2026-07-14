import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit, rateLimitByIp } from "@/lib/rate-limit";
import { sendSms } from "@/lib/sms";
import { validatePhoneNumber } from "@/lib/phone-validation";
import { env } from "@/lib/env.mjs";

const consentField = z.preprocess((value) => {
  if (value === "true" || value === "on" || value === "1") return true;
  if (value === "false" || value === "off" || value === "0") return false;
  return value;
}, z.boolean().optional());

const DEMO_TEXT_SCHEMA = z.object({
  phone: z.string().min(1),
  consent: consentField,
  smsConsent: consentField,
});

const DEMO_AUDIT_URL = `${(process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://leadhandler.ai").replace(/\/$/, "")}/audit?src=demo-text`;
const DEMO_AUDIT_CTA = `Get your free pipeline audit: ${DEMO_AUDIT_URL}. Reply STOP anytime to opt out.`;

// Demo "Text Me" copy variants. Each one includes identity, the audit CTA,
// and STOP language so the first text stays compliant while the wording rotates.
export const DEMO_TEXT_VARIANTS = [
  `Hi, this is LeadHandler's AI assistant. Your demo request just came in, showing how a new lead can be contacted in under 60 seconds. ${DEMO_AUDIT_CTA}`,
  `LeadHandler AI assistant here. New online leads should not wait hours; this demo shows an under-60-second first touch. ${DEMO_AUDIT_CTA}`,
  `Hi from the LeadHandler AI assistant. Your number was submitted moments ago, and this is the speed your brokerage can bring to new leads. ${DEMO_AUDIT_CTA}`,
  `This is LeadHandler's AI assistant. When a lead raises their hand, we can text in under 60 seconds and keep the next step moving. ${DEMO_AUDIT_CTA}`,
  `LeadHandler AI assistant demo: the follow-up started right away, so you can see how quickly serious leads hear back. ${DEMO_AUDIT_CTA}`,
] as const;

const PER_IP_LIMIT = 8;
const PER_IP_WINDOW_MS = 10 * 60 * 1000;
const PER_NUMBER_LIMIT = 3;
const PER_NUMBER_WINDOW_MS = 24 * 60 * 60 * 1000;

function randomDemoText(): string {
  return DEMO_TEXT_VARIANTS[Math.floor(Math.random() * DEMO_TEXT_VARIANTS.length)]!;
}

function dailyWindowMs(now = new Date()): number {
  const nextUtcMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  );
  return Math.max(60_000, nextUtcMidnight - now.getTime());
}

function dailyKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function demoDailyCap(): number {
  const parsed = Number.parseInt(env.server.DEMO_DAILY_CAP, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 200;
}

export async function POST(request: NextRequest) {
  const ipLimit = rateLimitByIp(request, PER_IP_LIMIT, PER_IP_WINDOW_MS);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { success: false, error: { code: "RATE_LIMITED", message: "Too many demo requests. Please try again shortly." } },
      { status: 429 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: "Invalid JSON body." } },
      { status: 400 },
    );
  }

  const parsed = DEMO_TEXT_SCHEMA.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: "Enter a valid mobile number." } },
      { status: 400 },
    );
  }

  const hasConsent = parsed.data.consent === true || parsed.data.smsConsent === true;
  if (!hasConsent) {
    return NextResponse.json(
      { success: false, error: { code: "SMS_CONSENT_REQUIRED", message: "SMS consent is required before sending the demo text." } },
      { status: 400 },
    );
  }

  const validation = validatePhoneNumber(parsed.data.phone);
  if (!validation.valid) {
    return NextResponse.json(
      { success: false, error: { code: "INVALID_PHONE", message: validation.reason ?? "Enter a valid mobile number." } },
      { status: 400 },
    );
  }

  const numberLimit = rateLimit(
    `demo:text-me:number:${validation.normalized}`,
    PER_NUMBER_LIMIT,
    PER_NUMBER_WINDOW_MS,
  );
  if (!numberLimit.allowed) {
    return NextResponse.json(
      { success: false, error: { code: "NUMBER_THROTTLED", message: "This number has already used the demo recently." } },
      { status: 429 },
    );
  }

  const dailyLimit = rateLimit(
    `demo:text-me:daily:${dailyKey()}`,
    demoDailyCap(),
    dailyWindowMs(),
  );
  if (!dailyLimit.allowed) {
    return NextResponse.json(
      { success: false, error: { code: "DEMO_DAILY_CAP", message: "The demo text limit has been reached for today." } },
      { status: 429 },
    );
  }

  const from = env.server.DEMO_FROM_NUMBER || env.server.TWILIO_FROM_NUMBER;
  if (!from) {
    console.error("[demo/text-me] Missing DEMO_FROM_NUMBER/TWILIO_FROM_NUMBER");
    return NextResponse.json(
      { success: false, error: { code: "DEMO_SENDER_MISSING", message: "The demo sender is not configured." } },
      { status: 503 },
    );
  }

  try {
    const result = await sendSms({
      to: validation.normalized,
      from,
      body: randomDemoText(),
    });

    if (!result) {
      return NextResponse.json(
        { success: false, error: { code: "SEND_FAILED", message: "Could not send the demo text right now." } },
        { status: 502 },
      );
    }

    return NextResponse.json({
      success: true,
      data: { to: validation.normalized, sid: result.sid },
    });
  } catch (error) {
    console.error("[demo/text-me] Send failed:", error);
    return NextResponse.json(
      { success: false, error: { code: "SEND_ERROR", message: "Could not send the demo text right now." } },
      { status: 502 },
    );
  }
}
