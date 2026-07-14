import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db";
import { users, brokerages } from "@/lib/db/schema";

/**
 * Platform user & role management (super_admin only).
 *
 * GET  → every user with their role, platform role, and brokerage, plus the
 *        brokerage list for the move dropdown.
 * PATCH → change a user's role / brokerage / active flag / platform role.
 *
 * Safety rails:
 *   - You can never edit your own row (no self-demotion / self-lockout).
 *   - You can never modify another super_admin row (platform admins are
 *     granted manually, never through this surface).
 *   - platformRole can only be CLEARED here, never granted — no UI path may
 *     mint a platform admin.
 */

const ALLOWED_ROLES = ["owner", "broker_pro", "broker_essential", "broker", "agent"] as const;
type AllowedRole = (typeof ALLOWED_ROLES)[number];

export async function GET() {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      platformRole: users.platformRole,
      brokerageId: users.brokerageId,
      brokerageName: brokerages.name,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(users)
    .leftJoin(brokerages, eq(users.brokerageId, brokerages.id))
    .orderBy(users.email);

  const brokerageList = await db
    .select({ id: brokerages.id, name: brokerages.name })
    .from(brokerages)
    .orderBy(brokerages.name);

  return NextResponse.json({ success: true, data: { users: rows, brokerages: brokerageList } });
}

export async function PATCH(request: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const body = (await request.json().catch(() => ({}))) as {
    userId?: string;
    role?: string;
    brokerageId?: string | null;
    isActive?: boolean;
    clearPlatformRole?: boolean;
  };

  if (!body.userId || typeof body.userId !== "string") {
    return NextResponse.json({ success: false, error: "userId is required" }, { status: 400 });
  }

  const [target] = await db.select().from(users).where(eq(users.id, body.userId)).limit(1);
  if (!target) {
    return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
  }

  // Rail 1: never your own row. Identify the caller by BOTH the resolved DB id
  // AND the Clerk id — dbUserId is best-effort and can be unset on an otherwise
  // valid super_admin session, so keying on it alone would fail open and let an
  // admin demote/lock out their own account.
  const isSelf =
    (!!session?.dbUserId && target.id === session.dbUserId) ||
    (!!session?.userId && target.clerkId === session.userId);
  if (isSelf) {
    return NextResponse.json(
      { success: false, error: "You can't modify your own account from here" },
      { status: 403 }
    );
  }

  // Rail 2: never another platform admin (unless the only change is clearing
  // that platform role, which is the explicit repair action).
  const onlyClearingPlatformRole =
    body.clearPlatformRole === true &&
    body.role === undefined &&
    body.brokerageId === undefined &&
    body.isActive === undefined;
  if (target.platformRole === "super_admin" && !onlyClearingPlatformRole) {
    return NextResponse.json(
      { success: false, error: "Platform admin accounts can't be edited here (clear their platform role first)" },
      { status: 403 }
    );
  }

  const update: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };

  if (body.role !== undefined) {
    if (!ALLOWED_ROLES.includes(body.role as AllowedRole)) {
      return NextResponse.json(
        { success: false, error: `role must be one of: ${ALLOWED_ROLES.join(", ")}` },
        { status: 400 }
      );
    }
    update.role = body.role as AllowedRole;
  }

  if (body.brokerageId !== undefined) {
    if (body.brokerageId === null) {
      update.brokerageId = null;
    } else {
      const [b] = await db
        .select({ id: brokerages.id })
        .from(brokerages)
        .where(eq(brokerages.id, body.brokerageId))
        .limit(1);
      if (!b) {
        return NextResponse.json({ success: false, error: "Brokerage not found" }, { status: 404 });
      }
      update.brokerageId = body.brokerageId;
    }
  }

  if (body.isActive !== undefined) {
    update.isActive = body.isActive === true;
  }

  if (body.clearPlatformRole === true) {
    update.platformRole = null;
  }

  const [updated] = await db
    .update(users)
    .set(update)
    .where(eq(users.id, body.userId))
    .returning({
      id: users.id,
      email: users.email,
      role: users.role,
      platformRole: users.platformRole,
      brokerageId: users.brokerageId,
      isActive: users.isActive,
    });

  console.info(
    `[owner/users] ${session?.dbUserId ?? session?.userId} updated user ${target.email}: ${JSON.stringify({
      role: body.role,
      brokerageId: body.brokerageId,
      isActive: body.isActive,
      clearPlatformRole: body.clearPlatformRole,
    })}`
  );

  return NextResponse.json({ success: true, data: updated });
}
