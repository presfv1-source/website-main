import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { featureFlags, brokerages, ownerAuditLog } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export async function GET(request: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const brokerageId = request.nextUrl.searchParams.get("brokerageId");

  let rows;
  if (brokerageId) {
    rows = await db
      .select({
        id: featureFlags.id,
        brokerageId: featureFlags.brokerageId,
        brokerageName: brokerages.name,
        key: featureFlags.key,
        enabled: featureFlags.enabled,
        notes: featureFlags.notes,
        updatedAt: featureFlags.updatedAt,
      })
      .from(featureFlags)
      .innerJoin(brokerages, eq(featureFlags.brokerageId, brokerages.id))
      .where(eq(featureFlags.brokerageId, brokerageId))
      .orderBy(featureFlags.key);
  } else {
    rows = await db
      .select({
        id: featureFlags.id,
        brokerageId: featureFlags.brokerageId,
        brokerageName: brokerages.name,
        key: featureFlags.key,
        enabled: featureFlags.enabled,
        notes: featureFlags.notes,
        updatedAt: featureFlags.updatedAt,
      })
      .from(featureFlags)
      .innerJoin(brokerages, eq(featureFlags.brokerageId, brokerages.id))
      .orderBy(featureFlags.key);
  }

  return NextResponse.json({ success: true, data: rows });
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const body = await request.json();
  const { brokerageId, key, enabled, notes } = body;

  if (!brokerageId || !key) {
    return NextResponse.json(
      { success: false, error: { code: "MISSING_PARAM", message: "brokerageId and key required" } },
      { status: 400 }
    );
  }

  const [flag] = await db
    .insert(featureFlags)
    .values({
      brokerageId,
      key,
      enabled: enabled ?? false,
      notes: notes ?? null,
    })
    .returning();

  await db.insert(ownerAuditLog).values({
    actorUserId: session!.userId,
    action: "flag_create",
    brokerageId,
    metadata: { key, enabled: enabled ?? false },
  });

  return NextResponse.json({ success: true, data: flag });
}
