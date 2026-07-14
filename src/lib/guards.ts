import type { Session } from "./auth";
import { isBrokerOrAbove, isOwner as isOwnerRole, hasAtLeastRole } from "./roles";
import type { Role } from "./types";

/**
 * Platform super_admin = Preston only (DEV_ADMIN_EMAIL).
 * Stored in Clerk publicMetadata as platform_role: "super_admin".
 */
export function isSuperAdmin(session: Session | null): boolean {
  if (!session) return false;
  return session.platformRole === "super_admin";
}

/**
 * Broker-level owner: role is "owner" or any broker tier.
 * Has brokerage management access.
 */
export function isBrokerOwner(session: Session | null): boolean {
  if (!session) return false;
  const effective = session.effectiveRole ?? session.role;
  return isBrokerOrAbove(effective);
}

/** Can the user access billing / subscription management?
 *  Brokers now have full brokerage powers (incl. billing); "admin" = super_admin. */
export function canManageBilling(session: Session | null): boolean {
  if (!session) return false;
  const effective = session.effectiveRole ?? session.role;
  return isBrokerOrAbove(effective);
}

/** Can the user see internal platform tools (integrations, demo mode, system logs)? */
export function canSeeInternalTools(session: Session | null): boolean {
  return isSuperAdmin(session);
}

/** Is outbound sending allowed? */
export function canSendOutbound(
  subscriptionStatus: string | undefined,
  a2pReady: boolean
): { allowed: boolean; reason?: string } {
  const status = subscriptionStatus ?? "unknown";
  if (status === "canceled" || status === "inactive") {
    return { allowed: false, reason: "Subscription inactive. Reactivate to send messages." };
  }
  if (status === "past_due") {
    return { allowed: false, reason: "Payment past due. Update billing to resume sending." };
  }
  if (!a2pReady) {
    return { allowed: false, reason: "SMS campaign pending approval. Messages will be queued." };
  }
  return { allowed: true };
}

