import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { brokerages, messages } from "@/lib/db/schema";
import { desc, sql, eq } from "drizzle-orm";

export async function GET() {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const rows = await db
    .select({
      id: brokerages.id,
      name: brokerages.name,
      plan: brokerages.plan,
      subscriptionStatus: brokerages.subscriptionStatus,
      twilioFromNumber: brokerages.twilioFromNumber,
      messagingPaused: brokerages.messagingPaused,
      routingPaused: brokerages.routingPaused,
      stripeCustomerId: brokerages.stripeCustomerId,
      stripeSubscriptionId: brokerages.stripeSubscriptionId,
      createdAt: brokerages.createdAt,
      updatedAt: brokerages.updatedAt,
      lastActivityTime: sql<string>`(
        SELECT MAX(m.created_at)::text
        FROM messages m
        WHERE m.brokerage_id = ${brokerages.id}
      )`,
    })
    .from(brokerages)
    .orderBy(desc(brokerages.createdAt));

  return NextResponse.json({ success: true, data: rows });
}
