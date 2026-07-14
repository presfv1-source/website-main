import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { waitlistEntries } from "@/lib/db/schema";
import { rateLimitByIp } from "@/lib/rate-limit";

const waitlistSchema = z.object({
  email: z.string().email(),
  name: z.string().optional(),
  source: z.string().optional(),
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

  const parsed = waitlistSchema.safeParse(body);
  if (!parsed.success) {
    const msg =
      parsed.error.issues?.map((e) => e.message).join("; ") || parsed.error.message || "Validation failed";
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: msg } },
      { status: 400 }
    );
  }

  try {
    await db.insert(waitlistEntries).values({
      email: parsed.data.email.trim().toLowerCase(),
      name: parsed.data.name,
      source: parsed.data.source,
    });
    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("[waitlist] POST error:", e);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to join waitlist" } },
      { status: 500 }
    );
  }
}
