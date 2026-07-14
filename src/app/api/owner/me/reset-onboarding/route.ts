import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { brokerages, users, ownerAuditLog } from "@/lib/db/schema";
import { getOrCreateBrokerage, getBrokerageByUserEmail } from "@/lib/db/queries";

/**
 * Super-admin-only convenience: resets the caller's own brokerage so they're
 * funneled back through /app/onboarding. Creates a brokerage for the caller
 * if they don't yet have one. Always sets subscriptionStatus = "active".
 */
export async function POST() {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const email = session!.email?.trim().toLowerCase();
  if (!email) {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Session has no email" } },
      { status: 400 },
    );
  }

  let brokerage = await getBrokerageByUserEmail(email);
  if (!brokerage) {
    brokerage = await getOrCreateBrokerage({
      name: `${email.split("@")[0]}'s brokerage`,
      plan: "pro",
    });
    await db
      .update(users)
      .set({ brokerageId: brokerage.id, role: "owner", updatedAt: new Date() })
      .where(eq(users.email, email));
  }

  await db
    .update(brokerages)
    .set({
      subscriptionStatus: "active",
      plan: "pro",
      launchedAt: null,
      smsConsentAgreedAt: null,
      updatedAt: new Date(),
    })
    .where(eq(brokerages.id, brokerage.id));

  await db.insert(ownerAuditLog).values({
    actorUserId: session!.userId,
    action: "reset_self_onboarding",
    brokerageId: brokerage.id,
    metadata: { email },
  });

  return NextResponse.json({
    success: true,
    data: {
      brokerageId: brokerage.id,
      brokerageName: brokerage.name,
      redirectTo: "/app/onboarding",
    },
  });
}
