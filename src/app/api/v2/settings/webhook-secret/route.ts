import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

async function regenerateSecret() {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const newSecret = crypto.randomUUID();

  await db
    .update(brokerages)
    .set({ webhookSecret: newSecret, updatedAt: new Date() })
    .where(eq(brokerages.id, session!.brokerageId!));

  return NextResponse.json({ success: true, webhookSecret: newSecret });
}

export async function POST() {
  return regenerateSecret();
}

export async function PATCH() {
  return regenerateSecret();
}
