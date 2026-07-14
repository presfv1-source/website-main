import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionToken } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";
import {
  getPlatformSetting,
  setPlatformSetting,
  deletePlatformSetting,
  PLATFORM_SETTING_KEYS,
} from "@/lib/platform-settings";

function mask(value: string | null, keep = 4): string | null {
  if (!value) return null;
  if (value.length <= keep + 4) return "•".repeat(value.length);
  return `${value.slice(0, keep)}${"•".repeat(Math.max(8, value.length - keep - 4))}${value.slice(-4)}`;
}

/**
 * GET /api/admin/platform/google-oauth
 *
 * Returns the current Google Calendar OAuth configuration status (super-admin
 * only). Values are masked — never returns the raw client secret.
 */
export async function GET(request: NextRequest) {
  const session = await getSessionToken(request);
  if (!session) {
    return NextResponse.json({ success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } }, { status: 401 });
  }
  if (!isSuperAdmin(session)) {
    return NextResponse.json({ success: false, error: { code: "FORBIDDEN", message: "Super-admin only" } }, { status: 403 });
  }

  const [dbId, dbSecret, dbRedirect] = await Promise.all([
    getPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_CLIENT_ID),
    getPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_CLIENT_SECRET),
    getPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_REDIRECT_URI),
  ]);

  const envId = process.env.GOOGLE_CLIENT_ID?.trim() || null;
  const envSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || null;
  const envRedirect = process.env.GOOGLE_CALENDAR_REDIRECT_URI?.trim() || null;

  return NextResponse.json({
    success: true,
    data: {
      clientId: {
        source: dbId ? "database" : envId ? "env" : "missing",
        masked: mask(dbId ?? envId, 12),
      },
      clientSecret: {
        source: dbSecret ? "database" : envSecret ? "env" : "missing",
        masked: mask(dbSecret ?? envSecret, 4),
      },
      redirectUri: {
        source: dbRedirect ? "database" : envRedirect ? "env" : "missing",
        // Redirect URI is not a secret — return in full so the user can verify.
        value: dbRedirect ?? envRedirect ?? null,
      },
    },
  });
}

const bodySchema = z.object({
  clientId: z.string().trim().min(10, "Client ID looks too short").max(500),
  clientSecret: z.string().trim().min(8, "Client secret looks too short").max(500),
  redirectUri: z.string().trim().url("Redirect URI must be a full URL"),
});

/**
 * POST /api/admin/platform/google-oauth
 *
 * Saves Google Calendar OAuth credentials platform-wide (super-admin only).
 * Values are encrypted at rest via lib/encryption.ts. After save, the in-memory
 * credential cache is updated so the next OAuth start uses the new values
 * without a redeploy.
 */
export async function POST(request: NextRequest) {
  const session = await getSessionToken(request);
  if (!session) {
    return NextResponse.json({ success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } }, { status: 401 });
  }
  if (!isSuperAdmin(session)) {
    console.warn(`[platform/google-oauth] denied: user=${session.email ?? session.userId} role=${session.role}`);
    return NextResponse.json({ success: false, error: { code: "FORBIDDEN", message: "Super-admin only" } }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: { code: "VALIDATION_ERROR", message: "Invalid JSON" } }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid input" } },
      { status: 400 }
    );
  }

  const { clientId, clientSecret, redirectUri } = parsed.data;

  await Promise.all([
    setPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_CLIENT_ID, clientId, session.userId),
    setPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_CLIENT_SECRET, clientSecret, session.userId),
    setPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_REDIRECT_URI, redirectUri, session.userId),
  ]);

  console.info(`[platform/google-oauth] saved by user=${session.email ?? session.userId}`);
  return NextResponse.json({ success: true });
}

/**
 * DELETE /api/admin/platform/google-oauth
 *
 * Clears all DB-stored Google OAuth values. The app will fall back to env vars
 * (if any are set) on the next request.
 */
export async function DELETE(request: NextRequest) {
  const session = await getSessionToken(request);
  if (!session) {
    return NextResponse.json({ success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } }, { status: 401 });
  }
  if (!isSuperAdmin(session)) {
    return NextResponse.json({ success: false, error: { code: "FORBIDDEN", message: "Super-admin only" } }, { status: 403 });
  }

  await Promise.all([
    deletePlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_CLIENT_ID),
    deletePlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_CLIENT_SECRET),
    deletePlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_REDIRECT_URI),
  ]);

  console.info(`[platform/google-oauth] cleared by user=${session.email ?? session.userId}`);
  return NextResponse.json({ success: true });
}
