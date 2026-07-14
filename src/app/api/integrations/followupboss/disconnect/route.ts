import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { removeRegisteredFubWebhooks } from "@/lib/integrations/fub-webhooks";

export async function POST() {
  const session = await getSession();
  if (!session?.brokerageId || (session.role !== "owner" && session.role !== "broker")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const [connection] = await db
    .select()
    .from(crmConnections)
    .where(and(eq(crmConnections.brokerageId, session.brokerageId), eq(crmConnections.provider, "followupboss")))
    .limit(1);

  if (!connection) {
    return NextResponse.json({ error: "No connection found" }, { status: 404 });
  }

  const cleanup = await removeRegisteredFubWebhooks(connection).catch((err) => ({
    removed: [] as string[],
    failed: [{ webhookId: "unknown", error: err instanceof Error ? err.message : "Webhook cleanup failed" }],
  }));

  await db
    .update(crmConnections)
    .set({
      status: "disconnected",
      accessTokenEnc: null,
      refreshTokenEnc: null,
      tokenExpiresAt: null,
      webhookId: null,
      lastError: null,
      config: {},
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, connection.id));

  return NextResponse.json({
    success: true,
    warnings: cleanup.failed.length > 0
      ? ["The connection was removed, but Follow Up Boss could not confirm removal of every old webhook."]
      : [],
  });
}