/** Guard: returns 401 Response or null. */
export function requireAuth(session: Session | null): Response | null {
  if (!session) {
    console.warn("[guards] Permission denied: unauthenticated request");
    return Response.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  return null;
}

/** Guard: returns 403 Response or null. */
export function requireBrokerOwner(session: Session | null): Response | null {
  const authDeny = requireAuth(session);
  if (authDeny) return authDeny;
  if (!isBrokerOwner(session)) {
    console.warn(`[guards] Permission denied: user ${session!.email ?? session!.userId} (role=${session!.role}) requires broker owner`);
    return Response.json(
      { success: false, error: { code: "FORBIDDEN", message: "Broker owner access required" } },
      { status: 403 }
    );
  }
  return null;
}

/** Guard: returns 403 Response or null. */
export function requireSuperAdmin(session: Session | null): Response | null {
  const authDeny = requireAuth(session);
  if (authDeny) return authDeny;
  if (!isSuperAdmin(session)) {
    console.warn(`[guards] Permission denied: user ${session!.email ?? session!.userId} (role=${session!.role}) requires super_admin`);
    return Response.json(
      { success: false, error: { code: "FORBIDDEN", message: "Access denied" } },
      { status: 403 }
    );
  }
  return null;
}

export function requireRole(session: Session | null, minRole: Role): Response | null {
  const authDeny = requireAuth(session);
  if (authDeny) return authDeny;
  const effective = session!.effectiveRole ?? session!.role;
  if (!hasAtLeastRole(effective, minRole)) {
    console.warn(`[guards] Permission denied: user ${session!.email ?? session!.userId} (role=${effective}) requires at least ${minRole}`);
    return Response.json(
      { success: false, error: { code: "FORBIDDEN", message: "You don't have permission to access this resource" } },
      { status: 403 }
    );
  }
  return null;
}

/**
 * Gate a route on an active/trialing subscription.
 *
 * Source of truth: the brokerage DB row. `session.subscriptionStatus` is
 * populated from `brokerage.subscriptionStatus` in `getSession()` (Clerk
 * metadata is only a fallback cache). Callers that already have the brokerage
 * row in hand (e.g. the overview route) may pass `subscriptionStatus`
 * explicitly to avoid any session/DB skew — that explicit value always wins.
 */
export function requireActiveSubscription(
  session: Session | null,
  subscriptionStatus?: string | null
): Response | null {
  const authDeny = requireAuth(session);
  if (authDeny) return authDeny;
  if (isSuperAdmin(session)) return null;
  const status = subscriptionStatus ?? session!.subscriptionStatus ?? "inactive";
  if (status === "active") return null;
  if (status === "trialing") {
    if (session!.trialEndDate) {
      const expired = new Date(session!.trialEndDate) < new Date();
      if (expired) {
        console.warn(`[guards] Subscription denied: user ${session!.email ?? session!.userId} trial expired`);
        return Response.json(
          { success: false, error: { code: "TRIAL_EXPIRED", message: "Your trial has ended. Please select a plan to continue." } },
          { status: 402 }
        );
      }
    }
    return null;
  }
  const msg =
    status === "past_due"
      ? "Payment past due. Please update your payment method."
      : status === "canceled"
        ? "Your subscription has ended. Please reactivate to continue."
        : "No active subscription. Please subscribe to access this feature.";
  console.warn(`[guards] Subscription denied: user ${session!.email ?? session!.userId} status=${status}`);
  return Response.json(
    { success: false, error: { code: "PAYMENT_REQUIRED", message: msg } },
    { status: 402 }
  );
}

export function requireLeadBelongsToBrokerage(
  lead: { brokerageId: string },
  session: Session
): Response | null {
  if (isSuperAdmin(session)) return null;
  if (!session.brokerageId || lead.brokerageId !== session.brokerageId) {
    console.warn(`[guards] Permission denied: user ${session.email ?? session.userId} tried to access lead in brokerage ${lead.brokerageId} (own brokerage: ${session.brokerageId})`);
    return Response.json(
      { success: false, error: { code: "FORBIDDEN", message: "You don't have permission to access this resource" } },
      { status: 403 }
    );
  }
  return null;
}

export function requireAgentLeadAccess(
  lead: { assignedAgentId?: string | null; brokerageId: string },
  session: Session
): Response | null {
  if (isSuperAdmin(session)) return null;
  const brokerageDeny = requireLeadBelongsToBrokerage(lead, session);
  if (brokerageDeny) return brokerageDeny;
  const effective = session.effectiveRole ?? session.role;
  if (effective === "agent") {
    if (lead.assignedAgentId !== session.dbUserId && lead.assignedAgentId !== session.agentId) {
      console.warn(`[guards] Permission denied: agent ${session.email ?? session.userId} tried to access lead assigned to ${lead.assignedAgentId}`);
      return Response.json(
        { success: false, error: { code: "FORBIDDEN", message: "You don't have permission to access this resource" } },
        { status: 403 }
      );
    }
  }
  return null;
}

/**
 * Server-side route access matrix used by app layouts/pages and middleware.
 * Returns the redirect target (always "/app/dashboard") if access is denied,
 * or null when the role is allowed. Uses the session's effective role so the
 * owner View-As cookie is honored.
 */
export type AppRouteAccess = "owner" | "broker_or_above" | "super_admin" | "any";

const ROUTE_ACCESS_RULES: Array<{ prefix: string; access: AppRouteAccess }> = [
  { prefix: "/app/owner", access: "super_admin" },
  { prefix: "/app/debug-env", access: "super_admin" },
  { prefix: "/app/demo-reset", access: "super_admin" },
  { prefix: "/app/billing", access: "broker_or_above" },
  // Team is the canonical combined Agents + Lead Routing surface (broker_or_above).
  // /app/agents and /app/routing are kept as compatibility redirects into it, so
  // they are relaxed from owner-only to broker_or_above to let brokers through
  // the proxy guard before the page redirect runs. Owner-only controls inside
  // the Agents tab are gated separately via the isOwner prop.
  { prefix: "/app/team", access: "broker_or_above" },
  { prefix: "/app/agents", access: "broker_or_above" },
  { prefix: "/app/settings", access: "broker_or_above" },
  { prefix: "/app/rescue", access: "broker_or_above" },
  { prefix: "/app/analytics", access: "broker_or_above" },
  { prefix: "/app/routing", access: "broker_or_above" },
];

export function getAppRouteAccess(pathname: string): AppRouteAccess {
  for (const rule of ROUTE_ACCESS_RULES) {
    if (pathname === rule.prefix || pathname.startsWith(rule.prefix + "/")) {
      return rule.access;
    }
  }
  return "any";
}

export function isRoleAllowedFor(
  access: AppRouteAccess,
  role: Role | undefined,
  platformRole: "super_admin" | null | undefined,
): boolean {
  if (platformRole === "super_admin") return true;
  if (!role) return access === "any";
  switch (access) {
    case "any":
      return true;
    case "owner":
      return isOwnerRole(role);
    case "broker_or_above":
      return isBrokerOrAbove(role);
    case "super_admin":
      return false;
  }
}

/**
 * Layout/page guard: returns the redirect target ("/app/dashboard") if the
 * session does not satisfy the access rule for `pathname`, or null otherwise.
 * Caller should `redirect(target)` when non-null.
 */
export function requireAppRouteAccess(
  pathname: string,
  session: Session | null,
): string | null {
  if (!session) return "/login";
  const access = getAppRouteAccess(pathname);
  const effective = session.effectiveRole ?? session.role;
  if (isRoleAllowedFor(access, effective, session.platformRole)) return null;
  return "/app/dashboard";
}

export function requireUserInBrokerage(
  user: { brokerageId?: string | null },
  session: Session
): Response | null {
  if (isSuperAdmin(session)) return null;
  if (!session.brokerageId || user.brokerageId !== session.brokerageId) {
    console.warn(`[guards] Permission denied: user ${session.email ?? session.userId} tried to access user in brokerage ${user.brokerageId} (own brokerage: ${session.brokerageId})`);
    return Response.json(
      { success: false, error: { code: "FORBIDDEN", message: "You don't have permission to access this resource" } },
      { status: 403 }
    );
  }
  return null;
}
