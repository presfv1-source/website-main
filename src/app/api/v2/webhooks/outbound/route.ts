import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import {
  resolveBrokerage,
  getOutboundWebhooks,
  createOutboundWebhook,
  updateOutboundWebhook,
  deleteOutboundWebhook,
} from "@/lib/db/queries";
import { WEBHOOK_EVENT_TYPES, isValidEventType } from "@/lib/webhooks";

export async function GET() {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const brokerage = await resolveBrokerage(session!.userId);
  const webhooks = await getOutboundWebhooks(brokerage.id);

  return NextResponse.json({ success: true, data: webhooks, eventTypes: WEBHOOK_EVENT_TYPES });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const body = await req.json();
  const { url, events, secret } = body;

  if (!url || typeof url !== "string") {
    return NextResponse.json({ error: "url is required" }, { status: 400 });
  }

  try {
    new URL(url);
  } catch {
    return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
  }

  if (!Array.isArray(events) || events.length === 0) {
    return NextResponse.json({ error: "At least one event type is required" }, { status: 400 });
  }

  const invalidEvents = events.filter((e: string) => !isValidEventType(e));
  if (invalidEvents.length > 0) {
    return NextResponse.json({ error: `Invalid event types: ${invalidEvents.join(", ")}` }, { status: 400 });
  }

  const brokerage = await resolveBrokerage(session!.userId);

  const webhookSecret = secret || crypto.randomUUID().replace(/-/g, "");

  const webhook = await createOutboundWebhook({
    brokerageId: brokerage.id,
    url,
    events,
    secret: webhookSecret,
  });

  return NextResponse.json({ success: true, data: webhook });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const body = await req.json();
  const { id, url, events, isActive } = body;

  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const brokerage = await resolveBrokerage(session!.userId);
  const existing = await getOutboundWebhooks(brokerage.id);
  const owns = existing.some((w) => w.id === id);
  if (!owns) {
    return NextResponse.json({ error: "Webhook not found" }, { status: 404 });
  }

  if (url) {
    try {
      new URL(url);
    } catch {
      return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
    }
  }

  if (events) {
    if (!Array.isArray(events)) {
      return NextResponse.json({ error: "events must be an array" }, { status: 400 });
    }
    const invalidEvents = events.filter((e: string) => !isValidEventType(e));
    if (invalidEvents.length > 0) {
      return NextResponse.json({ error: `Invalid event types: ${invalidEvents.join(", ")}` }, { status: 400 });
    }
  }

  const updates: { url?: string; events?: string[]; isActive?: boolean } = {};
  if (typeof url === "string") updates.url = url;
  if (Array.isArray(events)) updates.events = events;
  if (typeof isActive === "boolean") updates.isActive = isActive;

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No fields to update" }, { status: 400 });
  }

  const updated = await updateOutboundWebhook(id, updates);
  return NextResponse.json({ success: true, data: updated });
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const { id } = await req.json();
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const brokerage = await resolveBrokerage(session!.userId);
  const existing = await getOutboundWebhooks(brokerage.id);
  const owns = existing.some((w) => w.id === id);
  if (!owns) {
    return NextResponse.json({ error: "Webhook not found" }, { status: 404 });
  }

  const deleted = await deleteOutboundWebhook(id);
  return NextResponse.json({ success: true, data: deleted });
}
