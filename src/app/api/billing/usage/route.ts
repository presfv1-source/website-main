import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole, canManageBilling } from "@/lib/guards";
import { resolveBrokerage } from "@/lib/db/queries";
import { db } from "@/lib/db/index";
import { leads, messages } from "@/lib/db/schema";
import { eq, and, sql, gte } from "drizzle-orm";

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;
    if (!canManageBilling(session)) {
      return NextResponse.json(
        { error: "Forbidden", message: "Only the brokerage owner can view billing." },
        { status: 403 }
      );
    }

    const brokerage = await resolveBrokerage(session!.userId);
    const brokerageId = brokerage.id;

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const [statsResult] = await Promise.all([
      db
        .select({
          // Task #115: exclude test leads and their messages from all billing counters.
          messages_sent: sql<number>`count(*) filter (where ${messages.direction} = 'outbound' and ${messages.leadId} not in (select id from ${leads} where ${leads.brokerageId} = ${brokerageId} and ${leads.isTest} = TRUE))::int`,
          leads_received: sql<number>`(select count(*)::int from ${leads} where ${leads.brokerageId} = ${brokerageId} and ${leads.isTest} = FALSE and ${leads.createdAt} >= ${monthStart})`,
          leads_qualified: sql<number>`(select count(*)::int from ${leads} where ${leads.brokerageId} = ${brokerageId} and ${leads.isTest} = FALSE and ${leads.status} in ('qualified','assigned','converted') and ${leads.updatedAt} >= ${monthStart})`,
          leads_routed: sql<number>`(select count(*)::int from ${leads} where ${leads.brokerageId} = ${brokerageId} and ${leads.isTest} = FALSE and ${leads.autoAssigned} = true and ${leads.assignedAt} >= ${monthStart})`,
          avg_qualify_seconds: sql<number>`(select coalesce(avg(extract(epoch from (${leads.lastContactAt} - ${leads.createdAt})))::int, 0) from ${leads} where ${leads.brokerageId} = ${brokerageId} and ${leads.isTest} = FALSE and ${leads.status} in ('qualified','assigned','converted') and ${leads.updatedAt} >= ${monthStart})`,
        })
        .from(messages)
        .where(
          and(
            eq(messages.brokerageId, brokerageId),
            gte(messages.createdAt, monthStart)
          )
        ),
    ]);

    const stats = statsResult[0];

    const avgSeconds = stats?.avg_qualify_seconds ?? 0;
    let avgQualifyTime = "—";
    if (avgSeconds > 0) {
      if (avgSeconds < 60) avgQualifyTime = `${avgSeconds}s`;
      else if (avgSeconds < 3600) avgQualifyTime = `${Math.round(avgSeconds / 60)}m`;
      else avgQualifyTime = `${(avgSeconds / 3600).toFixed(1)}h`;
    }

    return NextResponse.json({
      success: true,
      data: {
        messagesSent: stats?.messages_sent ?? 0,
        leadsReceived: stats?.leads_received ?? 0,
        leadsQualified: stats?.leads_qualified ?? 0,
        leadsRouted: stats?.leads_routed ?? 0,
        avgQualifyTime,
      },
    });
  } catch (err) {
    console.error("[billing/usage]", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
