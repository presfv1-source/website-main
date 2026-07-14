import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionToken } from "@/lib/auth";
import { clerkClient } from "@clerk/nextjs/server";
import { currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { brokerages, users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import {
  getOrCreateBrokerage,
  updateBrokerage,
  getUserByClerkId,
  createUser,
  resolveBrokerage,
} from "@/lib/db/queries";
import { purchaseNumber } from "@/lib/twilio-numbers";
import { getSeatUsage, reserveAgentSeat, seatLimitMessage } from "@/lib/seats";

const ONBOARDING_COOKIE = "lh_onboarding_done";

function setDoneCookie(res: NextResponse) {
  res.cookies.set(ONBOARDING_COOKIE, "true", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
}

export async function GET() {
  const session = await getSessionToken();
  if (!session) {
    return NextResponse.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 },
    );
  }

  const cookieStore = await cookies();
  const cookieDone = cookieStore.get(ONBOARDING_COOKIE)?.value === "true";

  if (cookieDone) {
    return NextResponse.json({ success: true, data: { done: true } });
  }

  try {
    const user = await currentUser();
    const email = (
      user?.primaryEmailAddress?.emailAddress ??
      user?.emailAddresses?.[0]?.emailAddress
    )?.trim();

    if (email) {
      const [dbUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (dbUser?.brokerageId) {
        const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, dbUser.brokerageId)).limit(1);
        if (brokerage?.smsConsentAgreedAt || brokerage?.launchedAt) {
          const res = NextResponse.json({ success: true, data: { done: true } });
          setDoneCookie(res);
          try {
            const client = await clerkClient();
            const clerkUser = await client.users.getUser(session.userId);
            const existing = (clerkUser.publicMetadata ?? {}) as Record<string, unknown>;
            if (!existing.brokerageName) {
              await client.users.updateUser(session.userId, {
                publicMetadata: {
                  ...existing,
                  brokerageName: brokerage.name,
                  timezone: brokerage.timezone || "America/Chicago",
                },
              });
            }
          } catch (e) {
            console.error("[onboarding] Clerk backfill from Postgres:", e);
          }
          return res;
        }
      }
    }
  } catch (e) {
    console.error("[onboarding] Postgres check:", e);
  }

  return NextResponse.json({ success: true, data: { done: false } });
}

