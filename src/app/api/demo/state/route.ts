import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEMO_COOKIE = "lh_demo";

/**
 * POST /api/demo/state — toggle demo mode for the current owner session.
 *
 * Demo mode is read from the `lh_demo` cookie (see `getSession` /
 * `getDemoEnabled` in `src/lib/auth.ts`) and is intentionally owner-only:
 * only an owner may flip their view between sample and real data. The cookie
 * is scoped to the caller's own browser session, so there's no cross-tenant
 * surface here — but we still require an authenticated owner so a logged-out
 * or non-owner request can never set it.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session?.userId) {
    return NextResponse.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 },
    );
  }
  // Demo mode mirrors getDemoEnabled(): only an owner role may enable it.
  if (session.role !== "owner") {
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Owner role required" } },
      { status: 403 },
    );
  }

  let enabled = false;
  try {
    const body = (await request.json()) as { enabled?: unknown };
    enabled = body?.enabled === true;
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  const cookieStore = await cookies();
  if (enabled) {
    cookieStore.set(DEMO_COOKIE, "true", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      // Session-scoped: clears when the browser closes.
    });
  } else {
    cookieStore.delete(DEMO_COOKIE);
  }

  return NextResponse.json({ success: true, enabled });
}
