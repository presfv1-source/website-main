import type { ComponentType } from "react";
import {
  LayoutDashboard,
  Users,
  UserCog,
  Settings,
  CreditCard,
  Route,
  BarChart3,
  Activity,
  FlaskConical,
  LifeBuoy,
} from "lucide-react";
import type { Role } from "@/lib/types";

export interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  roles: Role[];
  tooltip?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const ALL_ROLES: Role[] = ["owner", "broker", "broker_pro", "broker_essential", "agent"];
const BROKER_AND_ABOVE: Role[] = ["owner", "broker", "broker_pro", "broker_essential"];
const OWNER_ONLY: Role[] = ["owner"];

export const navGroups: NavGroup[] = [
  {
    label: "Overview",
    items: [
      // Audit 2026-05-19: one canonical label per destination. The
      // bottom tab already calls this "Home" — the side nav now matches.
      { href: "/app/dashboard", label: "Home", icon: LayoutDashboard, roles: ALL_ROLES, tooltip: "View home" },
    ],
  },
  {
    label: "Leads",
    items: [
      // Audit 2026-05-19: Leads is the single canonical surface — every
      // lead has a thread, so a separate "Inbox"/"Conversations" entry
      // was duplicative. The Leads page itself exposes an unread filter.
      { href: "/app/leads", label: "Leads", icon: Users, roles: ALL_ROLES, tooltip: "View leads" },
      { href: "/app/rescue", label: "Rescue", icon: LifeBuoy, roles: BROKER_AND_ABOVE, tooltip: "Stale lead rescue queue" },
    ],
  },
  {
    label: "Team",
    items: [
      { href: "/app/team", label: "Team", icon: UserCog, roles: BROKER_AND_ABOVE, tooltip: "Manage your team and lead routing" },
    ],
  },
  {
    label: "Analytics",
    items: [
      { href: "/app/analytics", label: "Analytics", icon: BarChart3, roles: BROKER_AND_ABOVE, tooltip: "Analytics" },
    ],
  },
  {
    label: "Settings",
    items: [
      { href: "/app/billing", label: "Billing", icon: CreditCard, roles: BROKER_AND_ABOVE, tooltip: "Billing" },
      { href: "/app/settings", label: "Settings", icon: Settings, roles: BROKER_AND_ABOVE, tooltip: "Settings" },
    ],
  },
];

export const platformNavGroup: NavGroup = {
  label: "Platform",
  items: [
    { href: "/app/owner", label: "Admin", icon: Activity, roles: OWNER_ONLY, tooltip: "Platform overview" },
  ],
};

/**
 * Active-state matcher for nav entries.
 *
 * No nav entries currently carry a query string (the Inbox tab was
 * retired — Leads is the single canonical surface), so this is a plain
 * pathname prefix match. The query-aware branches are kept inert and
 * documented in case we reintroduce a deep-linking nav entry later.
 */
export function isNavItemActive(
  href: string,
  currentPathname: string,
  _currentQuery: URLSearchParams | { get(key: string): string | null } | null,
): boolean {
  const [hrefPath] = href.split("?");
  return (
    currentPathname === hrefPath ||
    currentPathname.startsWith(hrefPath + "/")
  );
}

export function getNavItemsForRole(role: Role, isSuperAdmin = false): NavGroup[] {
  const groups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.roles.includes(role)),
    }))
    .filter((group) => group.items.length > 0);

  if (isSuperAdmin) {
    groups.push(platformNavGroup);
  }

  return groups;
}
