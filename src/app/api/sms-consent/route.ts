import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { smsConsentLog } from "@/lib/db/schema";
import { and, eq, gt } from "drizzle-orm";
import { SMS_CONSENT_TEXT } from "@/lib/sms/consent-text";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

const Body = z.object({
  name: z.string().trim().min(1).max(255),
  phone: z.string().trim().min(7).max(20),
  interest: z.string().trim().max(500).optional().nullable(),
  consent: z.literal(true),
});

function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D+/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return `+${digits}`;
  return null;
}

export async function POST(req: NextRequest) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: "Please complete all required fields and confirm consent." },
      { status: 400 },
    );
  }

  const phone = normalizePhone(parsed.data.phone);
  if (!phone) {
    return NextResponse.json(
      { success: false, error: "Please enter a valid mobile phone number." },
      { status: 400 },
    );
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    null;
  const userAgent = req.headers.get("user-agent") ?? null;

  // Per-phone 5-minute dedupe to soak up double-submits without rejecting
  // legitimate retries minutes later.
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
  const recent = await db
    .select({ id: smsConsentLog.id })
    .from(smsConsentLog)
    .where(and(eq(smsConsentLog.phone, phone), gt(smsConsentLog.capturedAt, fiveMinAgo)))
    .limit(1);

  if (recent.length > 0) {
    return NextResponse.json({ success: true, deduped: true });
  }

  try {
    await db.insert(smsConsentLog).values({
      fullName: parsed.data.name,
      phone,
      interest: parsed.data.interest ?? null,
      consentText: SMS_CONSENT_TEXT,
      ipAddress: ip,
      userAgent,
    });
  } catch (err) {
    console.error("[sms-consent] insert failed:", err);
    return NextResponse.json(
      { success: false, error: "Could not record your request. Please try again." },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true });
}
