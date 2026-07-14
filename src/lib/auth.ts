import type { NextRequest } from "next/server";
import { cookies, headers } from "next/headers";
import { auth, currentUser, clerkClient } from "@clerk/nextjs/server";
import { env } from "./env.mjs";
import type { Role } from "./types";
import { normalizeRole, ROLES } from "./roles";
import {
  getUserByEmail,
  createUser,
  getUserByClerkId,
  getBrokerageForClerkUser,
  getBrokerageById,
} from "./db/queries";
import {
  getFubEmbeddedCookieName,
  findAuthorizedFubEmbeddedUser,
  verifyFubEmbeddedCookie,
  isFubEmbeddedAllowedPath,
} from "./integrations/fub-embedded";

export interface Session {
  userId: string;
  role: Role;
  effectiveRole: Role;
  name?: string;
  email?: string;
  isDemo: boolean;
  agentId?: string;
  dbUserId?: string;
  brokerageId?: string;
  /** Only "super_admin" for platform owner (Preston). null for all customers. */
  platformRole: "super_admin" | null;
  /** Stripe subscription status synced from webhook. */
  subscriptionStatus?: string;
  trialEndDate?: string;
}

const VIEW_AS_COOKIE = "lh_view_as";
const VALID_VIEW_AS: readonly string[] = ROLES;
const OVERRIDE_COOKIE = "lh_session_override";

function toRole(raw: unknown): Role {
  return normalizeRole(raw);
}

/** Emails that must NEVER be platform super_admin — even if they match
 *  DEV_ADMIN_EMAIL or carry stale platform_role metadata. Durable kill-switch
 *  for accidentally-elevated accounts. Real admin accounts are never listed. */
