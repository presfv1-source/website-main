export interface AuditRoute {
  path: string;
  label: string;
  description: string;
}

export const AUDIT_ROUTES: AuditRoute[] = [
  { path: "/app/dashboard", label: "Dashboard", description: "Main dashboard overview" },
  { path: "/app/leads", label: "Leads", description: "Lead management list" },
  { path: "/app/team", label: "Team", description: "Team management & lead routing" },
  { path: "/app/analytics", label: "Analytics", description: "Analytics dashboard" },
  { path: "/app/settings", label: "Settings", description: "Brokerage settings" },
  { path: "/app/billing", label: "Billing", description: "Billing and subscription management" },
];
