import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { db } from "@/lib/db";
import { brokerages, intakeLogs } from "@/lib/db/schema";
import { and, desc, eq, inArray } from "drizzle-orm";
import { ensureBrokeragePublicIntakeToken } from "@/lib/intake-tokens";

function getAppUrl(): string {
  const url = process.env.NEXT_PUBLIC_APP_URL;
  if (!url) throw new Error("NEXT_PUBLIC_APP_URL is not set");
  return url.replace(/\/$/, "");
}

export async function GET(_request: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker_essential");
  if (deny) return deny;

  const [brokerage] = await db
    .select({
      id: brokerages.id,
      webhookSecret: brokerages.webhookSecret,
      publicIntakeToken: brokerages.publicIntakeToken,
      emailIntakeTriggerAi: brokerages.emailIntakeTriggerAi,
    })
    .from(brokerages)
    .where(eq(brokerages.id, session!.brokerageId!))
    .limit(1);

  if (!brokerage) {
    return NextResponse.json({ error: "Brokerage not found" }, { status: 404 });
  }

  const appUrl = getAppUrl();
  const publicIntakeToken = brokerage.publicIntakeToken ?? await ensureBrokeragePublicIntakeToken(brokerage.id);
  const webhookUrl = `${appUrl}/api/webhooks/lead`;
  const publicFormUrl = `${appUrl}/intake/${publicIntakeToken}`;
  const emailForwardingAddress = `leads-${publicIntakeToken}@in.leadhandler.ai`;
  const secret = brokerage.webhookSecret ?? "";
  const masked = secret ? "********" + secret.slice(-4) : "";

  const [lastEmailLog] = await db
    .select({ receivedAt: intakeLogs.receivedAt, status: intakeLogs.status })
    .from(intakeLogs)
    .where(and(eq(intakeLogs.brokerageId, brokerage.id), inArray(intakeLogs.source, ["zillow", "realtor", "homescom", "email"])))
    .orderBy(desc(intakeLogs.receivedAt))
    .limit(1);
  const [lastWebformLog] = await db
    .select({ receivedAt: intakeLogs.receivedAt, status: intakeLogs.status })
    .from(intakeLogs)
    .where(and(eq(intakeLogs.brokerageId, brokerage.id), eq(intakeLogs.source, "webform")))
    .orderBy(desc(intakeLogs.receivedAt))
    .limit(1);

  const isOwner = session!.role === "owner" || session!.role === "broker";

  return NextResponse.json({
    webhookUrl,
    webhookSecretMasked: masked,
    ...(isOwner ? { webhookSecret: secret } : {}),
    brokerageId: brokerage.id,
    headerName: "x-leadhandler-secret",
    publicIntakeToken,
    emailForwardingAddress,
    publicFormUrl,
    emailIntakeTriggerAi: brokerage.emailIntakeTriggerAi !== false,
    lastEmailReceivedAt: lastEmailLog?.receivedAt ?? null,
    lastEmailStatus: lastEmailLog?.status ?? null,
    lastWebformReceivedAt: lastWebformLog?.receivedAt ?? null,
    lastWebformStatus: lastWebformLog?.status ?? null,
  });
}
