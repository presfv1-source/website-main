import { NextResponse } from "next/server";
import { getSession, getDemoEnabled } from "@/lib/auth";
import { getUserByEmail } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { brokerages, users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getEntitlements } from "@/lib/entitlements";
import { normalizeRole } from "@/lib/roles";
import { cookies } from "next/headers";

const OVERRIDE_COOKIE = "lh_session_override";
const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

async function getUserPlan(email: string): Promise<string | null> {
  try {
    const user = await getUserByEmail(email);
    if (!user?.brokerageId) return null;
    const [brokerage] = await db
      .select({ plan: brokerages.plan })
      .from(brokerages)
      .where(eq(brokerages.id, user.brokerageId))
      .limit(1);
    if (!brokerage?.plan) return null;
    const lower = brokerage.plan.trim().toLowerCase();
    if (lower === "pro" || lower === "pro" || lower === "free") return lower;
    return null;
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "No session" } },
        { status: 401 }
      );
    }
    const [demoEnabled, plan, dbUser] = await Promise.all([
      getDemoEnabled(session),
      session.email ? getUserPlan(session.email) : Promise.resolve(null),
      session.email ? getUserByEmail(session.email).catch(() => null) : Promise.resolve(null),
    ]);
    const effectiveRole = session.effectiveRole ?? session.role;
    const entitlements = getEntitlements(effectiveRole);

    let impersonatedBrokerageId: string | null = null;
    let impersonatedBrokerageName: string | null = null;

    if (session.platformRole === "super_admin") {
      const cookieStore = await cookies();
      const impCookie = cookieStore.get("lh_owner_impersonate")?.value;
      if (impCookie) {
        const [impBrokerage] = await db
          .select({ id: brokerages.id, name: brokerages.name })
          .from(brokerages)
          .where(eq(brokerages.id, impCookie))
          .limit(1);
        if (impBrokerage) {
          impersonatedBrokerageId = impBrokerage.id;
          impersonatedBrokerageName = impBrokerage.name;
        }
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        name: session.name,
        role: session.role,
        effectiveRole: session.effectiveRole,
        userId: session.userId,
        demoEnabled,
        platformRole: session.platformRole,
        entitlements,
        ...(plan != null && { plan }),
        ...(session.agentId != null && { agentId: session.agentId }),
        ...(session.email != null && { email: session.email }),
        ...(dbUser?.phone != null && { phone: dbUser.phone }),
        ...(impersonatedBrokerageId != null && {
          impersonatedBrokerageId,
          impersonatedBrokerageName,
        }),
      },
    });
  } catch (err) {
    console.error("[session] GET failed:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Session lookup failed" } },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Not logged in" } },
      { status: 401 }
    );
  }
  const body = (await request.json().catch(() => ({}))) as { name?: string; phone?: string };
  const name = typeof body?.name === "string" ? body.name.trim() : undefined;
  const phone = typeof body?.phone === "string" ? body.phone.trim() : undefined;

  // Phone persists to the users row (the column exists). Name stays a session
  // override cookie below, matching the prior behaviour.
  if (phone !== undefined && session.email) {
    if (phone.length > 20) {
      return NextResponse.json(
        { success: false, error: { code: "INVALID_INPUT", message: "Phone number is too long" } },
        { status: 400 },
      );
    }
    try {
      await db
        .update(users)
        .set({ phone: phone || null, updatedAt: new Date() })
        .where(eq(users.email, session.email));
    } catch (err) {
      console.error("[session] phone update failed:", err instanceof Error ? err.message : err);
      return NextResponse.json(
        { success: false, error: { code: "INTERNAL_ERROR", message: "Could not save phone number" } },
        { status: 500 },
      );
    }
  }

  const res = NextResponse.json({ success: true });
  res.cookies.set(OVERRIDE_COOKIE, JSON.stringify({ name }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}