export async function POST(request: NextRequest) {
  const session = await getSessionToken(request);
  if (!session) {
    return NextResponse.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 },
    );
  }
  if (session.role === "agent") {
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Agents do not complete onboarding" } },
      { status: 403 },
    );
  }
  const body = await request.json().catch(() => ({}));
  const step = body.step as number | undefined;

  if (step === 1) {
    const brokerageData = body.brokerage as {
      name?: string;
      phone?: string;
      timezone?: string;
      ein?: string;
      address?: string;
      website?: string;
    } | undefined;

    if (!brokerageData?.name?.trim()) {
      return NextResponse.json(
        { success: false, error: { code: "VALIDATION", message: "Brokerage name is required" } },
        { status: 400 },
      );
    }

    const portNumber = (body.portNumber as string | undefined)?.trim() || undefined;

    try {
      const existingUser = await getUserByClerkId(session.userId);
      let brokerage;

      if (existingUser?.brokerageId) {
        const [existing] = await db.select().from(brokerages).where(eq(brokerages.id, existingUser.brokerageId)).limit(1);
        if (existing) {
          brokerage = existing;
          await updateBrokerage(brokerage.id, { name: brokerageData.name.trim() });
        }
      }

      if (!brokerage) {
        brokerage = await getOrCreateBrokerage({ name: brokerageData.name.trim() });
      }

      const tz = (brokerageData.timezone ?? "America/Chicago").trim();
      const updates: Record<string, unknown> = { timezone: tz };
      if (brokerageData.ein?.trim()) updates.ein = brokerageData.ein.trim();
      if (brokerageData.address?.trim()) updates.address = brokerageData.address.trim();
      if (brokerageData.website?.trim()) updates.website = brokerageData.website.trim();
      if (brokerageData.phone?.trim()) updates.phone = brokerageData.phone.trim();
      if (portNumber) updates.portRequestNumber = portNumber;

      await updateBrokerage(brokerage.id, updates);

      const clerkUser = await currentUser();
      const ownerEmail = (
        clerkUser?.primaryEmailAddress?.emailAddress ??
        clerkUser?.emailAddresses?.[0]?.emailAddress
      )?.trim();

      if (!existingUser && ownerEmail) {
        await createUser({
          clerkId: session.userId,
          email: ownerEmail,
          name: clerkUser?.fullName ?? clerkUser?.firstName ?? undefined,
          role: "owner",
          brokerageId: brokerage.id,
        });
      } else if (existingUser && !existingUser.brokerageId) {
        await db.update(users).set({ brokerageId: brokerage.id }).where(eq(users.clerkId, session.userId));
      }

      try {
        const client = await clerkClient();
        const user = await client.users.getUser(session.userId);
        const existing = (user.publicMetadata ?? {}) as Record<string, unknown>;
        await client.users.updateUser(session.userId, {
          publicMetadata: {
            ...existing,
            brokerageName: brokerageData.name.trim(),
            brokeragePhone: (brokerageData.phone ?? "").trim(),
            timezone: tz,
          },
        });
      } catch (e) {
        console.error("[onboarding] Clerk update:", e);
      }

      try {
        if (!brokerage.twilioFromNumber) {
          const areaCode = brokerageData.phone?.replace(/\D/g, "").slice(1, 4) || undefined;
          const result = await purchaseNumber(brokerage.id, areaCode);
          if (result) {
            console.info(`[onboarding] Provisioned number for brokerage ${brokerage.id}`);
          }
        }
      } catch (e) {
        console.error("[onboarding] Twilio number provisioning failed (non-blocking):", e);
      }

      return NextResponse.json({ success: true, data: { step: 1 } });
    } catch (e) {
      console.error("[onboarding] Step 1 failed:", e);
      return NextResponse.json(
        { success: false, error: { code: "PERSISTENCE_FAILED", message: "Could not save brokerage profile. Please try again." } },
        { status: 500 },
      );
    }
  }

  if (step === 2) {
    const agentCount = body.agentCount as number | undefined;
    const invites = body.invites as Array<{ email: string; role: string }> | undefined;

    try {
      const brokerage = await resolveBrokerage(session.userId);
      const updates: Record<string, unknown> = { routingMode: "round-robin" };
      if (agentCount && agentCount >= 1) updates.agentCount = agentCount;
      await updateBrokerage(brokerage.id, updates);

      const skipped: { email: string; reason: string }[] = [];
      if (invites && invites.length > 0) {
        for (const invite of invites.slice(0, 50)) {
          const email = invite.email?.trim().toLowerCase();
          if (!email || !email.includes("@")) continue;
          const role = invite.role === "broker" ? "broker" : "agent";
          const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
          if (existing) continue;
          if (role === "agent") {
            // Atomic reserve+insert so a long paste-list of invites
            // can't race past the paid seat limit.
            const reservation = await reserveAgentSeat(brokerage, async (tx) => {
              await tx.insert(users).values({
                email,
                role: "agent",
                brokerageId: brokerage.id,
              });
            });
            if (!reservation.ok) {
              skipped.push({ email, reason: seatLimitMessage(reservation.usage) });
              continue;
            }
          } else {
            await createUser({
              email,
              role: role as "broker" | "agent",
              brokerageId: brokerage.id,
            });
          }
        }
      }

      const seatUsage = await getSeatUsage(brokerage);
      return NextResponse.json({
        success: true,
        data: { step: 2, seatUsage, skippedInvites: skipped },
      });
    } catch (e) {
      console.error("[onboarding] Step 2 failed:", e);
      return NextResponse.json(
        { success: false, error: { code: "PERSISTENCE_FAILED", message: "Could not save team settings. Please try again." } },
        { status: 500 },
      );
    }
  }

  if (step === 3) {
    try {
      const brokerage = await resolveBrokerage(session.userId);
      await updateBrokerage(brokerage.id, { routingMode: "round-robin" });
      return NextResponse.json({ success: true, data: { step: 3 } });
    } catch (e) {
      console.error("[onboarding] Step 3 failed:", e);
      return NextResponse.json(
        { success: false, error: { code: "PERSISTENCE_FAILED", message: "Could not save CRM preference. Please try again." } },
        { status: 500 },
      );
    }
  }

  if (step === 4 || body.complete) {
    const conversationStyle = body.conversationStyle;
    const commitmentSystemEnabled = body.commitmentSystemEnabled;
    const importConsentSourceRaw = body.importConsentSource;
    const importConsentOverrideRaw = body.importConsentOverride;

    if (!body.smsConsentAgreed) {
      return NextResponse.json(
        { success: false, error: { code: "CONSENT_REQUIRED", message: "You must agree to the SMS consent terms before completing setup." } },
        { status: 400 }
      );
    }

    const ALLOWED_IMPORT_CONSENT_SOURCES = new Set([
      "",
      "crm_legacy",
      "broker_attestation",
      "captured_at_signup",
      "double_opt_in",
      "other",
    ]);
    let importConsentSource: string | null | undefined;
    if (importConsentSourceRaw === null || typeof importConsentSourceRaw === "string") {
      const v = (importConsentSourceRaw ?? "").toString().trim();
      if (!ALLOWED_IMPORT_CONSENT_SOURCES.has(v)) {
        return NextResponse.json(
          { success: false, error: { code: "VALIDATION", message: "Invalid importConsentSource" } },
          { status: 400 },
        );
      }
      importConsentSource = v === "" ? null : v;
    }

    // Block-level rule: if the broker is flipping the import-consent override
    // ON (which lets the AI auto-text CRM-imported leads with unknown
    // consent) they MUST also pick a documented consent source. This is the
    // server-side enforcement the UI advertises.
    const turningOverrideOn = importConsentOverrideRaw === true;
    if (turningOverrideOn && (!importConsentSource || importConsentSource === "")) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "IMPORT_CONSENT_SOURCE_REQUIRED",
            message:
              "Pick an Imported Lead Consent Source before enabling AI auto-engagement on imported leads.",
          },
        },
        { status: 400 },
      );
    }

    let brokerage;
    try {
      brokerage = await resolveBrokerage(session.userId);
      const updates: Record<string, unknown> = {
        smsConsentAgreedAt: new Date(),
        // Finishing setup is not permission to process live traffic. The
        // evidence-backed pilot gate is the only place that may resume these
        // controls after real provider and worker verification.
        messagingPaused: true,
        routingPaused: true,
      };
      if (conversationStyle && ["direct", "conversational", "concierge"].includes(conversationStyle)) {
        updates.conversationStyle = conversationStyle;
      }
      if (typeof commitmentSystemEnabled === "boolean") {
        updates.commitmentSystemEnabled = commitmentSystemEnabled;
      }
      if (typeof importConsentOverrideRaw === "boolean") {
        updates.importConsentOverride = importConsentOverrideRaw;
      }
      if (importConsentSource !== undefined) {
        updates.importConsentSource = importConsentSource;
      }
      await updateBrokerage(brokerage.id, updates);
    } catch (e) {
      console.error("[onboarding] Consent persistence failed:", e);
      return NextResponse.json(
        { success: false, error: { code: "PERSISTENCE_FAILED", message: "Could not save consent. Please try again." } },
        { status: 500 }
      );
    }

    const res = NextResponse.json({
      success: true,
      data: { done: true, next: "/app/settings/trust-center" },
    });
    setDoneCookie(res);
    return res;
  }

  return NextResponse.json({ success: true, data: { step } });
}
