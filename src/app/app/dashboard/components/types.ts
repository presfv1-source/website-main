export interface NeedsAttentionItem {
  id: string;
  name: string;
  reason: string;
  timeSinceActivity: string;
  priority: "hot" | "warm" | "cold";
  ownershipState?: string | null;
  agentFirstReplyAt?: string | null;
  ownershipChangedAt?: string | null;
}

export interface QualifiedItem {
  id: string;
  name: string;
  priority: "hot" | "warm" | "cold";
  agentName: string | null;
  qualifiedTime: string;
  score: number | null;
  ownershipState?: string | null;
}

export interface ActionQueueItem {
  id: string;
  name: string;
  type: string;
  detail: string;
  timeSinceActivity: string;
  priority: "hot" | "warm" | "cold";
}

export interface RecentImportItem {
  id: string;
  source: string | null;
  status: string;
  phone: string | null;
  errorMessage: string | null;
  receivedAt: string;
}

export interface FailedNotificationItem {
  id: string;
  channel: string;
  status: string;
  errorMessage: string | null;
  sentAt: string;
  leadName: string | null;
  recipientName: string | null;
  failureCount: number;
  subject: string | null;
  body: string | null;
}

export interface RoutingActivityItem {
  id: string;
  leadName: string | null;
  agentName: string | null;
  assignedAt: string | null;
  autoAssigned: boolean | null;
  routingMode: string | null;
}

export interface SmsDeliveryIssueItem {
  id: string;
  toNumber: string;
  body: string;
  status: string;
  errorMessage: string | null;
  createdAt: string;
  leadName: string | null;
}

export interface OpsData {
  failed_notifications_24h: number;
  sms_issues_24h: number;
  recent_imports: RecentImportItem[];
  failed_notifications: FailedNotificationItem[];
  routing_activity: RoutingActivityItem[];
  sms_delivery_issues: SmsDeliveryIssueItem[];
}

export interface CommittedLeadItem {
  id: string;
  name: string;
  isTest?: boolean;
  agentName: string | null;
  commitmentDetail: string;
  area?: string | null;
  budget?: string | null;
  timeline?: string | null;
  priority: "hot" | "warm" | "cold";
  committedAt: string;
  taskId?: string | null;
  taskType?: string | null;
  taskStatus?: "pending" | "completed" | "overdue" | "canceled" | "rescheduled" | "no_show" | null;
  deadline?: string | null;
  escalated?: boolean;
  conversationState?: string | null;
  ownershipState?: string | null;
  outcomeType?: string | null;
  reassignmentNote?: string | null;
}

export interface HotLeadTodayItem {
  id: string;
  name: string;
  isTest?: boolean;
  aiScore: number | null;
  source: string | null;
  createdAt: string;
  priority: "hot" | "warm" | "cold";
}

export interface AppointmentTodayItem {
  id: string;
  name: string;
  agentName: string | null;
  deadline: string;
  commitmentDetail: string;
  taskStatus: string | null;
}

export interface TeamPerformanceData {
  topAgent: { id: string; name: string; qualifiedThisWeek: number } | null;
  zeroActivityAgents: { id: string; name: string }[];
  inactiveDays: number;
}

export interface RoiThisMonthData {
  appointments_booked: number;
  avg_commission: number;
  close_rate: number;
  estimated_value: number;
}

