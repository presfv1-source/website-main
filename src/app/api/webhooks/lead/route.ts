import { NextRequest, NextResponse } from "next/server";
import { logWebhookEvent } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { brokerages, intakeLogs } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";

async function getBrokerageForWebhook(brokerageId: string, providedSecret: string | null) {
  if (!providedSecret) return null;

  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (!brokerage?.webhookSecret) return null;
  if (brokerage.webhookSecret !== providedSecret) return null;

  return brokerage;
}

async function logIntakeRejection(
  brokerageId: string | null,
  status: string,
  errorMessage: string,
  payload: Record<string, unknown>
) {
  if (!brokerageId) return;
  try {
    await db.insert(intakeLogs).values({
      brokerageId,
      source: (typeof payload.source === "string" ? payload.source : null),
      phone: (typeof payload.phone === "string" ? payload.phone : null),
      status,
      errorMessage,
      payload,
    });
  } catch (e) {
    console.warn("[webhooks/lead] Failed to log intake rejection:", e);
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const phone = ((body.phone as string) ?? "").trim();
  const brokerageId = ((body.brokerageId as string) ?? "").trim();

  if (!phone) {
    return NextResponse.json({ success: false, error: "phone is required" }, { status: 400 });
  }
  if (!brokerageId) {
    return NextResponse.json({ success: false, error: "brokerageId is required" }, { status: 400 });
  }

  const secret =
    request.headers.get("x-leadhandler-secret") ??
    request.headers.get("x-webhook-secret") ??
    (typeof body.secret === "string" ? body.secret : null);

  const brokerage = await getBrokerageForWebhook(brokerageId, secret);
  if (!brokerage) {
    await logIntakeRejection(brokerageId, "rejected", "Invalid or missing webhook secret", body);
    return NextResponse.json({ success: false, error: "Invalid or missing webhook secret" }, { status: 401 });
  }

  const subStatus = brokerage.subscriptionStatus ?? "inactive";
  if (subStatus === "canceled" || subStatus === "inactive") {
    await logIntakeRejection(brokerageId, "rejected", "Brokerage subscription inactive", body);
    return NextResponse.json({ success: false, error: "Brokerage subscription inactive" }, { status: 403 });
  }

  try {
    const result = await ingestLeadFromImport({
      brokerageId,
      phone,
      name: typeof body.name === "string" ? body.name.trim() : undefined,
      email: typeof body.email === "string" ? body.email.trim() : undefined,
      source: typeof body.source === "string" ? body.source.trim() : undefined,
      sourceDetail: typeof body.sourceDetail === "string" ? body.sourceDetail.trim() : undefined,
      externalLeadId: typeof body.externalLeadId === "string" ? body.externalLeadId.trim() : undefined,
      intent: typeof body.intent === "string" ? body.intent.trim() : undefined,
      budget: typeof body.budget === "string" ? body.budget.trim() : undefined,
      budgetMin: typeof body.budgetMin === "string" ? body.budgetMin : undefined,
      budgetMax: typeof body.budgetMax === "string" ? body.budgetMax : undefined,
      timeline: typeof body.timeline === "string" ? body.timeline.trim() : undefined,
      area: typeof body.area === "string" ? body.area.trim() : undefined,
      preapproval: typeof body.preapproval === "string" ? body.preapproval.trim() : undefined,
      financing: typeof body.financing === "string" ? body.financing.trim() : undefined,
      propertyAddress: typeof body.propertyAddress === "string" ? body.propertyAddress.trim() : undefined,
      listingUrl: typeof body.listingUrl === "string" ? body.listingUrl.trim() : undefined,
      priceExpectation: typeof body.priceExpectation === "string" ? body.priceExpectation.trim() : undefined,
      notes: typeof body.notes === "string" ? body.notes.trim() : undefined,
      motivation: typeof body.motivation === "string" ? body.motivation.trim() : undefined,
      listingTimeline: typeof body.listingTimeline === "string" ? body.listingTimeline.trim() : undefined,
      hasAgent: typeof body.hasAgent === "string" ? body.hasAgent.trim() : (typeof body.has_agent === "string" ? (body.has_agent as string).trim() : undefined),
      tags: Array.isArray(body.tags) ? body.tags : undefined,
      consentStatus: typeof body.consentStatus === "string" ? body.consentStatus.trim() : undefined,
      consentSource: typeof body.consentSource === "string" ? body.consentSource.trim() : undefined,
      consentSourceUrl: typeof body.consentSourceUrl === "string" ? body.consentSourceUrl.trim() : undefined,
      consentTextVersion: typeof body.consentTextVersion === "string" ? body.consentTextVersion.trim() : undefined,
      consentCapturedBy:
        typeof body.consentCapturedBy === "string"
          ? body.consentCapturedBy.trim()
          : "webhook:lead",
      triggerAi: (() => {
        if (body.triggerAi === true) return true;
        if (body.triggerAi === false) return false;
        const c = (typeof body.consentStatus === "string" ? body.consentStatus : "").trim().toLowerCase();
        return c === "opted_in" || c === "explicit" || c === "implied";
      })(),
    });

    await logWebhookEvent({
      source: "lead-webhook",
      eventType: "new_lead",
      payload: { phone, source: body.source, brokerageId, externalLeadId: body.externalLeadId },
    });

    return NextResponse.json({ success: true, data: result }, { status: 200 });
  } catch (err) {
    console.error("[webhooks/lead]", err);
    const internalError = err instanceof Error ? err.message : "Unknown error";
    await logIntakeRejection(brokerageId, "error", "Processing failed", {
      ...body,
      _internalError: internalError,
    });
    return NextResponse.json({ success: false, error: "Failed to process lead" }, { status: 500 });
  }
}
