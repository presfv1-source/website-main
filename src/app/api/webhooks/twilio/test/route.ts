import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  // Diagnostic endpoint — leaks env presence + brokerage config, so lock it to
  // super-admins. The real inbound Twilio webhook lives at
  // /api/webhooks/twilio/sms and is unaffected by this gate.
  const session = await getSession();
  if (!isSuperAdmin(session)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  try {
    const brokerageNumber = "+18337493359";
    const [brokerage] = await db
      .select({
        id: brokerages.id,
        name: brokerages.name,
        subscriptionStatus: brokerages.subscriptionStatus,
        twilioFromNumber: brokerages.twilioFromNumber,
        messagingPaused: brokerages.messagingPaused,
      })
      .from(brokerages)
      .where(eq(brokerages.twilioFromNumber, brokerageNumber))
      .limit(1);

    return NextResponse.json({
      status: "webhook_endpoint_reachable",
      timestamp: new Date().toISOString(),
      twilioEnv: {
        accountSid: process.env.TWILIO_ACCOUNT_SID ? "SET" : "MISSING",
        authToken: process.env.TWILIO_AUTH_TOKEN ? "SET" : "MISSING",
        fromNumber: process.env.TWILIO_FROM_NUMBER ?? "MISSING",
        a2pReady: process.env.A2P_READY ?? "NOT SET (bypass mode)",
      },
      brokerage: brokerage
        ? {
            id: brokerage.id,
            name: brokerage.name,
            subscriptionStatus: brokerage.subscriptionStatus,
            twilioFromNumber: brokerage.twilioFromNumber,
            messagingPaused: brokerage.messagingPaused,
          }
        : `NO BROKERAGE FOUND for ${brokerageNumber}`,
      webhookPath: "/api/webhooks/twilio/sms",
      expectedTwilioConfig: {
        method: "HTTP POST",
        contentType: "application/x-www-form-urlencoded",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
