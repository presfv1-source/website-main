import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { brokerages, ownerAuditLog } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";

export async function POST(request: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const body = await request.json();
  const { brokerageId } = body;

  if (!brokerageId) {
    return NextResponse.json(
      { success: false, error: { code: "MISSING_PARAM", message: "brokerageId required" } },
      { status: 400 }
    );
  }

  const [brokerage] = await db
    .select({ id: brokerages.id, name: brokerages.name })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (!brokerage) {
    return NextResponse.json(
      { success: false, error: { code: "NOT_FOUND", message: "Brokerage not found" } },
      { status: 404 }
    );
  }

  const cookieStore = await cookies();
  cookieStore.set("lh_owner_impersonate", brokerageId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 4,
  });

  await db.insert(ownerAuditLog).values({
    actorUserId: session!.userId,
    action: "impersonate_start",
    brokerageId,
    metadata: { brokerageName: brokerage.name },
  });

  return NextResponse.json({
    success: true,
    data: { brokerageId, brokerageName: brokerage.name },
  });
}
