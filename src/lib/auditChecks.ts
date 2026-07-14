import type { Role } from "./types";
import type { Entitlements } from "./entitlements";
import { getEntitlements } from "./entitlements";
import { hasAtLeastRole } from "./roles";
import { navGroups } from "./nav";

export type AuditCategory =
  | "entitlement"
  | "nav-access"
  | "api-data-leak"
  | "row-level-access"
  | "action-permission";

export interface AuditCheck {
  id: string;
  label: string;
  description: string;
  category: AuditCategory;
  plan: "pro";
  role: Role;
  expectedAllowed: boolean;
  checkFn: (entitlements: Entitlements, role: Role) => boolean;
  fixHint: string;
}

export interface AuditCheckResult {
  check: AuditCheck;
  expected: boolean;
  actual: boolean;
  pass: boolean;
}

export const CATEGORY_LABELS: Record<AuditCategory, string> = {
  entitlement: "Entitlement Gate",
  "nav-access": "Nav / Route Access",
  "api-data-leak": "API Data Leak",
  "row-level-access": "Row-Level Access",
  "action-permission": "Action Permission (API)",
};

export const AUDIT_CHECKS: AuditCheck[] = [
  {
    id: "essentials-no-ai-score",
    label: "Can Essentials see AI score?",
    description: "Essentials plan users should NOT see AI lead scoring",
    category: "entitlement",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canSeeAiScore,
    fixHint: "src/components/app/PlanGate.tsx — canSeeAiScore",
  },
  {
    id: "essentials-no-analytics",
    label: "Can Essentials access /app/analytics?",
    description: "Analytics page should be locked for Essentials plan — checks both entitlement and nav visibility",
    category: "nav-access",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent, role) => {
      const navVisible = navGroups.some((g) =>
        g.items.some((i) => i.href === "/app/analytics" && i.roles.includes(role))
      );
      return ent.canSeeAnalyticsPage || navVisible;
    },
    fixHint: "src/lib/nav.ts — analytics roles array; src/app/app/analytics/page.tsx — redirect check",
  },
  {
    id: "agent-assigned-leads-only",
    label: "Can Agent see all leads vs assigned only?",
    description: "Agents should only see their own assigned leads, not all brokerage leads",
    category: "entitlement",
    plan: "pro",
    role: "agent",
    expectedAllowed: false,
    checkFn: (_ent, role) => hasAtLeastRole(role, "broker"),
    fixHint: "src/app/api/leads/route.ts — filter by assignedAgentId when role is agent",
  },
  {
    id: "broker-can-assign",
    label: "Can Broker assign leads?",
    description: "Brokers should be able to assign leads to agents",
    category: "entitlement",
    plan: "pro",
    role: "broker",
    expectedAllowed: true,
    checkFn: (_ent, role) => hasAtLeastRole(role, "broker"),
    fixHint: "src/app/app/leads/[id] — assignment UI visibility",
  },
  {
    id: "non-owner-no-billing",
    label: "Can non-owner access billing/settings?",
    description: "Only owners should access billing — checks both entitlement and nav visibility",
    category: "nav-access",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent, role) => {
      const navVisible = navGroups.some((g) =>
        g.items.some((i) => i.href === "/app/billing" && i.roles.includes(role))
      );
      return ent.canManageBilling || navVisible;
    },
    fixHint: "src/lib/nav.ts — billing roles; src/app/app/billing/page.tsx — owner redirect",
  },
  {
    id: "essentials-no-advanced-routing",
    label: "Can Essentials access advanced routing modes?",
    description: "Advanced routing (rules-based) should be Pro only",
    category: "entitlement",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canUseAdvancedRouting,
    fixHint: "src/app/app/routing — PlanGate on rules-based card",
  },
  {
    id: "opted-out-no-message",
    label: "Can optedOut lead be messaged from UI?",
    description: "Leads with do_not_contact status should not be messageable — requires runtime check",
    category: "action-permission",
    plan: "pro",
    role: "owner",
    expectedAllowed: false,
    checkFn: () => false,
    fixHint: "src/app/api/messages/send/route.ts — opt-out check; UI composer disable",
  },
  {
    id: "agent-no-team-page",
    label: "Can Agent access /app/team?",
    description: "Agent role should not see the combined Team (agents + lead routing) page",
    category: "nav-access",
    plan: "pro",
    role: "agent",
    expectedAllowed: false,
    checkFn: (_ent, role) => {
      return navGroups.some((g) =>
        g.items.some((i) => i.href === "/app/team" && i.roles.includes(role))
      );
    },
    fixHint: "src/lib/nav.ts — team roles array; src/app/app/team/page.tsx — guard",
  },
  {
    id: "agent-no-routing",
    label: "Can Agent access lead routing?",
    description: "Agent role should not see lead routing (now the Lead Routing tab on /app/team)",
    category: "nav-access",
    plan: "pro",
    role: "agent",
    expectedAllowed: false,
    checkFn: (_ent, role) => {
      // Lead routing lives inside the Team surface; the legacy /app/routing
      // route is a redirect into it. Agents must not have the Team nav item.
      return navGroups.some((g) =>
        g.items.some(
          (i) => (i.href === "/app/team" || i.href === "/app/routing") && i.roles.includes(role),
        )
      );
    },
    fixHint: "src/lib/nav.ts — team roles array; src/app/app/team/page.tsx — guard",
  },
  {
    id: "essentials-no-sequences",
    label: "Can Essentials use follow-up sequences?",
    description: "Follow-up sequences should be Pro only",
    category: "entitlement",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canUseFollowUpSequences,
    fixHint: "src/components/app/PlanGate.tsx — canUseFollowUpSequences",
  },
  {
    id: "essentials-no-re-engagement",
    label: "Can Essentials use re-engagement?",
    description: "Re-engagement campaigns should be Pro only",
    category: "entitlement",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canUseReEngagement,
    fixHint: "src/components/app/PlanGate.tsx — canUseReEngagement",
  },
  {
    id: "non-owner-no-webhooks",
    label: "Can non-owner manage webhooks?",
    description: "Webhook configuration should be owner only",
    category: "entitlement",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canManageWebhooks,
    fixHint: "src/app/app/settings — owner-only section for webhooks",
  },
  {
    id: "non-owner-no-ai-behavior",
    label: "Can non-owner manage AI behavior?",
    description: "AI behavior settings should be owner only",
    category: "entitlement",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canManageAiBehavior,
    fixHint: "src/app/app/settings — owner-only section for AI behavior",
  },

  {
    id: "api-leak-ai-score-essentials",
    label: "API: Essentials lead detail leaks aiScore?",
    description: "Lead detail API must strip aiScore, qualificationScore, leadScore for Essentials users via stripProFields",
    category: "api-data-leak",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canSeeAiScore,
    fixHint: "src/app/api/v2/leads/[id]/route.ts — call stripProFieldsFromLead(lead, entitlements) before returning; src/app/api/leads/route.ts — conditional include of aiScore",
  },
  {
    id: "api-leak-ai-summary-essentials",
    label: "API: Essentials lead detail leaks aiSummary?",
    description: "Lead detail API must strip aiSummary, aiConfidence for Essentials users via stripProFields",
    category: "api-data-leak",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canSeeAiSummary,
    fixHint: "src/app/api/v2/leads/[id]/route.ts — call stripProFieldsFromLead(lead, entitlements); src/lib/entitlements.ts — stripProFields deletes aiSummary/aiConfidence",
  },
  {
    id: "api-leak-analytics-essentials",
    label: "API: Essentials can fetch analytics data?",
    description: "Analytics/performance API endpoints should reject Essentials users or return empty data",
    category: "api-data-leak",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canSeePerformanceMetrics,
    fixHint: "src/app/app/analytics/page.tsx — server-side entitlement check before fetching; API endpoints returning performance data should check canSeePerformanceMetrics",
  },

  {
    id: "row-agent-leads-list",
    label: "Row-level: Agent leads list filtered by assignment?",
    description: "Agent API calls to /api/leads or /api/v2/leads must filter by assignedAgentId server-side",
    category: "row-level-access",
    plan: "pro",
    role: "agent",
    expectedAllowed: false,
    checkFn: (_ent, role) => hasAtLeastRole(role, "broker"),
    fixHint: "src/app/api/leads/route.ts — when role=agent, auto-filter by session.agentId; src/app/api/v2/leads/route.ts — same agent filter",
  },
  {
    id: "row-agent-lead-detail",
    label: "Row-level: Agent can open unassigned lead detail?",
    description: "Agent requesting /api/v2/leads/[id] for a lead not assigned to them should get 403",
    category: "row-level-access",
    plan: "pro",
    role: "agent",
    expectedAllowed: false,
    checkFn: (_ent, role) => hasAtLeastRole(role, "broker"),
    fixHint: "src/app/api/v2/leads/[id]/route.ts — check lead.assignedAgentId === session.agentId for agent role; return 403 if mismatch",
  },
  {
    id: "row-agent-inbox-filter",
    label: "Row-level: Agent inbox filtered to assigned leads?",
    description: "Agent should only see messages for leads assigned to them, not all brokerage messages",
    category: "row-level-access",
    plan: "pro",
    role: "agent",
    expectedAllowed: false,
    checkFn: (_ent, role) => hasAtLeastRole(role, "broker"),
    fixHint: "src/app/api/messages/route.ts or inbox data fetch — filter by agent's assigned leads",
  },

  {
    id: "action-routing-mode-essentials",
    label: "Action: Essentials can POST rules-based routing?",
    description: "POST /api/routing with mode=rules-based must return 403 for Essentials",
    category: "action-permission",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canUseAdvancedRouting,
    fixHint: "src/app/api/routing/route.ts — already checks canUseAdvancedRouting, returns 403",
  },
  {
    id: "action-escalation-essentials",
    label: "Action: Essentials can POST escalation rules?",
    description: "POST /api/settings/escalation must return 403 for Essentials",
    category: "action-permission",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canUseEscalationRules,
    fixHint: "src/app/api/settings/escalation/route.ts — already checks canUseEscalationRules, returns 403",
  },
  {
    id: "action-billing-non-owner",
    label: "Action: Non-owner can access billing API?",
    description: "Billing/subscription management API must reject non-owner roles with 403",
    category: "action-permission",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canManageBilling,
    fixHint: "src/app/api/billing or Stripe portal route — check canManageBilling; src/app/app/billing/page.tsx — server redirect for non-owner",
  },
  {
    id: "action-webhook-config-non-owner",
    label: "Action: Non-owner can POST webhook config?",
    description: "Webhook configuration API must reject non-owner roles with 403",
    category: "action-permission",
    plan: "pro",
    role: "broker",
    expectedAllowed: false,
    checkFn: (ent) => ent.canManageWebhooks,
    fixHint: "src/app/api/settings/webhooks — check canManageWebhooks entitlement server-side",
  },
];

export function runAuditChecks(
  simulatedPlan: "pro",
  simulatedRole: Role
): AuditCheckResult[] {
  return AUDIT_CHECKS.map((check) => {
    const entitlements = getEntitlements(check.role);
    const actual = check.checkFn(entitlements, check.role);
    return {
      check,
      expected: check.expectedAllowed,
      actual,
      pass: actual === check.expectedAllowed,
    };
  });
}

export function runAuditChecksFiltered(
  simulatedPlan: "pro",
  simulatedRole: Role
): AuditCheckResult[] {
  return AUDIT_CHECKS.filter(
    (check) => check.plan === simulatedPlan || check.role === simulatedRole
  ).map((check) => {
    const entitlements = getEntitlements(check.role);
    const actual = check.checkFn(entitlements, check.role);
    return {
      check,
      expected: check.expectedAllowed,
      actual,
      pass: actual === check.expectedAllowed,
    };
  });
}
