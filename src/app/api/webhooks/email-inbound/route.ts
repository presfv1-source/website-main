import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { logWebhookEvent } from "@/lib/db/queries";
import { enqueueInboundJob, runInboundJob } from "@/lib/inbound/jobs";
import { verifyResendInboundSignature } from "@/lib/email-intake/signature";

export const runtime = "nodejs";

function collectStrings(value: unknown): string[] {
  if (!value) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(collectStrings);
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return [
      ...collectStrings(obj.email),
      ...collectStrings(obj.address),
      ...collectStrings(obj.to),
      ...collectStrings(obj.recipients),
    ];
  }
  return [];
}

function stringValue(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return stringValue(obj.email) ?? stringValue(obj.address) ?? stringValue(obj.text);
  }
  return undefined;
}

function extractToken(toValues: string[]): string | null {
  for (const value of toValues) {
    const match = value.match(/\bleads-([A-Z2-9]{6,16})@in\.leadhandler\.ai\b/i);
    if (match?.[1]) return match[1].toUpperCase();
  }
  return null;
}

function fallbackEmailId(rawBody: string): string {
  return `resend:${createHash("sha256").update(rawBody).digest("hex").slice(0, 32)}`;
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!verifyResendInboundSignature(rawBody, request.headers)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const event = JSON.parse(rawBody) as Record<string, unknown>;
  const data = ((event.data && typeof event.data === "object") ? event.data : event) as Record<string, unknown>;
  const toValues = [
    ...collectStrings(data.to),
    ...collectStrings(data.recipients),
    ...collectStrings(data.headers),
  ];
  const token = extractToken(toValues);

  if (!token) {
    await logWebhookEvent({
      source: "email-inbound",
      eventType: "missing_token",
      payload: { to: toValues, eventId: event.id ?? data.id ?? null },
    }).catch((err) => console.warn("[email-inbound] Failed to log missing token:", err));
    return NextResponse.json({ success: true, ignored: true });
  }

  const [brokerage] = await db
    .select({ id: brokerages.id })
    .from(brokerages)
    .where(eq(brokerages.publicIntakeToken, token))
    .limit(1);

  if (!brokerage) {
    await logWebhookEvent({
      source: "email-inbound",
      eventType: "unknown_token",
      payload: { token, to: toValues, eventId: event.id ?? data.id ?? null },
    }).catch((err) => console.warn("[email-inbound] Failed to log unknown token:", err));
    return NextResponse.json({ success: true, ignored: true });
  }

  const emailId = String(
    data.email_id ??
    data.emailId ??
    data.message_id ??
    data.messageId ??
    data.id ??
    event.id ??
    fallbackEmailId(rawBody),
  );

  let jobId: string | null = null;
  try {
    const enqueue = await enqueueInboundJob({
      channel: "email",
      messageSid: emailId,
      payload: {
        brokerageId: brokerage.id,
        emailId,
        from: stringValue(data.from),
        subject: stringValue(data.subject),
        text: stringValue(data.text) ?? stringValue(data.text_body),
        html: stringValue(data.html) ?? stringValue(data.html_body),
        to: toValues,
        raw: data,
      },
    });
    if (enqueue.outcome === "duplicate") {
      return NextResponse.json({ success: true, duplicate: true });
    }
    jobId = enqueue.jobId;
  } catch (err) {
    console.error(
      "[email-inbound] FAILED to persist inbound email job - returning 500 so Resend retries:",
      err instanceof Error ? err.message : err,
    );
    return new NextResponse("inbound email capture failed", { status: 500 });
  }

  runInboundJob(jobId).catch((err) => {
    console.error("[email-inbound] Inbound email job dispatch failed (cron will retry):", err instanceof Error ? err.message : err);
  });

  return NextResponse.json({ success: true });
}
