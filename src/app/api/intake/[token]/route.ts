import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import { validatePhoneNumber } from "@/lib/phone-validation";
import { rateLimitByIp } from "@/lib/rate-limit";

const CONSENT_TEXT_VERSION = "hosted_intake_form_v1";

function stringField(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const rl = rateLimitByIp(request, 12, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ success: false, error: "Too many requests. Please try again in a minute." }, { status: 429 });
  }

  const { token } = await params;
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  if (stringField(body, "company")) {
    return NextResponse.json({ success: true });
  }

  if (body.smsConsent !== true) {
    return NextResponse.json({ success: false, error: "Text message consent is required." }, { status: 400 });
  }

  const name = stringField(body, "name");
  const phoneRaw = stringField(body, "phone");
  if (!name) return NextResponse.json({ success: false, error: "Name is required." }, { status: 400 });
  if (!phoneRaw) return NextResponse.json({ success: false, error: "Mobile number is required." }, { status: 400 });

  const phone = validatePhoneNumber(phoneRaw);
  if (!phone.valid) {
    return NextResponse.json({ success: false, error: "Enter a valid mobile number." }, { status: 400 });
  }

  const [brokerage] = await db
    .select({
      id: brokerages.id,
      subscriptionStatus: brokerages.subscriptionStatus,
    })
    .from(brokerages)
    .where(eq(brokerages.publicIntakeToken, token.toUpperCase()))
    .limit(1);

  if (!brokerage) {
    return NextResponse.json({ success: false, error: "Lead intake form not found." }, { status: 404 });
  }
  if (brokerage.subscriptionStatus === "inactive" || brokerage.subscriptionStatus === "canceled") {
    return NextResponse.json({ success: false, error: "Lead intake is not active for this brokerage." }, { status: 403 });
  }

  const result = await ingestLeadFromImport({
    brokerageId: brokerage.id,
    phone: phone.normalized,
    name,
    email: stringField(body, "email"),
    source: "webform",
    sourceDetail: "hosted_public_intake_form",
    intent: stringField(body, "intent"),
    notes: stringField(body, "message"),
    consentStatus: "explicit",
    consentSource: "hosted_intake_form",
    consentSourceUrl: request.nextUrl.toString(),
    consentTextVersion: CONSENT_TEXT_VERSION,
    consentCapturedBy: "public_intake_form",
    triggerAi: true,
  });

  return NextResponse.json({ success: true, data: result });
}
