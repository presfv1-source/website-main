import type { Role } from "./types";
import { hasAtLeastRole } from "./roles";

export interface Entitlements {
  canSeeAiScore: boolean;
  canSeeAiSummary: boolean;
  canSeeAnalyticsPage: boolean;
  canSeePerformanceMetrics: boolean;
  canUseAdvancedRouting: boolean;
  canUseEscalationRules: boolean;
  canUseFollowUpSequences: boolean;
  canUseReEngagement: boolean;
  canManageBilling: boolean;
  canManageWebhooks: boolean;
  canManageAiBehavior: boolean;
  canSeeAgentLeaderboard: boolean;
}

export type EntitlementKey = keyof Entitlements;

export const ENTITLEMENT_LABELS: Record<EntitlementKey, string> = {
  canSeeAiScore: "AI Lead Scoring",
  canSeeAiSummary: "AI Lead Summary",
  canSeeAnalyticsPage: "Performance Dashboard",
  canSeePerformanceMetrics: "Performance Metrics",
  canUseAdvancedRouting: "Advanced Routing",
  canUseEscalationRules: "Escalation Rules",
  canUseFollowUpSequences: "Follow-Up Sequences",
  canUseReEngagement: "Re-Engagement Campaigns",
  canManageBilling: "Billing Management",
  canManageWebhooks: "Webhook Configuration",
  canManageAiBehavior: "Assistant Behavior Settings",
  canSeeAgentLeaderboard: "Agent Leaderboard",
};

export function getEntitlements(role: Role): Entitlements {
  const isBrokerOrAbove = hasAtLeastRole(role, "broker");

  return {
    canSeeAiScore: isBrokerOrAbove,
    canSeeAiSummary: isBrokerOrAbove,
    canSeeAnalyticsPage: isBrokerOrAbove,
    canSeePerformanceMetrics: isBrokerOrAbove,
    canUseAdvancedRouting: isBrokerOrAbove,
    canUseEscalationRules: isBrokerOrAbove,
    canUseFollowUpSequences: isBrokerOrAbove,
    canUseReEngagement: isBrokerOrAbove,
    canManageBilling: isBrokerOrAbove,
    canManageWebhooks: isBrokerOrAbove,
    canManageAiBehavior: isBrokerOrAbove,
    canSeeAgentLeaderboard: isBrokerOrAbove,
  };
}

export function stripProFields<T extends Record<string, unknown>>(
  data: T,
  entitlements: Entitlements
): T {
  const result = { ...data };
  if (!entitlements.canSeeAiScore) {
    delete result.aiScore;
    delete result.qualificationScore;
    delete result.leadScore;
  }
  if (!entitlements.canSeeAiSummary) {
    delete result.aiSummary;
    delete result.aiConfidence;
  }
  return result;
}

export function stripProFieldsFromLead<T extends Record<string, unknown>>(
  lead: T,
  entitlements: Entitlements
): T {
  return stripProFields(lead, entitlements);
}

export function stripProFieldsFromLeads<T extends Record<string, unknown>>(
  leads: T[],
  entitlements: Entitlements
): T[] {
  if (entitlements.canSeeAiScore && entitlements.canSeeAiSummary) return leads;
  return leads.map((lead) => stripProFieldsFromLead(lead, entitlements));
}
