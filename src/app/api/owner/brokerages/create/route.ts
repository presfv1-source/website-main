import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { brokerages, users, ownerAuditLog } from "@/lib/db/schema";
import { eq, and, isNull } from "drizzle-orm";
import { getOrCreateBrokerage } from "@/lib/db/queries";

export async function POST(request: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const body = await request.json();
  const { name, ownerEmail, plan, twilioFromNumber } = body;

  if (!name?.trim() || !ownerEmail?.trim()) {
    return NextResponse.json(
      { success: false, error: "Name and owner email are required" },
      { status: 400 }
    );
  }

  const validPlan = "pro";

  try {
    const brokerage = await getOrCreateBrokerage({
      name: name.trim(),
      plan: validPlan,
    });

    let numberWarning: string | undefined;
    if (twilioFromNumber) {
      try {
        const { assignExternalNumber } = await import("@/lib/twilio-numbers");
        const numResult = await assignExternalNumber(brokerage.id, twilioFromNumber);
        if (!numResult.webhookConfigured) {
          numberWarning = "Number assigned but webhooks could not be configured. SMS will not work until webhooks are set up.";
        }
      } catch (numErr) {
        numberWarning = `Number assignment failed: ${numErr instanceof Error ? numErr.message : "Unknown error"}. Brokerage was created without a number.`;
        console.warn("[owner/brokerages/create]", numberWarning);
      }
    }

    const existingUser = await db
      .select()
      .from(users)
      .where(eq(users.email, ownerEmail.trim().toLowerCase()))
      .limit(1);

    if (existingUser.length > 0) {
      await db
        .update(users)
        .set({ brokerageId: brokerage.id, role: "owner", updatedAt: new Date() })
        .where(eq(users.id, existingUser[0].id));
    } else {
      await db.insert(users).values({
        email: ownerEmail.trim().toLowerCase(),
        brokerageId: brokerage.id,
        role: "owner",
        clerkId: `pending_${Date.now()}`,
        name: ownerEmail.split("@")[0],
      });
    }

    await db.insert(ownerAuditLog).values({
      actorUserId: session!.userId,
      action: "create_brokerage",
      brokerageId: brokerage.id,
      metadata: { name, ownerEmail, plan: validPlan, twilioFromNumber },
    });

    return NextResponse.json({
      success: true,
      data: brokerage,
      ...(numberWarning ? { warnings: [numberWarning] } : {}),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[owner/brokerages/create]", message);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
