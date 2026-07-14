import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

function getAppUrl(): string {
  const url = process.env.NEXT_PUBLIC_APP_URL;
  if (!url) throw new Error("NEXT_PUBLIC_APP_URL is not set");
  return url.replace(/\/$/, "");
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const [brokerage] = await db
    .select({ id: brokerages.id, webhookSecret: brokerages.webhookSecret })
    .from(brokerages)
    .where(eq(brokerages.id, session!.brokerageId!))
    .limit(1);

  if (!brokerage?.webhookSecret) {
    return NextResponse.json({ error: "No secure intake key is configured. Generate one first." }, { status: 400 });
  }

  const appUrl = getAppUrl();
  const webhookUrl = `${appUrl}/api/webhooks/lead`;

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-leadhandler-secret": brokerage.webhookSecret,
      },
      body: JSON.stringify({
        brokerageId: session!.brokerageId,
        phone: "+15555550123",
        name: "Test Lead (Lead Intake Test)",
        email: "test@example.com",
        source: "lead_intake_test",
        sourceDetail: "settings_page",
        externalLeadId: `test-${Date.now()}`,
        triggerAi: false,
        consentStatus: "unknown",
        intent: "buying",
        area: "Test Area",
        notes: "Automated lead intake connection test",
      }),
    });

    let responseText = "";
    try {
      responseText = await res.text();
    } catch {}

    if (res.ok) {
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(responseText); } catch {}
      if (parsed.success) {
        return NextResponse.json({
          success: true,
          leadId: (parsed.data as Record<string, unknown>)?.leadId,
        });
      }
    }

    return NextResponse.json({
      success: false,
      error: "Lead intake test returned an error",
      details: {
        webhookUrl,
        status: res.status,
        errorText: responseText.slice(0, 300),
      },
    }, { status: 400 });
  } catch (e) {
    console.error("[test-webhook]", e);
    return NextResponse.json({
      success: false,
      error: "Could not reach the lead intake endpoint",
      details: {
        webhookUrl,
        status: 0,
        errorText: e instanceof Error ? e.message.slice(0, 300) : "Connection failed",
      },
    }, { status: 500 });
  }
}
