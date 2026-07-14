export type Role = "owner" | "broker" | "broker_pro" | "broker_essential" | "agent";

/** Platform-level role. Only "super_admin" (Preston) has this set. */
export type PlatformRole = "super_admin" | null;

/** Stripe subscription lifecycle status. */
export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "inactive"
  | "unknown";

export type LeadStatus =
  | "new"
  | "contacted"
  | "qualified"
  | "assigned"
  | "needs_action"
  | "human_review"
  | "converted"
  | "dead"
  | "qualifying"
  | "appointment"
  | "closed"
  | "lost"
  | "do_not_contact"
  | "handed_off"
  | "committed";

export type LeadSource = "zillow" | "realtor" | "direct" | "other";

export interface Brokerage {
  id: string;
  name: string;
  timezone: string;
  address?: string;
  phone?: string;
  twilioFromNumber?: string;
  twilioMessagingServiceSid?: string | null;
  aiProvider?: string;
  aiModel?: string;
  aiSystemPrompt?: string;
  createdAt?: string;
  ownerUserId?: string;
  plan?: string;
  maxAgents?: number;
  stripeCustomerId?: string | null;
  demoMode?: boolean;
  routingMode?: "round-robin" | "broker-only" | "rules-based";
  routingFallbackMode?: "round-robin" | "broker-only";
  notifyEmailNewLead?: boolean;
  notifySmsHotLead?: boolean;
  notifyDailyDigest?: boolean;
  notifyWeeklyReport?: boolean;
  notifyEscalationAlerts?: boolean;
  escalationTarget?: string | null;
  escalationMinutes?: number | null;
  escalationNextAgentEnabled?: boolean;
  escalationBusinessHoursOnly?: boolean;
  qualificationPrompt?: string;
  firstMessageTemplate?: string;
  followUpTemplate?: string;
  reEngagementEnabled?: boolean;
  reEngagementDays?: number;
  webhookSecret?: string;
  assumeConsentForCrmImports?: boolean;
  importConsentOverride?: boolean;
  importConsentSource?: string;
  crmAutoWriteback?: boolean;
  messagingHoursStart?: number;
  messagingHoursEnd?: number;
  marketArea?: string | null;
  cta?: string | null;
  businessHours?: string | null;
  specialties?: string | null;
  launchedAt?: string | null;
  claimTimeoutMinutes?: number;
  ein?: string | null;
  website?: string | null;
  agentCount?: number | null;
  commitmentSystemEnabled?: boolean | null;
  commitmentFlowByMode?: Partial<Record<"round-robin" | "broker-only" | "rules-based", boolean>> | null;
  portRequestNumber?: string | null;
}

export interface Agent {
  id: string;
  name: string;
  email: string;
  phone: string;
  active: boolean;
  avatarUrl?: string;
  brokerageId?: string;
  closeRate?: number;
  roundRobinWeight?: number;
  isActive?: boolean;
  routingPriority?: number;
  routingWeight?: number;
  capacityPerDay?: number;
  metrics?: {
    leadsAssigned: number;
    qualifiedCount: number;
    appointmentsSet: number;
    closedCount: number;
  };
  createdAt?: string;
}

export interface Lead {
  id: string;
  name: string;
  phone: string;
  email: string;
  status: LeadStatus;
  needsActionReason?: string | null;
  source: string;
  assignedTo?: string;
  assignedToName?: string;
  assignedAgentId?: string | null;
  brokerageId?: string;
  qualificationScore?: number;
  aiSummary?: string | null;
  intent?: string | null;
  area?: string | null;
  timeline?: string | null;
  budget?: string | null;
  qualifiedAt?: string | null;
  leadScore?: number | null;
  leadTemperature?: "Hot" | "Warm" | "Cold" | null;
  aiConfidence?: number | null;
  enrichmentStatus?: string | null;
  lastMessageAt?: string | null;
  lastViewedAt?: string | null;
  lastContactAt?: string | null;
  rescueStatus?: string | null;
  tags?: string[];
  notes?: string;
  playbookId?: string | null;
  playbookName?: string | null;
  createdAt?: string;
  updatedAt?: string;
  agentFeedback?: "good" | "bad" | null;
  agentFeedbackAt?: string | null;
  feedbackAgentId?: string | null;
  ownershipState?: "ai_owned" | "human_owned" | "team_queue" | "closed";
  ownershipChangedAt?: string | Date | null;
  unreadCount?: number;
  nbaAction?: string | null;
  nbaReason?: string | null;
  nbaComputedAt?: string | null;
  missingFields?: string[] | null;
  riskLevel?: string | null;
  qualificationPct?: number | null;
  agentFirstReplyAt?: string | null;
  agentReplyCount?: number | null;
  agentOutcomeReported?: string | null;
  outcomeType?: string | null;
  outcomeNote?: string | null;
  activeTaskType?: string | null;
  activeTaskStatus?: string | null;
  activeTaskDeadline?: string | null;
  conversationState?: string | null;
  metadata?: Record<string, unknown>;
}

export interface Playbook {
  id: string;
  brokerageId: string;
  sourceMatch: string;
  leadTypeMatch?: string | null;
  displayName: string;
  tone: string;
  urgency: "low" | "medium" | "high" | "critical";
  maxFollowUps: number;
  qualificationFocus: string[];
  ctaStyle: "soft" | "balanced" | "direct";
  handoffThreshold: number;
  isDefault?: boolean;
  isActive?: boolean;
  createdAt?: string;
}

export type MessageSenderType = "ai" | "agent" | "lead" | "system";

export interface Message {
  id: string;
  leadId: string;
  body: string;
  direction: "inbound" | "outbound";
  createdAt: string;
  from?: string;
  to?: string;
  senderType?: MessageSenderType;
  agentId?: string | null;
  read?: boolean;
  messageSid?: string | null;
  twilioSid?: string | null;
  isAiGenerated?: boolean;
  metadata?: Record<string, unknown> | null;
  deliveryStatus?: string | null;
  deliveryError?: string | null;
  deliveryUpdatedAt?: string | null;
}

export interface Insight {
  id: string;
  leadId: string;
  summary?: string;
  nextAction?: string;
  urgency: number;
  type?: string;
  createdAt?: string;
}

export interface DashboardStats {
  leadsToday: number;
  qualifiedRate: number;
  avgResponseTime: string;
  appointments: number;
  closedThisMonth: number;
  activeLeads: number;
  leadsTrend?: number;
  needsActionCount?: number;
}

export type ActivityType =
  | "lead_created"
  | "message_sent"
  | "message_received"
  | "status_changed"
  | "lead_assigned";

export interface ActivityItem {
  id: string;
  type: ActivityType;
  title: string;
  description?: string;
  leadId?: string;
  leadName?: string;
  agentName?: string;
  createdAt: string;
}
