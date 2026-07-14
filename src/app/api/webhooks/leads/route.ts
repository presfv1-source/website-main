import { NextRequest, NextResponse } from "next/server";
import { processWebformLead } from "@/lib/pipeline";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

async function validateWebhookSecret(
  brokerageId: string,
  providedSecret: string | null
): Promise<boolean> {
  if (!providedSecret) return false;

  const [brokerage] = await db
    .select({ id: brokerages.id, webhookSecret: brokerages.webhookSecret })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (!brokerage?.webhookSecret) return false;

  return brokerage.webhookSecret === providedSecret;
}

export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON body" },
        { status: 400 }
      );
    }

    if (!body.brokerageId || !body.phone) {
      return NextResponse.json(
        { success: false, error: "brokerageId and phone are required" },
        { status: 400 }
      );
    }

    const secret =
      req.headers.get("x-webhook-secret") ??
      (typeof body.secret === "string" ? body.secret : null);

    const brokerageId = String(body.brokerageId);
    const isValid = await validateWebhookSecret(brokerageId, secret);
    if (!isValid) {
      return NextResponse.json(
        { success: false, error: "Invalid or missing webhook secret" },
        { status: 403 }
      );
    }

    const [brok] = await db
      .select({ subscriptionStatus: brokerages.subscriptionStatus })
      .from(brokerages)
      .where(eq(brokerages.id, brokerageId))
      .limit(1);
    const subStatus = brok?.subscriptionStatus ?? "inactive";
    if (subStatus === "canceled" || subStatus === "inactive") {
      return NextResponse.json(
        { success: false, error: "Brokerage subscription inactive" },
        { status: 403 }
      );
    }

    const result = await processWebformLead({
      brokerageId: String(body.brokerageId),
      phone: String(body.phone),
      name: typeof body.name === "string" ? body.name : undefined,
      email: typeof body.email === "string" ? body.email : undefined,
      source: typeof body.source === "string" ? body.source : undefined,
      sourceDetail: typeof body.sourceDetail === "string" ? body.sourceDetail : undefined,
      propertyInterest: typeof body.propertyInterest === "string" ? body.propertyInterest : undefined,
      budget: typeof body.budget === "string" ? body.budget : undefined,
      timeline: typeof body.timeline === "string" ? body.timeline : undefined,
      consentStatus: typeof body.consentStatus === "string" ? body.consentStatus : undefined,
      consentSource: typeof body.consentSource === "string" ? body.consentSource : undefined,
      consentSourceUrl: typeof body.consentSourceUrl === "string" ? body.consentSourceUrl : undefined,
      consentTextVersion: typeof body.consentTextVersion === "string" ? body.consentTextVersion : undefined,
      consentCapturedBy: typeof body.consentCapturedBy === "string" ? body.consentCapturedBy : undefined,
      triggerAi: body.triggerAi === false ? false : true,
    });

    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    console.error("[lead-webhook]", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { success: false, error: "Failed to process lead" },
      { status: 500 }
    );
  }
}
