import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export async function GET() {
  const session = await getSession();
  const deny = requireRole(session, 'broker_essential');
  if (deny) return deny;

  const connections = await db
    .select({
      id: crmConnections.id,
      provider: crmConnections.provider,
      status: crmConnections.status,
      lastSyncAt: crmConnections.lastSyncAt,
      lastError: crmConnections.lastError,
      config: crmConnections.config,
      createdAt: crmConnections.createdAt,
    })
    .from(crmConnections)
    .where(eq(crmConnections.brokerageId, session!.brokerageId!));

  const providers: Record<string, { status: string; lastSyncAt: string | null; lastError: string | null; enabled: boolean; config: Record<string, unknown> | null }> = {};
  for (const c of connections) {
    const cfg = (c.config ?? {}) as Record<string, unknown>;
    providers[c.provider] = {
      status: c.status,
      lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
      lastError: c.lastError,
      enabled: cfg.enabled !== false,
      config: cfg,
    };
  }

  return NextResponse.json({ providers });
}