function platformAdminDenylist(): string[] {
  return (env.server.PLATFORM_ADMIN_DENYLIST ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function isPlatformAdminDenied(email: string | undefined | null): boolean {
  if (!email) return false;
  return platformAdminDenylist().includes(email.trim().toLowerCase());
}

async function syncRoleToClerk(userId: string, email: string): Promise<{
  role: Role;
  agentId?: string;
}> {
  let role: Role = "broker";
  const devAdmin = env.server.DEV_ADMIN_EMAIL?.trim().toLowerCase();
  let dbUser = await getUserByEmail(email);
  if (!dbUser) {
    // Denylisted emails never receive the DEV_ADMIN owner grant.
    role =
      email.toLowerCase() === devAdmin && !isPlatformAdminDenied(email)
        ? "owner"
        : "broker";
    dbUser = await createUser({ email, role, clerkId: userId });
  } else {
    role = normalizeRole(dbUser.role);
    if (!dbUser.clerkId) {
      try {
        const { db } = await import("./db");
        const { users } = await import("./db/schema");
        const { eq } = await import("drizzle-orm");
        await db.update(users).set({ clerkId: userId }).where(eq(users.id, dbUser.id));
      } catch (e) {
        console.error("[auth] Failed to link clerkId to existing user:", e instanceof Error ? e.message : e);
      }
    }
  }
  let agentId: string | undefined = dbUser?.id;
  if (role !== "agent") {
    agentId = undefined;
  }
  try {
    const client = await clerkClient();
    await client.users.updateUser(userId, {
      publicMetadata: { role, ...(agentId != null && { agentId }) },
    });
  } catch (e) {
    console.error("[auth] Failed to sync role to Clerk:", e instanceof Error ? e.message : e);
  }
  return { role, agentId };
}

/**
 * Build a synthetic, role-bound session when the request arrives inside
 * the Follow Up Boss iframe carrying a valid signed FUB embedded cookie.
 *
 * The verified FUB identity must map to an active LeadHandler user on every
 * request. That local user's real role and id determine authorization; an
 * unmapped or disabled FUB operator gets no session at all.
 *
 * Returns null when no valid FUB cookie is present.
 */
async function getFubEmbeddedSession(): Promise<Session | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(getFubEmbeddedCookieName())?.value;
  const verified = verifyFubEmbeddedCookie(raw);
  if (!verified) return null;

  const [brokerage, embeddedUser] = await Promise.all([
    getBrokerageById(verified.brokerageId),
    findAuthorizedFubEmbeddedUser(verified.brokerageId, verified.fubUserId),
  ]);
  if (!brokerage || !embeddedUser) return null;

  const role = embeddedUser.role;

  return {
    userId: `fub-embedded:${brokerage.id}:${verified.fubUserId}`,
    role,
    effectiveRole: role,
    name: embeddedUser.name ?? undefined,
    email: embeddedUser.email,
    isDemo: false,
    agentId: role === "agent" ? embeddedUser.id : undefined,
    dbUserId: embeddedUser.id,
    brokerageId: brokerage.id,
    platformRole: null,
    subscriptionStatus: brokerage.subscriptionStatus ?? undefined,
    trialEndDate: brokerage.trialEndDate?.toISOString(),
  };
}

export async function getSession(): Promise<Session | null> {
  const { userId } = await auth();
  if (!userId) {
    // Fall back to a FUB embedded-iframe session, but ONLY when the current
    // request targets a path on the embedded allowlist (dashboard +
    // dashboard-required read APIs). This prevents the iframe cookie from
    // authenticating unrelated APIs (e.g. settings mutation endpoints) just
    // because they also call getSession().
    const hdrs = await headers();
    const pathname =
      hdrs.get("x-pathname") ?? hdrs.get("x-invoke-path") ?? hdrs.get("next-url") ?? "";
    const method = (hdrs.get("x-method") ?? "GET").toUpperCase();
    // Embedded sessions are intentionally read-only: only the dashboard
    // surface (HTML loads) and GET/HEAD data fetches it depends on. Any
    // mutation must come from a real Clerk session — never the iframe cookie.
    if (!pathname || !isFubEmbeddedAllowedPath(pathname)) {
      return null;
    }
    if (method !== "GET" && method !== "HEAD") {
      return null;
    }
    return getFubEmbeddedSession();
  }

  const user = await currentUser();
  if (!user) return null;

  const email =
    user.primaryEmailAddress?.emailAddress?.trim() ??
    user.emailAddresses?.[0]?.emailAddress?.trim();
  const meta = user.publicMetadata as {
    role?: string;
    agentId?: string;
    platform_role?: string;
    subscription_status?: string;
  } | undefined;
  let role: Role = toRole(meta?.role);
  let agentId: string | undefined =
    typeof meta?.agentId === "string" ? meta.agentId : undefined;

  const hasValidRole =
    meta?.role === "owner" ||
    meta?.role === "broker" ||
    meta?.role === "agent" ||
    meta?.role === "broker-owner";
  if (!hasValidRole && email) {
    const synced = await syncRoleToClerk(userId, email);
    role = synced.role;
    agentId = synced.agentId;
  }

  const cookieStore = await cookies();
  const viewAsRaw = cookieStore.get(VIEW_AS_COOKIE)?.value?.toLowerCase();
  const effectiveRole: Role =
    role === "owner" && viewAsRaw && VALID_VIEW_AS.includes(viewAsRaw as Role)
      ? (viewAsRaw as Role)
      : role;

  let name: string | undefined;
  const override = cookieStore.get(OVERRIDE_COOKIE)?.value;
  if (override?.trim()) {
    try {
      const parsed = JSON.parse(override) as { name?: string };
      name = typeof parsed.name === "string" ? parsed.name.trim() : undefined;
    } catch {
      // ignore
    }
  }
  name =
    name ??
    ([user.firstName, user.lastName].filter(Boolean).join(" ")?.trim() ||
      (email ? email.split("@")[0] : undefined));

  const demoCookie = cookieStore.get("lh_demo")?.value;
  const isDemo = role === "owner" && demoCookie === "true";

  const devAdmin = env.server.DEV_ADMIN_EMAIL?.trim().toLowerCase();
  // Denylist wins over EVERYTHING: a denylisted email is never super_admin,
  // even with matching DEV_ADMIN_EMAIL or stale platform_role metadata. This
  // is the durable guard that keeps a demoted account (e.g. presfv1) demoted.
  const denied = isPlatformAdminDenied(email);
  const platformRole: "super_admin" | null =
    !denied &&
    ((meta?.platform_role === "super_admin") ||
      (email && devAdmin && email.toLowerCase() === devAdmin))
      ? "super_admin"
      : null;

  if (
    !denied &&
    email?.toLowerCase() === devAdmin &&
    platformRole === "super_admin" &&
    meta?.platform_role !== "super_admin"
  ) {
    try {
      const client = await clerkClient();
      await client.users.updateUser(userId, {
        publicMetadata: {
          ...user.publicMetadata,
          platform_role: "super_admin",
        },
      });
      console.info("[auth] Auto-elevated DEV_ADMIN_EMAIL to super_admin");
    } catch (e) {
      console.error("[auth] Failed to set super_admin metadata:", e);
    }
  }

  // Clerk metadata is only a cache. The brokerage DB row (read below) is the
  // authoritative source for subscription status; we fall back to the Clerk
  // value only if the DB lookup fails or no brokerage row exists yet.
  let subscriptionStatus =
    typeof meta?.subscription_status === "string" ? meta.subscription_status : undefined;

  let dbUserId: string | undefined;
  let brokerageId: string | undefined;
  let trialEndDate: string | undefined;
  try {
    const dbUser = await getUserByClerkId(userId);
    if (dbUser) {
      dbUserId = dbUser.id;
      brokerageId = dbUser.brokerageId ?? undefined;
    }
    const brok = await getBrokerageForClerkUser(userId);
    if (brok) {
      if (!brokerageId) brokerageId = brok.id;
      if (brok.trialEndDate) trialEndDate = brok.trialEndDate.toISOString();
      // Authoritative: the brokerage DB row wins over Clerk metadata.
      if (brok.subscriptionStatus) subscriptionStatus = brok.subscriptionStatus;
    }
  } catch {
  }

  return {
    userId,
    role,
    effectiveRole,
    name,
    email: email ?? undefined,
    isDemo,
    agentId,
    dbUserId,
    brokerageId,
    platformRole,
    subscriptionStatus,
    trialEndDate,
  };
}

export async function getDemoEnabled(session?: Session | null): Promise<boolean> {
  if (session?.role !== "owner") return false;
  const cookieStore = await cookies();
  const cookie = cookieStore.get("lh_demo")?.value;
  // Demo is OFF by default — only the explicit "true" cookie enables it.
  // This protects owners from accidentally seeing sample data in production.
  return cookie === "true";
}

/** For API routes: same as getSession(). */
export async function getSessionToken(_request?: NextRequest): Promise<Session | null> {
  void _request;
  return getSession();
}
