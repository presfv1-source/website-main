import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { decrypt } from "@/lib/encryption";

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

  if (connection.webhookId && connection.accessTokenEnc) {
    try {
      const token = decrypt(connection.accessTokenEnc);
      await fetch(`https://api.followupboss.com/v1/webhooks/${connection.webhookId}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` },
      });
    } catch (e) {
      console.warn("[fub/disconnect] Failed to remove FUB webhook:", e);
    }
  }

  await db
    .update(crmConnections)
    .set({
      status: "disconnected",
      accessTokenEnc: null,
      refreshTokenEnc: null,
      tokenExpiresAt: null,
      webhookId: null,
      lastError: null,
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, connection.id));

  return NextResponse.json({ success: true });
}
