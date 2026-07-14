import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { brokerages, users, ownerAuditLog } from "@/lib/db/schema";
import { getOrCreateBrokerage } from "@/lib/db/queries";

/**
 * Super-admin-only: grant a Clerk account "broker" access to a brokerage
 * WITHOUT going through Stripe. Useful for QA/demo accounts where we want
 * to walk through real onboarding without paying.
 *
 * Body:
 *  - email          (required) — Clerk email of the user to upgrade
 *  - brokerageName  (optional) — name to use if a new brokerage is created
 *  - resetOnboarding (optional, default true) — clears launchedAt and
 *      smsConsentAgreedAt so the user is funneled through /app/onboarding
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  let body: {
    email?: string;
    brokerageName?: string;
    resetOnboarding?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Invalid JSON" } },
      { status: 400 },
    );
  }

  const email = body.email?.trim().toLowerCase();
  if (!email || !/.+@.+\..+/.test(email)) {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Valid email is required" } },
      { status: 400 },
    );
  }

  const brokerageName = body.brokerageName?.trim() || `${email.split("@")[0]}'s brokerage`;
  const resetOnboarding = body.resetOnboarding !== false; // default true

  // Find or create the brokerage row.
  const brokerage = await getOrCreateBrokerage({
    name: brokerageName,
    plan: "pro",
  });

  // Mark it as fully active (no Stripe) and optionally reset onboarding.
  await db
    .update(brokerages)
    .set({
      subscriptionStatus: "active",
      plan: "pro",
      ...(resetOnboarding
        ? { launchedAt: null, smsConsentAgreedAt: null }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(brokerages.id, brokerage.id));

  // Find or create the local users row tied to this email.
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  let clerkId: string | null = null;
  if (existing.length > 0) {
    if (existing[0].clerkId && !existing[0].clerkId.startsWith("pending_")) {
      clerkId = existing[0].clerkId;
    }
    await db
      .update(users)
      .set({
        brokerageId: brokerage.id,
        role: "owner",
        isActive: true,
        updatedAt: new Date(),
      })
      .where(eq(users.id, existing[0].id));
  } else {
    await db.insert(users).values({
      email,
      brokerageId: brokerage.id,
      role: "owner",
      clerkId: `pending_${Date.now()}`,
      name: email.split("@")[0],
    });
  }

  // Best-effort: look up the Clerk user by email and sync metadata so the
  // session reflects role=owner and subscription_status=active immediately.
  let clerkSynced = false;
  try {
    const client = await clerkClient();
    const list = await client.users.getUserList({ emailAddress: [email] });
    const cu = list.data[0];
    if (cu) {
      clerkId = cu.id;
      await db
        .update(users)
        .set({ clerkId: cu.id, updatedAt: new Date() })
        .where(eq(users.email, email));
      await client.users.updateUser(cu.id, {
        publicMetadata: {
          ...cu.publicMetadata,
          role: "owner",
          subscription_status: "active",
          plan: "pro",
        },
      });
      clerkSynced = true;
    }
  } catch (e) {
    console.warn(
      "[grant-test-access] Clerk sync failed:",
      e instanceof Error ? e.message : e,
    );
  }

  await db.insert(ownerAuditLog).values({
    actorUserId: session!.userId,
    action: "grant_test_access",
    brokerageId: brokerage.id,
    metadata: { email, brokerageName, resetOnboarding, clerkSynced },
  });

  return NextResponse.json({
    success: true,
    data: {
      brokerageId: brokerage.id,
      brokerageName: brokerage.name,
      clerkSynced,
      clerkId,
      onboardingReset: resetOnboarding,
      note: clerkSynced
        ? "User has owner access. Ask them to sign out and back in (or refresh) to pick up the new role."
        : "Brokerage prepared. Ask the user to sign up at /signup with this email — they'll be upgraded automatically on first sign-in.",
    },
  });
}
