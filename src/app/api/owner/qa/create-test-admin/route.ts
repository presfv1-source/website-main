import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { getUserByEmail, createUser } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

function isUserFactoryEnabled() {
  if (process.env.NODE_ENV !== "production") return true;
  return process.env.ALLOW_SUPER_ADMIN_USER_FACTORY === "true";
}

/**
 * Dev/super-admin tool: create OR elevate a Clerk user to super_admin and
 * make sure the credentials we hand back actually work for sign-in.
 *
 * Body: { email, password, firstName?, lastName? }
 *
 * Stages (each tracked independently in the response):
 *   1. Auth-provider user create/find  → authUserId
 *   2. Password set/reset              → passwordUpdated
 *   3. Login email verification        → emailVerified
 *   4. Auth-provider role metadata     → clerkMetadataUpdated
 *   5. App DB user upsert              → appUserId, dbSynced
 *   6. Password verification roundtrip → passwordVerified
 *
 * The response always echoes back: email, password, login URL,
 * authUserId, appUserId, role, plus per-stage flags + a `ready` flag
 * that is true only when the credentials are confirmed usable for sign-in
 * with super_admin role.
 */
export async function POST(req: NextRequest) {
  if (!isUserFactoryEnabled()) {
    return NextResponse.json(
      {
        success: false,
        error: {
          message:
            "Test-admin creation is disabled in production. Set ALLOW_SUPER_ADMIN_USER_FACTORY=true only for a short, intentional maintenance window.",
        },
      },
      { status: 403 }
    );
  }

  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  let body: {
    email?: string;
    password?: string;
    firstName?: string;
    lastName?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  const email = body.email?.trim().toLowerCase();
  const password = body.password?.trim();
  if (!email || !password) {
    return NextResponse.json(
      { success: false, error: { message: "email and password are required" } },
      { status: 400 }
    );
  }
  if (password.length < 8) {
    return NextResponse.json(
      { success: false, error: { message: "password must be at least 8 characters" } },
      { status: 400 }
    );
  }

  const loginUrl = "/login";
  const notes: string[] = [];
  let alreadyExisted = false;
  let authUserId = "";
  let appUserId = "";
  let passwordUpdated = false;
  let emailVerified = false;
  let clerkMetadataUpdated = false;
  let dbSynced = false;
  let passwordVerified = false;

  const client = await clerkClient();

  // ── 1. Find or create the Clerk (auth-provider) user ────────────────
  try {
    const existing = await client.users.getUserList({ emailAddress: [email] });
    if (existing.data.length > 0) {
      alreadyExisted = true;
      authUserId = existing.data[0].id;
    } else {
      const created = await client.users.createUser({
        emailAddress: [email],
        password,
        firstName: body.firstName || undefined,
        lastName: body.lastName || undefined,
        skipPasswordChecks: true,
        publicMetadata: {
          platform_role: "super_admin",
          role: "owner",
        },
      });
      authUserId = created.id;
      passwordUpdated = true;
      clerkMetadataUpdated = true;
      notes.push("New auth-provider user created.");
    }
  } catch (e) {
    return failure(e, "Failed to create or look up auth-provider user.");
  }

  // ── 2. (existing user) reset password ───────────────────────────────
  if (alreadyExisted) {
    try {
      await client.users.updateUser(authUserId, {
        password,
        skipPasswordChecks: true,
        signOutOfOtherSessions: true,
        firstName: body.firstName || undefined,
        lastName: body.lastName || undefined,
      });
      passwordUpdated = true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      notes.push(`Could not reset password on existing user: ${msg}`);
    }
  }

  // ── 3. Verify the requested login email (NOT just whatever is primary)
  try {
    const fresh = await client.users.getUser(authUserId);
    const matching =
      fresh.emailAddresses.find(
        (e) => e.emailAddress.trim().toLowerCase() === email
      ) ??
      fresh.emailAddresses.find((e) => e.id === fresh.primaryEmailAddressId);

    if (!matching) {
      notes.push(
        "Could not find an email address record matching the requested login email."
      );
    } else if (matching.verification?.status === "verified") {
      emailVerified = true;
    } else {
      try {
        await client.emailAddresses.updateEmailAddress(matching.id, {
          verified: true,
        });
        emailVerified = true;
        notes.push(`Login email '${matching.emailAddress}' marked verified.`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        notes.push(
          `Login email '${matching.emailAddress}' is not verified and could not be auto-verified by this auth-provider instance (${msg}). The user must complete verification on first sign-in.`
        );
      }
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    notes.push(`Could not read email verification state: ${msg}`);
  }

  // ── 4. Set super_admin role metadata (separate from password reset) ─
  try {
    const fresh = await client.users.getUser(authUserId);
    await client.users.updateUserMetadata(authUserId, {
      publicMetadata: {
        ...(fresh.publicMetadata ?? {}),
        platform_role: "super_admin",
        role: "owner",
      },
    });
    clerkMetadataUpdated = true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    notes.push(
      `Could not set super_admin metadata on auth-provider user: ${msg}. The user will not have super_admin access until this is fixed.`
    );
  }

  // ── 5. App DB user upsert ───────────────────────────────────────────
  try {
    const dbExisting = await getUserByEmail(email);
    if (dbExisting) {
      const composedName =
        [body.firstName, body.lastName].filter(Boolean).join(" ").trim();
      await db
        .update(users)
        .set({
          clerkId: authUserId,
          role: "owner",
          platformRole: "super_admin",
          isActive: true,
          name: dbExisting.name ?? (composedName || null),
        })
        .where(eq(users.id, dbExisting.id));
      appUserId = dbExisting.id;
    } else {
      const composedName =
        [body.firstName, body.lastName].filter(Boolean).join(" ").trim();
      const inserted = await createUser({
        clerkId: authUserId,
        email,
        role: "owner",
        platformRole: "super_admin",
        name: composedName || undefined,
      });
      appUserId = inserted.id;
    }
    dbSynced = true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    notes.push(
      `App database user upsert FAILED: ${msg}. Auth-provider account exists; the app row needs manual repair before login will fully work.`
    );
  }

  // ── 6. Verify the password actually authenticates ───────────────────
  try {
    const result = await client.users.verifyPassword({
      userId: authUserId,
      password,
    });
    passwordVerified = !!result?.verified;
    if (!passwordVerified) {
      notes.push(
        "Auth provider reports the password did NOT verify after update."
      );
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    notes.push(`Password verification call failed: ${msg}`);
  }

  const ready =
    passwordVerified &&
    emailVerified &&
    clerkMetadataUpdated &&
    dbSynced;

  return NextResponse.json({
    success: true,
    data: {
      ready,
      email,
      password,
      loginUrl,
      authUserId,
      appUserId,
      role: "owner",
      platformRole: "super_admin",
      alreadyExisted,
      passwordUpdated,
      emailVerified,
      clerkMetadataUpdated,
      dbSynced,
      passwordVerified,
      notes,
      // legacy fields for older UI callers
      id: authUserId,
      signInUrl: loginUrl,
    },
  });
}

function failure(e: unknown, fallback: string) {
  let msg = e instanceof Error ? e.message : String(e);
  const anyErr = e as {
    errors?: Array<{ message?: string; longMessage?: string; code?: string }>;
    status?: number;
  };
  if (Array.isArray(anyErr.errors) && anyErr.errors.length > 0) {
    msg = anyErr.errors
      .map((er) => er.longMessage || er.message || er.code)
      .filter(Boolean)
      .join("; ");
  }
  console.error("[create-test-admin] error:", JSON.stringify(anyErr, null, 2));
  return NextResponse.json(
    { success: false, error: { message: msg || fallback } },
    { status: 422 }
  );
}
