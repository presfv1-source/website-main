import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { waitlistEntries } from "@/lib/db/schema";
import { rateLimitByIp } from "@/lib/rate-limit";

const demoInquirySchema = z.object({
  fullName: z.string().transform((s) => s.trim()).pipe(z.string().min(1, "Full name is required")),
  phone: z.string().transform((s) => s.trim()).pipe(z.string().min(1, "Phone number is required")),
  email: z.string().email("Valid email is required"),
  interestType: z.enum(["buy", "sell", "both"]),
  preferredArea: z.string().transform((s) => s.trim()).pipe(z.string().min(1, "Preferred area is required")),
  timeline: z.enum(["immediately", "1-3 months", "3-6 months", "6-12 months", "just exploring"]),
  notes: z.string().optional().transform((s) => s?.trim() || undefined),
  smsConsent: z.boolean(),
});

export async function POST(request: NextRequest) {
  const limit = rateLimitByIp(request, 5, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { success: false, error: { code: "RATE_LIMITED", message: "Too many requests. Please try again shortly." } },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  const parsed = demoInquirySchema.safeParse(body);
  if (!parsed.success) {
    const msg =
      parsed.error.issues?.map((e) => e.message).join("; ") || "Validation failed";
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: msg } },
      { status: 400 }
    );
  }

  const { fullName, phone, email, interestType, preferredArea, timeline, notes, smsConsent } = parsed.data;

  const sourceParts = [
    `real-estate-inquiry`,
    `type:${interestType}`,
    `area:${preferredArea.substring(0, 80)}`,
    `timeline:${timeline}`,
    `sms_consent:${smsConsent ? "yes" : "no"}`,
    `phone:${phone.substring(0, 20)}`,
  ];
  if (notes) sourceParts.push(`notes:${notes.substring(0, 120)}`);

  try {
    await db.insert(waitlistEntries).values({
      email: email.trim().toLowerCase(),
      name: fullName,
      source: sourceParts.join(" | "),
    });
  } catch (e) {
    console.error("[real-estate-inquiry] save failed:", e);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to save inquiry" } },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true });
}
