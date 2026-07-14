import { timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages, crmConnections } from "@/lib/db/schema";
import { enqueueInboundJob } from "@/lib/inbound/jobs";
import type { FubWebhookInboxPayload } from "@/lib/integrations/fub-webhook-inbox";
import {
  FUB_WEBHOOK_CHANNEL,
  fubWebhookEventKey,
  verifyFubWebhookSignature,
} from "@/lib/integrations/fub-webhook-contract";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

const MAX_WEBHOOK_BYTES = 1_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function secretMatches(storedSecret: string, providedSecret: string | null): boolean {
  if (!providedSecret) return false;
  const stored = Buffer.from(storedSecret);
  const provided = Buffer.from(providedSecret);
  return stored.length === provided.length && timingSafeEqual(stored, provided);
}

/**
 * Authenticated FUB event inbox. This handler deliberately does no provider
 * fetches or lead mutation. It verifies, persists with an idempotency key, and
 * acknowledges; the canonical inbound-jobs worker owns all processing/retry.
 */
export async function POST(request: NextRequest) {
  const brokerageId = request.nextUrl.searchParams.get("brokerageId");
  if (!brokerageId) {
    return NextResponse.json({ error: "Missing brokerageId" }, { status: 400 });
  }
  if (!UUID.test(brokerageId)) {
    return NextResponse.json({ error: "Invalid brokerageId format" }, { status: 400 });
  }

  // Fail closed when either verification layer cannot be evaluated. A 503 is
  // intentional: FUB should retry after an operator repairs configuration.
  const systemKey = process.env.FUB_SYSTEM_KEY;
  if (!systemKey) {
    console.error("[fub/webhook] FUB_SYSTEM_KEY is not configured");
    return NextResponse.json({ error: "Webhook verification unavailable" }, { status: 503 });
  }

  const [brokerage] = await db
    .select({ webhookSecret: brokerages.webhookSecret })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);
  if (!brokerage?.webhookSecret) {
    console.error("[fub/webhook] Brokerage webhook verification is not configured:", brokerageId);
    return NextResponse.json({ error: "Webhook verification unavailable" }, { status: 503 });
  }

  const providedSecret = request.headers.get("x-webhook-secret")
    ?? request.nextUrl.searchParams.get("secret");
  if (!secretMatches(brokerage.webhookSecret, providedSecret)) {
    console.warn("[fub/webhook] Invalid webhook secret for brokerage:", brokerageId);
    return NextResponse.json({ error: "Invalid webhook secret" }, { status: 401 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ error: "Webhook payload too large" }, { status: 413 });
  }
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ error: "Webhook payload too large" }, { status: 413 });
  }
  if (!verifyFubWebhookSignature(rawBody, request.headers.get("fub-signature"), systemKey)) {
    console.warn("[fub/webhook] Invalid FUB signature for brokerage:", brokerageId);
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  let notification: Record<string, unknown>;
  try {
    notification = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const event = typeof notification.event === "string" ? notification.event : "";
  if (event !== "peopleCreated" && event !== "peopleUpdated") {
    return NextResponse.json({ ok: true, skipped: "unsupported_event" });
  }

  const [connection] = await db
    .select({ id: crmConnections.id, status: crmConnections.status, config: crmConnections.config })
    .from(crmConnections)
    .where(
      and(
        eq(crmConnections.brokerageId, brokerageId),
        eq(crmConnections.provider, "followupboss"),
      ),
    )
    .limit(1);
  if (!connection || connection.status !== "connected") {
    return NextResponse.json({ error: "No active Follow Up Boss connection" }, { status: 404 });
  }
  const config = (connection.config ?? {}) as Record<string, unknown>;
  if (config.enabled === false) {
    return NextResponse.json({ ok: true, skipped: "integration_disabled" });
  }

  const payload: FubWebhookInboxPayload = {
    version: 1,
    brokerageId,
    event,
    notification,
    receivedAt: new Date().toISOString(),
  };

  try {
    const enqueued = await enqueueInboundJob({
      channel: FUB_WEBHOOK_CHANNEL,
      messageSid: fubWebhookEventKey(brokerageId, rawBody),
      payload,
      brokerageId,
    });
    console.info(
      "[fub/webhook] event=%s brokerageId=%s inbox=%s",
      event,
      brokerageId,
      enqueued.outcome,
    );
    return NextResponse.json(
      {
        ok: true,
        accepted: true,
        duplicate: enqueued.outcome === "duplicate",
      },
      { status: 202 },
    );
  } catch (error) {
    // Never acknowledge an event that was not durably captured. Returning 503
    // asks FUB to redeliver instead of silently losing an intake notification.
    console.error(
      "[fub/webhook] Durable inbox write failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json({ error: "Webhook inbox unavailable" }, { status: 503 });
  }
}
