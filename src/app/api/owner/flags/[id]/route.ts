import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { featureFlags, ownerAuditLog } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const { id } = await params;
  const body = await request.json();

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof body.enabled === "boolean") updates.enabled = body.enabled;
  if (body.notes !== undefined) updates.notes = body.notes || null;

  const [existing] = await db
    .select({ brokerageId: featureFlags.brokerageId, key: featureFlags.key })
    .from(featureFlags)
    .where(eq(featureFlags.id, id))
    .limit(1);

  await db.update(featureFlags).set(updates).where(eq(featureFlags.id, id));

  await db.insert(ownerAuditLog).values({
    actorUserId: session!.userId,
    action: "flag_update",
    brokerageId: existing?.brokerageId ?? null,
    metadata: { flagId: id, key: existing?.key, changes: body },
  });

  return NextResponse.json({ success: true });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const { id } = await params;

  const [existing] = await db
    .select({ brokerageId: featureFlags.brokerageId, key: featureFlags.key })
    .from(featureFlags)
    .where(eq(featureFlags.id, id))
    .limit(1);

  await db.delete(featureFlags).where(eq(featureFlags.id, id));

  await db.insert(ownerAuditLog).values({
    actorUserId: session!.userId,
    action: "flag_delete",
    brokerageId: existing?.brokerageId ?? null,
    metadata: { flagId: id, key: existing?.key },
  });

  return NextResponse.json({ success: true });
}
