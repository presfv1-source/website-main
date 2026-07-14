import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { brokerages, crmConnections } from "@/lib/db/schema";
import { getCrmWritebackBacklog, retryDeadCrmWritebacks } from "@/lib/integrations/crm-writeback-queue";
import { brokerSafeFubError } from "@/lib/integrations/fub-errors";
import {
  buildFubWebhookUrl,
  fubWebhookSecretFingerprint,
} from "@/lib/integrations/fub-webhook-contract";
import { buildFubConnectionHealth } from "@/lib/integrations/fub-health";
import { verifyRegisteredFubWebhooks } from "@/lib/integrations/fub-webhooks";

export async function GET() {
  const session = await getSession();
  if (!session?.brokerageId || (session.role !== "owner" && session.role !== "broker")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const [connection] = await db
    .select()
    .from(crmConnections)
    .where(
      and(
        eq(crmConnections.brokerageId, session.brokerageId),
        eq(crmConnections.provider, "followupboss"),
      ),
    )
    .limit(1);

  if (!connection || connection.status !== "connected") {
    return NextResponse.json({ success: true, data: { connected: false } });
  }

  const config = (connection.config ?? {}) as Record<string, unknown>;
  const [brokerage] = await db
    .select({ webhookSecret: brokerages.webhookSecret })
    .from(brokerages)
    .where(eq(brokerages.id, session.brokerageId))
    .limit(1);
  const webhookContractReady = config.fubWebhookContractVersion === 2
    && typeof brokerage?.webhookSecret === "string"
    && config.fubWebhookSecretHash === fubWebhookSecretFingerprint(brokerage.webhookSecret);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? null;
  const verification = webhookContractReady && appUrl && brokerage?.webhookSecret
    ? await verifyRegisteredFubWebhooks(
        connection,
        buildFubWebhookUrl(appUrl, session.brokerageId, brokerage.webhookSecret),
      ).catch(() => ({ verifiedEvents: [] as string[], failures: [], checkedAt: null }))
    : { verifiedEvents: [] as string[], failures: [], checkedAt: null };
  const backlog = await getCrmWritebackBacklog(session.brokerageId);
  const health = buildFubConnectionHealth({
    config,
    lastError: connection.lastError,
    webhookContractReady,
    verifiedWebhookEvents: verification.verifiedEvents,
    accountIdentifier: connection.externalAccountId,
    backlog,
  });

  return NextResponse.json({
    success: true,
    data: {
      ...health,
      webhookVerification: {
        checkedAt: verification.checkedAt,
        failures: verification.failures.map((failure) => ({ event: failure.event, error: failure.error })),
      },
      lastError: connection.lastError ? brokerSafeFubError(connection.lastError) : null,
    },
  });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.brokerageId || (session.role !== "owner" && session.role !== "broker")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  const body = await request.json().catch(() => null) as { action?: string } | null;
  if (body?.action !== "retry_failed_writebacks") {
    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  }
  const retried = await retryDeadCrmWritebacks(session.brokerageId);
  return NextResponse.json({ success: true, data: { retried } });
}
