import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";

export async function PATCH(request: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const enabled = body.emailIntakeTriggerAi === true;

  await db
    .update(brokerages)
    .set({ emailIntakeTriggerAi: enabled, updatedAt: new Date() })
    .where(eq(brokerages.id, session!.brokerageId!));

  return NextResponse.json({ success: true, emailIntakeTriggerAi: enabled });
}
