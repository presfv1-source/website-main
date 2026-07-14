import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { brokerages, messages, leads, ownerAuditLog } from "@/lib/db/schema";
import { eq, desc, sql } from "drizzle-orm";
import { cancelSubscription, planIdToPriceId } from "@/lib/stripe";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const { id } = await params;

  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, id))
    .limit(1);

  if (!brokerage) {
    return NextResponse.json(
      { success: false, error: { code: "NOT_FOUND", message: "Brokerage not found" } },
      { status: 404 }
    );
  }

  const recentMessages = await db
    .select({
      id: messages.id,
      leadId: messages.leadId,
      direction: messages.direction,
      body: messages.body,
      fromNumber: messages.fromNumber,
      toNumber: messages.toNumber,
      createdAt: messages.createdAt,
      leadPhone: leads.phone,
      leadName: leads.name,
    })
    .from(messages)
    .innerJoin(leads, eq(messages.leadId, leads.id))
    .where(eq(messages.brokerageId, id))
    .orderBy(desc(messages.createdAt))
    .limit(20);

  return NextResponse.json({
    success: true,
    data: { brokerage, messages: recentMessages },
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const { id } = await params;
  const body = await request.json();

  const updates: Record<string, unknown> = {};
  const auditActions: string[] = [];

  if (typeof body.messagingPaused === "boolean") {
    updates.messagingPaused = body.messagingPaused;
    auditActions.push(body.messagingPaused ? "pause_messaging" : "resume_messaging");
  }
  if (typeof body.routingPaused === "boolean") {
    updates.routingPaused = body.routingPaused;
    auditActions.push(body.routingPaused ? "pause_routing" : "resume_routing");
  }
  let numberWarnings: string[] = [];
  if (body.twilioFromNumber !== undefined) {
    const { assignExternalNumber, releaseNumber } = await import("@/lib/twilio-numbers");
    try {
      if (body.twilioFromNumber) {
        const result = await assignExternalNumber(id, body.twilioFromNumber);
        auditActions.push("assign_number");
        if (!result.webhookConfigured) {
          numberWarnings.push("Number assigned but webhooks could not be configured. SMS will not work until webhooks are set up in Twilio.");
        }
      } else {
        const released = await releaseNumber(id);
        if (!released) {
          return NextResponse.json(
            { success: false, error: { code: "RELEASE_FAILED", message: "No number to release or release failed" } },
            { status: 400 }
          );
        }
        auditActions.push("release_number");
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Number operation failed";
      return NextResponse.json(
        { success: false, error: { code: "NUMBER_ERROR", message } },
        { status: 400 }
      );
    }
  }
  if (typeof body.plan === "string" && body.plan === "pro") {
    updates.plan = "pro";
    auditActions.push("change_plan");
  }

  if (body.twilioMessagingServiceSid === null || typeof body.twilioMessagingServiceSid === "string") {
    const raw = (body.twilioMessagingServiceSid ?? "").toString().trim();
    if (raw === "") {
      updates.twilioMessagingServiceSid = null;
      auditActions.push("clear_messaging_service_sid");
    } else if (/^MG[a-fA-F0-9]{32}$/.test(raw)) {
      updates.twilioMessagingServiceSid = raw;
      auditActions.push("set_messaging_service_sid");
    } else {
      return NextResponse.json(
        { success: false, error: { code: "INVALID_SID", message: "Invalid Messaging Service SID. Must start with MG and be 34 characters." } },
        { status: 400 }
      );
    }
  }

  if (typeof body.subscriptionStatus === "string" && body.subscriptionStatus === "canceled") {
    const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, id)).limit(1);
    if (brokerage?.stripeSubscriptionId) {
      const cancelResult = await cancelSubscription(brokerage.stripeSubscriptionId);
      if (!cancelResult.success) {
        return NextResponse.json(
          { success: false, error: { code: "STRIPE_ERROR", message: cancelResult.error ?? "Stripe cancellation failed" } },
          { status: 500 }
        );
      }
    }
    updates.subscriptionStatus = "canceled";
    auditActions.push("cancel_subscription");
  } else if (typeof body.subscriptionStatus === "string" && ["active", "trialing", "inactive", "past_due"].includes(body.subscriptionStatus)) {
    updates.subscriptionStatus = body.subscriptionStatus;
    auditActions.push(`set_status_${body.subscriptionStatus}`);
  }

  if (Object.keys(updates).length === 0 && auditActions.length === 0) {
    return NextResponse.json(
      { success: false, error: { code: "NO_CHANGES", message: "No valid fields to update" } },
      { status: 400 }
    );
  }

  if (Object.keys(updates).length > 0) {
    updates.updatedAt = new Date();
    await db.update(brokerages).set(updates).where(eq(brokerages.id, id));
  }

  for (const action of auditActions) {
    await db.insert(ownerAuditLog).values({
      actorUserId: session!.userId,
      action,
      brokerageId: id,
      metadata: { changes: updates },
    });
  }

  const [updated] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, id))
    .limit(1);

  return NextResponse.json({
    success: true,
    data: updated,
    ...(numberWarnings.length > 0 ? { warnings: numberWarnings } : {}),
  });
}