export interface OverviewData {
  stats: {
    new_leads_today: number;
    needs_attention: number;
    qualified_today: number;
    qualified_this_month: number;
    appointments_today: number;
    pipeline_value_rescued: number;
    avg_time_to_qualify_seconds: number | null;
    contacted_today: number;
    handoffs_today: number;
    awaiting_human_followup: number;
    stale_leads: number;
    booked_count: number;
  };
  hot_leads_today?: HotLeadTodayItem[];
  appointments_today?: AppointmentTodayItem[];
  team_performance?: TeamPerformanceData;
  roi_this_month?: RoiThisMonthData;
  a2p_approved?: boolean;
  needs_attention: NeedsAttentionItem[];
  recent_qualified: QualifiedItem[];
  action_queue: ActionQueueItem[];
  rescue?: {
    totalRescued: number;
    reactivated: number;
    rescueSent: number;
    noResponse: number;
    reactivationRate: number;
    totalStale: number;
  };
  escalation_pending: number;
  escalation_minutes: number | null;
  health: {
    routing: {
      mode: string;
      active_agents: number;
      unassigned_qualified: number;
      last_route_event: string | null;
      healthy: boolean;
    };
    messaging: {
      status: "ok" | "degraded" | "down";
      label: string;
      level: "ok" | "warn" | "error";
      last_inbound: string | null;
      last_outbound: string | null;
      failedCount: number;
      queuedCount: number;
      smsNumber: string | null;
    };
    phone: {
      connected: boolean;
      number: string | null;
    };
    crm: {
      connected: boolean;
      provider: string | null;
      lastSyncAt: string | null;
      failedSyncs: number;
    };
    lastLeadReceived: string | null;
    lastOutboundMessage: string | null;
    failedSends: number;
    failedNotifications: number;
    registrationStatus: string;
    registrationLabel: string;
  };
  plan: {
    tier: string;
  };
  ops?: OpsData;
  pipeline_value?: {
    qualified_leads_this_month: number;
    estimated_close_rate: number;
    avg_commission: number;
    estimated_value: number;
  };
  time_saved?: {
    ai_messages_this_month: number;
    minutes_per_message: number;
    total_minutes_saved: number;
  };
  adoption_score?: {
    claim_rate: number;
    avg_response_minutes: number | null;
  };
  conversation_insights?: ConversationInsight[];
  urgent_committed?: UrgentCommittedItem[];
  committed_leads?: CommittedLeadItem[];
  canonical_buckets?: {
    new: number;
    ai_working: number;
    awaiting_commitment: number;
    committed_assigned: number;
    committed_unassigned: number;
    agent_followup_overdue: number;
    needs_human_review: number;
    messaging_issues: number;
  };
  task_summary?: {
    pending: number;
    overdue: number;
    completed: number;
    canceled: number;
    no_show: number;
    total: number;
  };
  team?: {
    agent_count: number;
    agents: { id: string; name: string; role: string; active: boolean }[];
  };
}

export interface ConversationInsight {
  type: string;
  label: string;
  metric: string;
  icon: string;
}

export function formatTimeAgo(iso: string | null): string {
  if (!iso) return "\u2014";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function formatQualifyTime(seconds: number | null): string {
  if (seconds == null || seconds === 0) return "\u2014";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${Math.round(seconds / 3600)}h`;
}

export const priorityDot: Record<string, string> = {
  hot: "bg-red-500",
  warm: "bg-amber-500",
  cold: "bg-blue-400",
};

export const priorityLabel: Record<string, string> = {
  hot: "Hot",
  warm: "Warm",
  cold: "Cold",
};

export const reasonLabels: Record<string, string> = {
  no_response: "No response",
  asked_for_call: "Asked for call",
  invalid_number: "Invalid number",
  schedule_request: "Scheduling request",
  needs_human: "Needs your attention",
  agent_silent: "Agent has not followed up yet",
  other: "Needs your attention",
  // Standardized commitment-flow reasons (Task #93)
  committed_callback_overdue: "Scheduled callback overdue",
  claim_timeout: "Claim window expired",
  no_assigned_agent: "Needs agent assignment",
  failed_sms_delivery: "A text did not go through",
  no_agent_response: "Agent follow-up is still unconfirmed",
  human_review_required: "Needs your attention",
  lead_declined: "Lead declined commitment",
};

// Task #93 canonical lead-state — re-exported from the canonical helper so the
// dashboard contract stays in lockstep with the source of truth in
// src/lib/leads/canonical-state.ts. Importing the type (not the helper) keeps
// the client bundle free of server-only code.
export type { LeadCanonicalState } from "@/lib/leads/canonical-state";
import type { LeadCanonicalState } from "@/lib/leads/canonical-state";

export interface UrgentCommittedItem {
  id: string;
  name: string;
  isTest?: boolean;
  phone: string;
  commitmentDetail: string | null;
  agentName: string | null;
  reason: "committed_callback_overdue" | "claim_timeout" | "no_assigned_agent" | "no_agent_response" | "human_review_required";
  state: "COMMITTED_UNASSIGNED" | "AGENT_WORKING";
  // Required: the overview API always populates this for urgent items.
  canonicalState: LeadCanonicalState;
  deadline: string | null;
  minutesPastDeadline: number | null;
  taskId: string | null;
  escalated: boolean;
}

export function scoreColor(score: number): string {
  if (score >= 80) return "text-green-600 font-bold";
  if (score >= 60) return "text-yellow-600";
  if (score >= 40) return "text-orange-500";
  return "text-gray-400";
}
