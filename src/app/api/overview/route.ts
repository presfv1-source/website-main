import { NextResponse } from "next/server";
import { getCanonicalLeadState } from "@/lib/leads/canonical-state";
import { getSession, getDemoEnabled } from "@/lib/auth";
import { requireActiveSubscription } from "@/lib/guards";
import {
  resolveBrokerage,
  getAgentsForBrokerage,
  getAgentTeamPerformance,
} from "@/lib/db/queries";
import { db } from "@/lib/db/index";
import { leads, messages, smsQueue, brokerages as brokeragesTable, intakeLogs, notificationLogs, users, crmConnections } from "@/lib/db/schema";
import { eq, and, sql, gte, desc, isNull, ne } from "drizzle-orm";
import { brokerVisibleLeadAliasFilter, brokerVisibleLeadFilter, isBrokerVisibleAgent } from "@/lib/broker-visibility";
import {
  getDemoLeads,
  getDemoAgents,
  getDemoBrokerage,
} from "@/lib/demo/data";

interface OverviewNeedsAttentionItem {
  id: string;
  name: string;
  reason: string;
  timeSinceActivity: string;
  priority: "hot" | "warm" | "cold";
  ownershipState?: string | null;
  agentFirstReplyAt?: string | null;
  ownershipChangedAt?: string | null;
}

interface OverviewQualifiedItem {
  id: string;
  name: string;
  priority: "hot" | "warm" | "cold";
  agentName: string | null;
  qualifiedTime: string;
  score: number | null;
  ownershipState?: string | null;
}

interface RecentImportItem {
  id: string;
  source: string | null;
  status: string;
  phone: string | null;
  errorMessage: string | null;
  receivedAt: string;
}

interface FailedNotificationItem {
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

interface RoutingActivityItem {
  id: string;
  leadName: string | null;
  agentName: string | null;
  assignedAt: string | null;
  autoAssigned: boolean | null;
  routingMode: string | null;
}

interface SmsDeliveryIssueItem {
  id: string;
  toNumber: string;
  body: string;
  status: string;
  errorMessage: string | null;
  createdAt: string;
  leadName: string | null;
}

interface ActionQueueItem {
  id: string;
  name: string;
  type: string;
  detail: string;
  timeSinceActivity: string;
  priority: "hot" | "warm" | "cold";
}

interface HotLeadTodayItem {
  id: string;
  name: string;
  aiScore: number | null;
  source: string | null;
  createdAt: string;
  priority: "hot" | "warm" | "cold";
}

interface AppointmentTodayItem {
  id: string;
  name: string;
  agentName: string | null;
  deadline: string;
  commitmentDetail: string;
  taskStatus: string | null;
}

interface TeamPerformanceData {
  topAgent: { id: string; name: string; qualifiedThisWeek: number } | null;
  zeroActivityAgents: { id: string; name: string }[];
  inactiveDays: number;
}

interface RoiThisMonthData {
  appointments_booked: number;
  avg_commission: number;
  close_rate: number;
  estimated_value: number;
}

interface OverviewPayload {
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
  needs_attention: OverviewNeedsAttentionItem[];
  recent_qualified: OverviewQualifiedItem[];
  action_queue: ActionQueueItem[];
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
  escalation_pending: number;
  escalation_minutes: number | null;
  ops: {
    failed_notifications_24h: number;
    sms_issues_24h: number;
    recent_imports: RecentImportItem[];
    failed_notifications: FailedNotificationItem[];
    routing_activity: RoutingActivityItem[];
    sms_delivery_issues: SmsDeliveryIssueItem[];
  };
  rescue?: {
    totalRescued: number;
    reactivated: number;
    rescueSent: number;
    noResponse: number;
    reactivationRate: number;
    totalStale: number;
    pipelineValueStale: number;
  };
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
  conversation_insights?: {
    type: string;
    label: string;
    metric: string;
    icon: string;
  }[];
  urgent_committed?: {
    id: string;
    name: string;
    phone: string;
    commitmentDetail: string | null;
    agentName: string | null;
    reason: string;
    state: "COMMITTED_UNASSIGNED" | "AGENT_WORKING";
    canonicalState: import("@/lib/leads/canonical-state").LeadCanonicalState;
    deadline: string | null;
    minutesPastDeadline: number | null;
    taskId: string | null;
    escalated: boolean;
  }[];
  committed_leads?: {
    id: string;
    name: string;
    agentName: string | null;
    commitmentDetail: string;
    area?: string | null;
    budget?: string | null;
    timeline?: string | null;
    priority: "hot" | "warm" | "cold";
    committedAt: string;
    taskId?: string | null;
    taskStatus?: string | null;
    deadline?: string | null;
    escalated?: boolean;
    conversationState?: string | null;
    outcomeType?: string | null;
    reassignmentNote?: string | null;
  }[];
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
}

function timeSince(date: Date): string {
  // Clamp to zero — slightly-future timestamps (demo data, clock skew)
  // were rendering as "-2962s ago" on the dashboard (fixed 2026-06-12).
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function derivePriority(aiScore: number | null): "hot" | "warm" | "cold" {
  if (aiScore != null && aiScore >= 70) return "hot";
  if (aiScore != null && aiScore >= 40) return "warm";
  return "cold";
}

const REASON_LABELS: Record<string, string> = {
  no_response: "No reply yet",
  asked_for_call: "Lead asked for a call",
  invalid_number: "Phone number needs checking",
  schedule_request: "Lead wants to schedule",
  other: "Needs your attention",
  // Standardized commitment-flow reasons (Task #93)
  committed_callback_overdue: "Scheduled callback overdue",
  claim_timeout: "Claim window expired",
  no_assigned_agent: "Needs agent assignment",
  failed_sms_delivery: "A text did not go through",
  no_agent_response: "Agent follow-up is still unconfirmed",
  human_review_required: "Needs your attention",
  lead_declined: "Lead declined the proposed follow-up",
  // T103: dispatch-side failure surfaces (distinct from delivery-side
  // failed_sms_delivery). `sms_send_failed` is set when our outbound SMS
  // dispatcher itself errored out — typically Twilio API 4xx/5xx, network,
  // or gate denial that should retry. `agent_handoff_failed` is set when
  // the post-commitment agent notification (SMS + in-app + email) could
  // not be delivered or there is no reachable agent on file.
  sms_send_failed: "Text delivery needs attention",
  agent_handoff_failed: "Agent notification needs attention",
};

function deriveReason(needsActionReason: string | null, aiSummary: string | null): string {
  if (needsActionReason && REASON_LABELS[needsActionReason]) {
    return REASON_LABELS[needsActionReason];
  }
  if (!aiSummary) return "Needs your attention";
  if (aiSummary.startsWith("[NEEDS AGENT]")) {
    const clean = aiSummary.replace("[NEEDS AGENT] ", "").split(".")[0];
    return clean || "Agent follow-up requested";
  }
  return "Needs your attention";
}

function isBusinessHours(): boolean {
  const now = new Date();
  const hour = now.getHours();
  const day = now.getDay();
  return day >= 1 && day <= 5 && hour >= 8 && hour < 20;
}

type MessagingStatusDetail = {
  status: "ok" | "degraded" | "down";
  label: string;
  level: "ok" | "warn" | "error";
};

function deriveMessagingStatusDetail(
  lastOutbound: string | null,
  failedCount: number,
  totalSends24h: number,
  messagingPaused: boolean,
  hasNumber: boolean,
): MessagingStatusDetail {
  if (!hasNumber) {
    return { status: "down", label: "Offline", level: "error" };
  }
  if (messagingPaused) {
    return { status: "down", label: "Paused", level: "warn" };
  }
  if (!lastOutbound && totalSends24h === 0 && failedCount === 0) {
    return { status: "ok", label: "Pending Setup", level: "warn" };
  }
  if (lastOutbound) {
    const outboundHoursAgo = (Date.now() - new Date(lastOutbound).getTime()) / 3600000;
    if (outboundHoursAgo > 8 && isBusinessHours()) {
      return { status: "down", label: "Offline", level: "error" };
    }
  } else if (totalSends24h > 0 || failedCount > 0) {
    if (isBusinessHours()) {
      return { status: "down", label: "Offline", level: "error" };
    }
  }
  const successfulSends = totalSends24h - failedCount;
  if (failedCount > 0 && totalSends24h > 0 && (failedCount / totalSends24h) > 0.1) {
    return { status: "degraded", label: "Needs Attention", level: "warn" };
  }
  if (successfulSends > 0) {
    return { status: "ok", label: "Active", level: "ok" };
  }
  return { status: "ok", label: "Active", level: "ok" };
}

function deriveRegistrationLabel(hasNumber: boolean, numberProvisionedAt: Date | null, hasSends: boolean): string {
  if (!hasNumber) return "No Number";
  if (hasSends) return "Registered";
  if (numberProvisionedAt) {
    const daysSince = (Date.now() - numberProvisionedAt.getTime()) / 86400000;
    if (daysSince < 7) return "Pending Registration";
  }
  return "Pending Registration";
}

function buildDemoOverview(): OverviewPayload {
  const demoLeads = getDemoLeads();
  const demoAgents = getDemoAgents();
  const brokerage = getDemoBrokerage();
  const agentMap = new Map(demoAgents.map((a) => [a.id, a.name]));

  const today = new Date().toISOString().slice(0, 10);

  const newToday = demoLeads.filter((l) => l.createdAt?.startsWith(today)).length;
  const needsActionLeads = demoLeads.filter((l) => (l.status as string) === "needs_action" || l.status === "new");
  const qualifiedToday = demoLeads.filter(
    (l) =>
      (l.status === "qualified" || l.status === "assigned" || l.status === "converted") &&
      (l.updatedAt?.startsWith(today) || l.createdAt?.startsWith(today))
  );
  const contactedToday = demoLeads.filter(
    (l) => l.status === "contacted" && (l.updatedAt?.startsWith(today) || l.createdAt?.startsWith(today))
  ).length;

  const needsAttentionList: OverviewNeedsAttentionItem[] = needsActionLeads
    .sort((a, b) => new Date(b.lastMessageAt ?? b.createdAt ?? "").getTime() - new Date(a.lastMessageAt ?? a.createdAt ?? "").getTime())
    .slice(0, 6)
    .map((l) => ({
      id: l.id,
      name: l.name,
      reason: l.status === "new" ? "New lead" : "Needs review",
      timeSinceActivity: timeSince(new Date(l.lastMessageAt ?? l.createdAt ?? new Date().toISOString())),
      priority: derivePriority(l.qualificationScore ?? l.leadScore ?? null),
    }));

  const recentQualifiedList: OverviewQualifiedItem[] = qualifiedToday
    .sort((a, b) => new Date(b.updatedAt ?? "").getTime() - new Date(a.updatedAt ?? "").getTime())
    .slice(0, 6)
    .map((l) => ({
      id: l.id,
      name: l.name,
      priority: derivePriority(l.qualificationScore ?? l.leadScore ?? null),
      agentName: l.assignedTo ? (agentMap.get(l.assignedTo) ?? null) : null,
      qualifiedTime: l.updatedAt ?? l.createdAt ?? new Date().toISOString(),
      score: l.qualificationScore ?? l.leadScore ?? null,
    }));

  const activeAgents = demoAgents.filter((a) => a.active || a.isActive).length;
  const unassignedQualified = demoLeads.filter(
    (l) => l.status === "qualified" && !l.assignedTo && !l.assignedAgentId
  ).length;

  const handedOffLeads = demoLeads.filter(
    (l) => (l as any).conversationState === "handed_off" && (l.updatedAt?.startsWith(today) || l.createdAt?.startsWith(today))
  );

  const actionQueue: ActionQueueItem[] = [
    ...demoLeads
      .filter((l) => l.status === "qualified" && !l.assignedTo && !l.assignedAgentId)
      .map((l) => ({
        id: l.id,
        name: l.name,
        type: "unassigned_qualified",
        detail: "Qualified lead waiting for assignment",
        timeSinceActivity: timeSince(new Date(l.updatedAt ?? l.createdAt ?? new Date().toISOString())),
        priority: derivePriority(l.qualificationScore ?? l.leadScore ?? null),
      })),
    ...needsActionLeads.slice(0, 3).map((l) => ({
      id: l.id,
      name: l.name,
      type: "needs_attention",
      detail: l.status === "new" ? "New lead" : "Needs review",
      timeSinceActivity: timeSince(new Date(l.lastMessageAt ?? l.createdAt ?? new Date().toISOString())),
      priority: derivePriority(l.qualificationScore ?? l.leadScore ?? null),
    })),
  ];

  // Derive lane items from REAL demo leads so clicking a row opens a working
  // drawer. Hardcoded demo-* ids used to hang the drawer skeleton forever
  // because no lead with that id exists in the demo store.
  // Same state logic the queue tabs use, so lane rows and tabs agree.
  const demoLeadState = (l: (typeof demoLeads)[number]) =>
    getCanonicalLeadState(l as Parameters<typeof getCanonicalLeadState>[0]);
  const committedDemoLeads = demoLeads.filter((l) =>
    ["COMMITTED_ASSIGNED", "COMMITTED_UNASSIGNED", "AGENT_WORKING"].includes(demoLeadState(l)),
  );
  const demoAppointments: AppointmentTodayItem[] = committedDemoLeads.slice(0, 4).map((l, i) => {
    const meta = (l.metadata ?? {}) as Record<string, unknown>;
    return {
      id: l.id,
      name: l.name ?? "Lead",
      agentName: l.assignedTo ? (agentMap.get(l.assignedTo) ?? null) : null,
      deadline: new Date(Date.now() + (i + 2) * 60 * 60 * 1000).toISOString(),
      commitmentDetail:
        (typeof meta.commitmentDetail === "string" && meta.commitmentDetail) || "Committed follow-up call",
      taskStatus: "pending",
    };
  });
  const demoHotLeads: HotLeadTodayItem[] = demoLeads
    .filter((l) => ["QUALIFYING", "AI_CONTACTING"].includes(demoLeadState(l)))
    .slice(0, 3)
    .map((l) => ({
      id: l.id,
      name: l.name ?? "Lead",
      aiScore: l.qualificationScore ?? l.leadScore ?? null,
      source: l.source ?? null,
      createdAt: l.createdAt ?? new Date().toISOString(),
      priority: derivePriority(l.qualificationScore ?? l.leadScore ?? null),
    }));
  return {
    stats: {
      new_leads_today: newToday || 3,
      needs_attention: needsActionLeads.length || 4,
      qualified_today: qualifiedToday.length || 2,
      qualified_this_month: 12,
      appointments_today: demoAppointments.length,
      pipeline_value_rescued: 4 * 9000 * 0.30,
      avg_time_to_qualify_seconds: 480,
      contacted_today: contactedToday || 5,
      handoffs_today: handedOffLeads.length || 1,
      awaiting_human_followup: needsActionLeads.length || 2,
      stale_leads: 3,
      booked_count: 1,
    },
    hot_leads_today: demoHotLeads,
    appointments_today: demoAppointments,
    team_performance: {
      topAgent: { id: "demo-agent-1", name: "Maria Lopez", qualifiedThisWeek: 6 },
      zeroActivityAgents: [{ id: "demo-agent-3", name: "Chris Bennett" }],
      inactiveDays: 7,
    },
    roi_this_month: {
      appointments_booked: 8,
      avg_commission: 9000,
      close_rate: 0.30,
      estimated_value: Math.round(8 * 9000 * 0.30),
    },
    a2p_approved: true,
    needs_attention: needsAttentionList.length > 0 ? needsAttentionList : [
      { id: "lead-1", name: "Demo Lead", reason: "New lead", timeSinceActivity: "2m ago", priority: "hot" },
    ],
    recent_qualified: recentQualifiedList,
    action_queue: actionQueue.length > 0 ? actionQueue : [
      { id: "lead-1", name: "Demo Lead", type: "unassigned_qualified", detail: "Qualified lead waiting for assignment", timeSinceActivity: "5m ago", priority: "hot" },
    ],
    health: {
      routing: {
        mode: brokerage.routingMode ?? "round-robin",
        active_agents: activeAgents,
        unassigned_qualified: unassignedQualified,
        last_route_event: null,
        healthy: unassignedQualified === 0,
      },
      messaging: {
        status: "ok",
        label: "Active",
        level: "ok",
        last_inbound: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
        last_outbound: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
        failedCount: 0,
        queuedCount: 0,
        smsNumber: brokerage.twilioFromNumber ?? null,
      },
      phone: {
        connected: !!brokerage.twilioFromNumber,
        number: brokerage.twilioFromNumber ?? null,
      },
      crm: {
        connected: true,
        provider: "Airtable",
        lastSyncAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
        failedSyncs: 0,
      },
      lastLeadReceived: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
      lastOutboundMessage: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      failedSends: 0,
      failedNotifications: 0,
      registrationStatus: "registered",
      registrationLabel: "Registered",
    },
    plan: {
      tier: "pro",
    },
    escalation_pending: 1,
    escalation_minutes: 30,
    ops: {
      failed_notifications_24h: 1,
      sms_issues_24h: 0,
      recent_imports: [
        { id: "demo-import-1", source: "webhook", status: "ok", phone: "+15551234567", errorMessage: null, receivedAt: new Date(Date.now() - 30 * 60 * 1000).toISOString() },
        { id: "demo-import-2", source: "webhook", status: "duplicate", phone: "+15559876543", errorMessage: null, receivedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString() },
        { id: "demo-import-3", source: "csv", status: "ok", phone: "+15555551234", errorMessage: null, receivedAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString() },
      ],
      failed_notifications: [
        { id: "demo-notif-1", channel: "email", status: "failed", errorMessage: "Recipient address rejected", sentAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(), leadName: "Sarah Chen", recipientName: "John Broker", failureCount: 2, subject: "New qualified lead: Sarah Chen", body: "Sarah Chen has been qualified and is ready for follow-up.\n\nBudget: $750k\nArea: Downtown\nTimeline: 30 days" },
      ],
      routing_activity: [
        { id: "demo-route-1", leadName: "Mike Johnson", agentName: "Sarah Smith", assignedAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(), autoAssigned: true, routingMode: "round-robin" },
        { id: "demo-route-2", leadName: "Emily Davis", agentName: "Tom Wilson", assignedAt: new Date(Date.now() - 1.5 * 60 * 60 * 1000).toISOString(), autoAssigned: true, routingMode: "round-robin" },
      ],
      sms_delivery_issues: [],
    },
    pipeline_value: {
      qualified_leads_this_month: 12,
      estimated_close_rate: 0.02,
      avg_commission: 8000,
      estimated_value: 1920,
    },
    time_saved: {
      ai_messages_this_month: 147,
      minutes_per_message: 2,
      total_minutes_saved: 294,
    },
    adoption_score: {
      claim_rate: 78,
      avg_response_minutes: 14,
    },
    conversation_insights: [
      { type: "top_source", label: 'Your top lead source is "Zillow"', metric: "18 leads total", icon: "globe" },
      { type: "keyword", label: 'Leads mentioning "pre-approved" qualify at ~67%', metric: "4 of 6 leads qualified", icon: "search" },
      { type: "conv_length", label: "Qualified leads have longer conversations on average", metric: "~8 msgs (qualified) vs ~3 msgs (other)", icon: "message-square" },
      { type: "peak_hours", label: "Peak inbound activity around 10 AM", metric: "42 messages in the last 30 days", icon: "clock" },
      { type: "keyword", label: 'Leads mentioning "cash" qualify at ~75%', metric: "3 of 4 leads qualified", icon: "search" },
    ],
    canonical_buckets: {
      new: 3,
      ai_working: 5,
      awaiting_commitment: 2,
      committed_assigned: 4,
      committed_unassigned: 1,
      agent_followup_overdue: 1,
      needs_human_review: 2,
      messaging_issues: 1,
    },
  };
}

interface LeadSourceRow { source: string | null; count: number }
interface ConvLengthRow { status: string; avg_messages: number }
interface PeakHourRow { hour: number; count: number }
interface KeywordRow { keyword: string; lead_count: number; qualified_count: number }
interface InsightItem { type: string; label: string; metric: string; icon: string }

function buildConversationInsights(
  leadSources: LeadSourceRow[],
  convLength: ConvLengthRow[],
  peakHours: PeakHourRow[],
  keywords: KeywordRow[],
): InsightItem[] {
  const insights: InsightItem[] = [];

  if (leadSources.length > 0) {
    const top = leadSources[0];
    insights.push({
      type: "top_source",
      label: `Your top lead source is "${top.source}"`,
      metric: `${top.count} lead${top.count !== 1 ? "s" : ""} total`,
      icon: "globe",
    });
  }

  const qualifiedRows = convLength.filter((c) => ["qualified", "assigned", "converted"].includes(c.status));
  const unqualifiedRows = convLength.filter((c) => ["contacted", "new", "dead"].includes(c.status));
  const qualifiedAvg = qualifiedRows.length > 0
    ? Math.round(qualifiedRows.reduce((sum, r) => sum + r.avg_messages, 0) / qualifiedRows.length)
    : 0;
  const unqualifiedAvg = unqualifiedRows.length > 0
    ? Math.round(unqualifiedRows.reduce((sum, r) => sum + r.avg_messages, 0) / unqualifiedRows.length)
    : 0;
  if (qualifiedAvg > 0 && unqualifiedAvg > 0) {
    insights.push({
      type: "conv_length",
      label: qualifiedAvg > unqualifiedAvg
        ? "Qualified leads have longer conversations on average"
        : "Qualified leads convert with fewer messages on average",
      metric: `~${qualifiedAvg} msgs (qualified) vs ~${unqualifiedAvg} msgs (unqualified)`,
      icon: "message-square",
    });
  }

  if (peakHours.length > 0) {
    const topHour = peakHours[0].hour;
    const formatted = topHour === 0 ? "12 AM" : topHour < 12 ? `${topHour} AM` : topHour === 12 ? "12 PM" : `${topHour - 12} PM`;
    insights.push({
      type: "peak_hours",
      label: `Peak inbound activity around ${formatted}`,
      metric: `${peakHours[0].count} messages in the last 30 days`,
      icon: "clock",
    });
  }

  for (const kw of keywords) {
    if (kw.lead_count >= 2 && kw.qualified_count > 0) {
      const qualRate = Math.round((kw.qualified_count / kw.lead_count) * 100);
      insights.push({
        type: "keyword",
        label: `Leads mentioning "${kw.keyword}" qualify at ~${qualRate}%`,
        metric: `${kw.qualified_count} of ${kw.lead_count} leads qualified`,
        icon: "search",
      });
      if (insights.length >= 5) break;
    }
  }

  return insights.slice(0, 5);
}

export async function GET(request: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const demoEnabled = await getDemoEnabled(session);
    if (demoEnabled) {
      return NextResponse.json(buildDemoOverview());
    }

    const brokerage = await resolveBrokerage(session.userId);
    const subGate = requireActiveSubscription(session, brokerage.subscriptionStatus);
    if (subGate) return subGate;
    const brokerageId = brokerage.id;

    // Broker-facing overview hides all internal construction data by default:
    // simulator rows, QA/calendar verification rows, seeded DB demo rows, and
    // old test records whose `is_test` flag may not have been set yet.
    const url = new URL(request.url);
    const includeTestLeads = url.searchParams.get("include_test_leads") === "true";
    const noTestFilter = includeTestLeads
      ? []
      : [brokerVisibleLeadFilter()];
    const visibleLeadSubqueryFilter = includeTestLeads
      ? sql`true`
      : brokerVisibleLeadAliasFilter("l");

    // Agent role: scope every lead-table query to the agent's own assigned
    // leads. This makes /api/overview safe for agents (they should only see
    // their own pipeline). Brokers/owners see brokerage-wide data.
    const effectiveRole = session.effectiveRole ?? session.role;
    const isAgentScope = effectiveRole === "agent";
    const agentDbId = session.dbUserId ?? session.agentId ?? null;
    const leadScope = isAgentScope && agentDbId
      ? sql`${leads.brokerageId} = ${brokerageId} and ${leads.assignedAgentId} = ${agentDbId}`
      : sql`${leads.brokerageId} = ${brokerageId}`;
    const visibleLeadScope = and(leadScope, ...noTestFilter);

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekAgo = new Date(todayStart);
    weekAgo.setDate(weekAgo.getDate() - 7);
    const staleThreshold = new Date(now);
    staleThreshold.setDate(staleThreshold.getDate() - (brokerage.reEngagementDays ?? 14));

    const [
      statsResult,
      needsAttentionRows,
      recentQualifiedRows,
      avgQualifyResult,
      agentsList,
      lastInboundResult,
      lastOutboundResult,
      smsQueueFailedResult,
      smsQueuePendingResult,
      unassignedQualifiedResult,
      lastRouteEventResult,
      escalationPendingResult,
      recentImportsResult,
      failedNotificationsCountResult,
      failedNotificationsResult,
      contactedTodayResult,
      handoffsTodayResult,
      awaitingHumanResult,
      staleLeadsResult,
      bookedResult,
      lastLeadReceivedResult,
      crmConnectionResult,
      failedNotificationsDetailResult,
      routingActivityResult,
      smsDeliveryIssuesResult,
      actionQueueRows,
      rescueStatsResult,
      totalSends24hResult,
      qualifiedThisMonthResult,
      aiMessagesThisMonthResult,
      adoptionResult,
      avgResponseResult,
      leadSourcesResult,
      convLengthResult,
      peakHoursResult,
      keywordResult,
    ] = await Promise.all([
      db
        .select({
          new_leads_today: sql<number>`count(*) filter (where ${leads.createdAt} >= ${todayStart})::int`,
          needs_attention: sql<number>`count(*) filter (where ${leads.status} in ('needs_action','human_review') or (${leads.ownershipState} = 'human_owned' and ${leads.assignedAgentId} is not null))::int`,
          qualified_today: sql<number>`count(*) filter (where ${leads.status} in ('qualified','assigned','converted') and ${leads.updatedAt} >= ${todayStart})::int`,
        })
        .from(leads)
        .where(visibleLeadScope),

      db
        .select({
          id: leads.id,
          name: leads.name,
          aiScore: leads.aiScore,
          aiSummary: leads.aiSummary,
          needsActionReason: leads.needsActionReason,
          lastContactAt: leads.lastContactAt,
          createdAt: leads.createdAt,
          ownershipState: leads.ownershipState,
          agentFirstReplyAt: leads.agentFirstReplyAt,
          ownershipChangedAt: leads.ownershipChangedAt,
          riskLevel: leads.riskLevel,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`(
              ${leads.status} in ('needs_action','human_review')
              or (
                ${leads.ownershipState} = 'human_owned'
                and ${leads.assignedAgentId} is not null
                and ${leads.agentFirstReplyAt} is null
                and ${leads.ownershipChangedAt} < now() - interval '30 minutes'
              )
            )`
          )
        )
        .orderBy(
          sql`case when ${leads.riskLevel} = 'critical' then 0 when ${leads.riskLevel} = 'high' then 1 when ${leads.riskLevel} = 'medium' then 2 else 3 end`,
          desc(leads.lastContactAt)
        )
        .limit(8),

      db
        .select({
          id: leads.id,
          name: leads.name,
          aiScore: leads.aiScore,
          assignedAgentId: leads.assignedAgentId,
          updatedAt: leads.updatedAt,
          ownershipState: leads.ownershipState,
          riskLevel: leads.riskLevel,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`${leads.status} in ('qualified','assigned')`,
          )
        )
        .orderBy(
          sql`case when ${leads.riskLevel} = 'critical' then 0 when ${leads.riskLevel} = 'high' then 1 when ${leads.riskLevel} = 'medium' then 2 else 3 end`,
          desc(leads.aiScore),
          desc(leads.updatedAt)
        )
        .limit(6),

      db
        .select({
          avg_seconds: sql<number>`coalesce(avg(extract(epoch from (${leads.lastContactAt} - ${leads.createdAt})))::int, 0)`,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`${leads.status} in ('qualified','assigned','converted')`,
            gte(leads.updatedAt, weekAgo),
          )
        ),

      getAgentsForBrokerage(brokerageId),

      db
        .select({
          last_inbound: sql<string>`max(${messages.createdAt})::text`,
        })
        .from(messages)
        .where(
          and(
            eq(messages.brokerageId, brokerageId),
            eq(messages.direction, "inbound"),
            sql`${messages.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter})`,
          ),
        ),

      db
        .select({
          last_outbound: sql<string>`max(${messages.createdAt})::text`,
        })
        .from(messages)
        .where(
          and(
            eq(messages.brokerageId, brokerageId),
            eq(messages.direction, "outbound"),
            sql`${messages.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter})`,
          ),
        ),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(smsQueue)
        .where(
          and(
            eq(smsQueue.brokerageId, brokerageId),
            eq(smsQueue.status, "failed"),
            gte(smsQueue.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
            sql`(${smsQueue.leadId} is null or ${smsQueue.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter}))`,
          )
        ),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(smsQueue)
        .where(
          and(
            eq(smsQueue.brokerageId, brokerageId),
            sql`${smsQueue.status} in ('pending','retry')`,
            sql`(${smsQueue.leadId} is null or ${smsQueue.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter}))`,
          )
        ),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            eq(leads.status, "qualified"),
            isNull(leads.assignedAgentId),
          )
        ),

      db
        .select({
          last_event: sql<string>`max(${leads.updatedAt})::text`,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            eq(leads.status, "assigned"),
          )
        ),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`(${leads.status} in ('qualified','needs_action','assigned') or ${leads.ownershipState} = 'human_owned')`,
            sql`${leads.assignedAgentId} is not null`,
            sql`${leads.updatedAt} < now() - interval '15 minutes'`,
          )
        ),

      db
        .select({
          id: intakeLogs.id,
          source: intakeLogs.source,
          status: intakeLogs.status,
          phone: intakeLogs.phone,
          errorMessage: intakeLogs.errorMessage,
          receivedAt: intakeLogs.receivedAt,
        })
        .from(intakeLogs)
        .where(eq(intakeLogs.brokerageId, brokerageId))
        .orderBy(desc(intakeLogs.receivedAt))
        .limit(10),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(notificationLogs)
        .where(
          and(
            sql`${notificationLogs.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter})`,
            eq(notificationLogs.status, "failed"),
            gte(notificationLogs.sentAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
          )
        ),

      db
        .select({
          id: notificationLogs.id,
          channel: notificationLogs.channel,
          status: notificationLogs.status,
          errorMessage: notificationLogs.errorMessage,
          sentAt: notificationLogs.sentAt,
          leadName: leads.name,
          recipientName: users.name,
          subject: notificationLogs.subject,
          body: notificationLogs.body,
          failureCount: sql<number>`(
            select count(*)::int from notification_logs nl2
            where nl2.lead_id = ${notificationLogs.leadId}
              and nl2.recipient_user_id = ${notificationLogs.recipientUserId}
              and nl2.channel = ${notificationLogs.channel}
              and nl2.status = 'failed'
          )`,
        })
        .from(notificationLogs)
        .leftJoin(leads, eq(notificationLogs.leadId, leads.id))
        .leftJoin(users, eq(notificationLogs.recipientUserId, users.id))
        .where(
          and(
            sql`${notificationLogs.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter})`,
            eq(notificationLogs.status, "failed"),
          )
        )
        .orderBy(desc(notificationLogs.sentAt))
        .limit(10),

      db
        .select({
          count: sql<number>`count(*) filter (where ${leads.status} = 'contacted' and ${leads.updatedAt} >= ${todayStart})::int`,
        })
        .from(leads)
        .where(visibleLeadScope),

      db
        .select({
          count: sql<number>`count(*) filter (where (${leads.ownershipState} = 'human_owned' or ${leads.conversationState} = 'handed_off') and ${leads.updatedAt} >= ${todayStart})::int`,
        })
        .from(leads)
        .where(visibleLeadScope),

      db
        .select({
          count: sql<number>`count(*) filter (where (${leads.ownershipState} = 'human_owned' or ${leads.conversationState} = 'handed_off') and ${leads.status} in ('needs_action','human_review','qualified'))::int`,
        })
        .from(leads)
        .where(visibleLeadScope),

      db
        .select({
          count: sql<number>`count(*) filter (where ${leads.status} in ('contacted','new') and ${leads.updatedAt} < ${staleThreshold})::int`,
        })
        .from(leads)
        .where(visibleLeadScope),

      db
        .select({
          count: sql<number>`count(*) filter (where ${leads.status} = 'converted' and ${leads.updatedAt} >= ${todayStart})::int`,
        })
        .from(leads)
        .where(visibleLeadScope),

      db
        .select({
          last_received: sql<string>`max(${leads.createdAt})::text`,
        })
        .from(leads)
        .where(visibleLeadScope),

      db
        .select({
          provider: crmConnections.provider,
          status: crmConnections.status,
          lastSyncAt: crmConnections.lastSyncAt,
          lastError: crmConnections.lastError,
        })
        .from(crmConnections)
        .where(eq(crmConnections.brokerageId, brokerageId))
        .limit(1),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(notificationLogs)
        .where(
          and(
            eq(notificationLogs.status, "failed"),
            gte(notificationLogs.sentAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
            sql`${notificationLogs.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter})`,
          )
        ),

      db
        .select({
          id: leads.id,
          leadName: leads.name,
          agentName: users.name,
          assignedAt: leads.assignedAt,
          autoAssigned: leads.autoAssigned,
        })
        .from(leads)
        .leftJoin(users, eq(leads.assignedAgentId, users.id))
        .where(
          and(
            visibleLeadScope,
            sql`${leads.assignedAgentId} is not null`,
            sql`${leads.assignedAt} is not null`,
          )
        )
        .orderBy(desc(leads.assignedAt))
        .limit(10),

      db
        .select({
          id: smsQueue.id,
          toNumber: smsQueue.toNumber,
          body: smsQueue.body,
          status: smsQueue.status,
          errorMessage: smsQueue.errorMessage,
          createdAt: smsQueue.createdAt,
          leadName: leads.name,
        })
        .from(smsQueue)
        .leftJoin(leads, eq(smsQueue.leadId, leads.id))
        .where(
          and(
            eq(smsQueue.brokerageId, brokerageId),
            eq(smsQueue.status, "failed"),
            gte(smsQueue.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
            sql`(${smsQueue.leadId} is null or ${smsQueue.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter}))`,
          )
        )
        .orderBy(desc(smsQueue.createdAt))
        .limit(10),

      db
        .select({
          id: leads.id,
          name: leads.name,
          status: leads.status,
          aiScore: leads.aiScore,
          assignedAgentId: leads.assignedAgentId,
          conversationState: leads.conversationState,
          ownershipState: leads.ownershipState,
          needsActionReason: leads.needsActionReason,
          updatedAt: leads.updatedAt,
          lastContactAt: leads.lastContactAt,
          createdAt: leads.createdAt,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`(
              (${leads.status} = 'qualified' and ${leads.assignedAgentId} is null)
              or (${leads.ownershipState} = 'human_owned' and ${leads.status} in ('needs_action','human_review','qualified') and ${leads.updatedAt} < now() - interval '15 minutes')
              or (${leads.conversationState} = 'handed_off' and ${leads.status} in ('needs_action','human_review','qualified') and ${leads.updatedAt} < now() - interval '15 minutes')
              or (${leads.status} = 'needs_action')
              or (${leads.status} in ('contacted','new') and ${leads.updatedAt} < ${staleThreshold})
            )`,
          )
        )
        .orderBy(desc(leads.updatedAt))
        .limit(20),

      db
        .select({
          totalRescued: sql<number>`count(*) filter (where ${leads.rescueStatus} in ('rescue_sent', 'reactivated', 'no_response'))::int`,
          reactivated: sql<number>`count(*) filter (where ${leads.rescueStatus} = 'reactivated')::int`,
          rescueSent: sql<number>`count(*) filter (where ${leads.rescueStatus} = 'rescue_sent')::int`,
          noResponse: sql<number>`count(*) filter (where ${leads.rescueStatus} = 'no_response')::int`,
          totalStale: sql<number>`count(*) filter (where ${leads.lastContactAt} < now() - interval '7 days' and ${leads.status} not in ('converted','dead'))::int`,
        })
        .from(leads)
        .where(visibleLeadScope),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(smsQueue)
        .where(
          and(
            eq(smsQueue.brokerageId, brokerageId),
            gte(smsQueue.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
            sql`(${smsQueue.leadId} is null or ${smsQueue.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter}))`,
          )
        ),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`${leads.status} in ('qualified','assigned','converted')`,
            sql`${leads.createdAt} >= date_trunc('month', now())`,
          )
        ),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(messages)
        .where(
          and(
            eq(messages.brokerageId, brokerageId),
            eq(messages.direction, "outbound"),
            eq(messages.isAiGenerated, true),
            sql`${messages.createdAt} >= date_trunc('month', now())`,
            sql`${messages.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter})`,
          )
        ),

      db
        .select({
          total_qualified: sql<number>`count(*) filter (where ${leads.status} in ('qualified','assigned','converted'))::int`,
          claimed: sql<number>`count(*) filter (where ${leads.status} in ('qualified','assigned','converted') and ${leads.assignedAgentId} is not null)::int`,
        })
        .from(leads)
        .where(visibleLeadScope),

      db
        .select({
          avg_minutes: sql<number>`coalesce(avg(extract(epoch from (
            (select min(m.created_at) from messages m where m.lead_id = ${leads.id} and m.direction = 'outbound' and m.is_ai_generated = false and m.created_at > ${leads.assignedAt})
            - ${leads.assignedAt}
          )) / 60.0)::int, null)`,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`${leads.assignedAgentId} is not null`,
            sql`${leads.assignedAt} is not null`,
          )
        ),

      db
        .select({
          source: leads.source,
          count: sql<number>`count(*)::int`,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`${leads.source} is not null`,
            sql`${leads.createdAt} >= now() - interval '30 days'`,
          )
        )
        .groupBy(leads.source)
        .orderBy(sql`count(*) desc`)
        .limit(5),

      db
        .select({
          status: leads.status,
          avg_messages: sql<number>`coalesce(avg((select count(*) from messages m where m.lead_id = ${leads.id}))::int, 0)`,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`${leads.status} in ('qualified','assigned','converted','contacted','new','dead')`,
            sql`${leads.createdAt} >= now() - interval '30 days'`,
          )
        )
        .groupBy(leads.status),

      db
        .select({
          hour: sql<number>`extract(hour from ${messages.createdAt})::int`,
          count: sql<number>`count(*)::int`,
        })
        .from(messages)
        .where(
          and(
            eq(messages.brokerageId, brokerageId),
            eq(messages.direction, "inbound"),
            sql`${messages.createdAt} >= now() - interval '30 days'`,
            sql`${messages.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter})`,
          )
        )
        .groupBy(sql`extract(hour from ${messages.createdAt})`)
        .orderBy(sql`count(*) desc`)
        .limit(3),

      db.execute<{ keyword: string; lead_count: number; qualified_count: number }>(sql`
        select
          kw.keyword,
          count(distinct kw.lead_id)::int as lead_count,
          count(distinct kw.lead_id) filter (where l.status in ('qualified','assigned','converted'))::int as qualified_count
        from (
          select distinct m_kw.lead_id, lower(word) as keyword
          from messages m_kw
          cross join lateral unnest(regexp_split_to_array(lower(m_kw.body), E'\\\\s+')) as word
          where m_kw.brokerage_id = ${brokerageId}
            and m_kw.direction = 'inbound'
            and m_kw.created_at >= now() - interval '30 days'
            and length(word) > 3
            and word in ('pre-approved','preapproved','pre-approval','preapproval','mortgage','cash','urgent','asap','relocating','relocation','investment','investor','first-time','downsizing','upsizing','refinance')
        ) kw
        inner join ${leads} l on l.id = kw.lead_id
        where ${visibleLeadSubqueryFilter}
        group by kw.keyword
        order by lead_count desc
        limit 10
      `),
    ]);

    const visibleAgentsList = agentsList.filter(isBrokerVisibleAgent);
    const agentMap = new Map(visibleAgentsList.map((a: any) => [a.id, a.name ?? a.email]));
    const activeAgents = visibleAgentsList.filter((a: any) => a.isActive).length;

    const stats = statsResult[0] ?? { new_leads_today: 0, needs_attention: 0, qualified_today: 0 };

    const needsAttention: OverviewNeedsAttentionItem[] = needsAttentionRows.map((r: any) => {
      const ownershipChangedAt = r.ownershipChangedAt?.toISOString?.() ?? null;
      const agentFirstReplyAt = r.agentFirstReplyAt?.toISOString?.() ?? null;
      const isSilentAgent =
        r.ownershipState === "human_owned" &&
        !agentFirstReplyAt &&
        ownershipChangedAt &&
        (Date.now() - new Date(ownershipChangedAt).getTime()) > 30 * 60 * 1000;
      return {
        id: r.id,
        name: r.name ?? "Unknown",
        reason: isSilentAgent ? "agent_silent" : deriveReason(r.needsActionReason, r.aiSummary),
        timeSinceActivity: timeSince(new Date(r.lastContactAt ?? r.createdAt)),
        priority: derivePriority(r.aiScore),
        ownershipState: r.ownershipState ?? null,
        agentFirstReplyAt,
        ownershipChangedAt,
      };
    });

    const recentQualified: OverviewQualifiedItem[] = recentQualifiedRows.map((r: any) => ({
      id: r.id,
      name: r.name ?? "Unknown",
      priority: derivePriority(r.aiScore),
      agentName: r.assignedAgentId ? (agentMap.get(r.assignedAgentId) ?? null) : null,
      qualifiedTime: r.updatedAt?.toISOString?.() ?? new Date().toISOString(),
      score: r.aiScore ?? null,
      ownershipState: r.ownershipState ?? null,
    }));

    const avgQualify = avgQualifyResult[0]?.avg_seconds ?? null;

    const lastInbound = lastInboundResult[0]?.last_inbound ?? null;
    const lastOutbound = lastOutboundResult[0]?.last_outbound ?? null;
    const failedCount = smsQueueFailedResult[0]?.count ?? 0;
    const queuedCount = smsQueuePendingResult[0]?.count ?? 0;
    const totalSends24h = totalSends24hResult[0]?.count ?? 0;
    const hasNumber = !!brokerage.twilioFromNumber;
    const messagingDetail = deriveMessagingStatusDetail(lastOutbound, failedCount, totalSends24h, brokerage.messagingPaused ?? false, hasNumber);
    const messagingStatus = messagingDetail.status;

    const recentImports: RecentImportItem[] = recentImportsResult.map((r: any) => ({
      id: r.id,
      source: r.source ?? null,
      status: r.status,
      phone: r.phone ?? null,
      errorMessage: r.errorMessage ?? null,
      receivedAt: r.receivedAt?.toISOString?.() ?? new Date().toISOString(),
    }));

    const failedNotifications: FailedNotificationItem[] = failedNotificationsResult.map((r: any) => ({
      id: r.id,
      channel: r.channel,
      status: r.status,
      errorMessage: r.errorMessage ?? null,
      sentAt: r.sentAt?.toISOString?.() ?? new Date().toISOString(),
      leadName: r.leadName ?? null,
      recipientName: r.recipientName ?? null,
      failureCount: r.failureCount ?? 1,
      subject: r.subject ?? null,
      body: r.body ?? null,
    }));

    const routingActivity: RoutingActivityItem[] = routingActivityResult.map((r: any) => ({
      id: r.id,
      leadName: r.leadName ?? null,
      agentName: r.agentName ?? null,
      assignedAt: r.assignedAt?.toISOString?.() ?? null,
      autoAssigned: r.autoAssigned ?? null,
      routingMode: brokerage.routingMode ?? null,
    }));

    // Union both failure sources: (a) sms_queue rows that exhausted retries
    // (immediate-send exceptions) and (b) messages Twilio ACCEPTED but the
    // carrier later failed (status-callback deliveryStatus). Source (b) was
    // previously invisible in this bucket — accepted-then-bounced texts never
    // touch sms_queue.
    const carrierFailedRows = await db
      .select({
        id: messages.id,
        toNumber: messages.toNumber,
        body: messages.body,
        deliveryStatus: messages.deliveryStatus,
        deliveryError: messages.deliveryError,
        createdAt: messages.createdAt,
        leadName: leads.name,
      })
      .from(messages)
      .leftJoin(leads, eq(messages.leadId, leads.id))
      .where(
        and(
          eq(messages.brokerageId, brokerageId),
          eq(messages.direction, "outbound"),
          sql`${messages.deliveryStatus} in ('failed','undelivered')`,
          gte(messages.createdAt, new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)),
          sql`(${messages.leadId} is null or ${messages.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter}))`,
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(10);

    const smsDeliveryIssues: SmsDeliveryIssueItem[] = [
      ...smsDeliveryIssuesResult.map((r: any) => ({
        id: r.id,
        toNumber: r.toNumber,
        body: (r.body ?? "").substring(0, 100),
        status: r.status,
        errorMessage: r.errorMessage ?? null,
        createdAt: r.createdAt?.toISOString?.() ?? new Date().toISOString(),
        leadName: r.leadName ?? null,
      })),
      ...carrierFailedRows.map((r) => ({
        id: r.id,
        toNumber: r.toNumber ?? "",
        body: (r.body ?? "").substring(0, 100),
        status: r.deliveryStatus ?? "failed",
        errorMessage: r.deliveryError ?? null,
        createdAt: r.createdAt?.toISOString?.() ?? new Date().toISOString(),
        leadName: r.leadName ?? null,
      })),
    ]
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 10);

    const failedNotifications24h = failedNotificationsCountResult[0]?.count ?? 0;

    const crmConn = crmConnectionResult[0] ?? null;
    const crmHasError = crmConn?.lastError ? 1 : 0;
    const failedNotificationsCount = failedNotificationsDetailResult[0]?.count ?? 0;

    const unassignedQualifiedCount = unassignedQualifiedResult[0]?.count ?? 0;
    const routingHealthy = unassignedQualifiedCount === 0 && !(brokerage.routingPaused ?? false);

    const actionQueue: ActionQueueItem[] = actionQueueRows.map((r: any) => {
      let type = "needs_attention";
      let detail = "Needs review";

      if (r.status === "qualified" && !r.assignedAgentId) {
        type = "unassigned_qualified";
        detail = "Qualified lead waiting for assignment";
      } else if ((r.ownershipState === "human_owned" || r.conversationState === "handed_off") && r.updatedAt && (Date.now() - new Date(r.updatedAt).getTime()) > 15 * 60 * 1000) {
        type = "handoff_waiting";
        detail = r.ownershipState === "human_owned" ? "Human-owned lead waiting too long for response" : "Handoff waiting too long for response";
      } else if (r.status === "contacted" || r.status === "new") {
        const age = r.updatedAt ? (Date.now() - new Date(r.updatedAt).getTime()) / 86400000 : 0;
        if (age > (brokerage.reEngagementDays ?? 14)) {
          type = "stale_lead";
          detail = "Stale lead eligible for reactivation";
        }
      } else if (r.status === "needs_action") {
        type = "needs_attention";
        detail = deriveReason(r.needsActionReason, null);
      }

      return {
        id: r.id,
        name: r.name ?? "Unknown",
        type,
        detail,
        timeSinceActivity: timeSince(new Date(r.lastContactAt ?? r.updatedAt ?? r.createdAt)),
        priority: derivePriority(r.aiScore),
      };
    });

    if (failedNotificationsCount > 0) {
      actionQueue.push({
        id: "system-failed-notifications",
        name: `${failedNotificationsCount} failed notification${failedNotificationsCount !== 1 ? "s" : ""}`,
        type: "failed_notification",
        detail: "Notification delivery failed in the last 24 hours",
        timeSinceActivity: "24h",
        priority: "hot",
      });
    }

    if (crmHasError > 0) {
      actionQueue.push({
        id: "system-failed-crm-sync",
        name: `CRM sync error`,
        type: "failed_crm_sync",
        detail: `${(crmConn as any)?.provider ?? "CRM"} sync encountered an error`,
        timeSinceActivity: (crmConn as any)?.lastSyncAt ? timeSince(new Date((crmConn as any).lastSyncAt)) : "\u2014",
        priority: "warm",
      });
    }

    if (failedCount > 0) {
      actionQueue.push({
        id: "system-failed-sends",
        name: `${failedCount} failed message${failedCount !== 1 ? "s" : ""}`,
        type: "failed_send",
        detail: "Message delivery failed in the last 24 hours",
        timeSinceActivity: "24h",
        priority: "hot",
      });
    }

    actionQueue.sort((a, b) => {
      const typeOrder: Record<string, number> = {
        unassigned_qualified: 0,
        handoff_waiting: 1,
        failed_notification: 2,
        failed_send: 2,
        failed_crm_sync: 2,
        needs_attention: 3,
        stale_lead: 4,
      };
      const priorityOrder: Record<string, number> = { hot: 0, warm: 1, cold: 2 };
      const typeDiff = (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9);
      if (typeDiff !== 0) return typeDiff;
      return (priorityOrder[a.priority] ?? 9) - (priorityOrder[b.priority] ?? 9);
    });

    const { agentTasks: agentTasksTable, inArray } = await Promise.all([
      import("@/lib/db/schema"),
      import("drizzle-orm"),
    ]).then(([schema, orm]) => ({ agentTasks: schema.agentTasks, inArray: orm.inArray }));

    const sevenDaysAgo = new Date(Date.now() - 7 * 86400000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const tomorrowStart = new Date(todayStart.getTime() + 86400000);

    const [
      committedLeadsRows,
      taskSummaryResult,
      hotLeadsTodayRows,
      appointmentsBookedThisMonthResult,
      teamWeeklyPerf,
      canonicalBucketsResult,
    ] = await Promise.all([
      db
        .select({
          id: leads.id,
          name: leads.name,
          status: leads.status,
          isTest: leads.isTest,
          assignedAgentId: leads.assignedAgentId,
          metadata: leads.metadata,
          aiScore: leads.aiScore,
          updatedAt: leads.updatedAt,
          conversationState: leads.conversationState,
          ownershipState: leads.ownershipState,
          riskLevel: leads.riskLevel,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`(
              ${leads.status} IN ('committed', 'appointment')
              OR ${leads.conversationState} = 'committed'
              OR (${leads.metadata}->>'committedAt') IS NOT NULL
              OR ${leads.appointmentBookedAt} IS NOT NULL
            )`,
            sql`${leads.status} NOT IN ('dead', 'lost', 'converted', 'closed', 'do_not_contact')`,
            sql`(${leads.optedOut} IS NOT TRUE)`,
          )
        )
        .orderBy(
          sql`case when ${leads.riskLevel} = 'critical' then 0 when ${leads.riskLevel} = 'high' then 1 when ${leads.riskLevel} = 'medium' then 2 else 3 end`,
          desc(leads.updatedAt)
        )
        .limit(20),

      db
        .select({
          pending: sql<number>`count(*) filter (where ${agentTasksTable.status} = 'pending')::int`,
          overdue: sql<number>`count(*) filter (where ${agentTasksTable.status} = 'overdue')::int`,
          completed: sql<number>`count(*) filter (where ${agentTasksTable.status} = 'completed')::int`,
          canceled: sql<number>`count(*) filter (where ${agentTasksTable.status} = 'canceled')::int`,
          no_show: sql<number>`count(*) filter (where ${agentTasksTable.status} = 'no_show')::int`,
          total: sql<number>`count(*)::int`,
        })
        .from(agentTasksTable)
        .where(
          and(
            eq(agentTasksTable.brokerageId, brokerageId),
            sql`${agentTasksTable.leadId} in (select l.id from leads l where l.brokerage_id = ${brokerageId} and ${visibleLeadSubqueryFilter})`,
          ),
        ),

      db
        .select({
          id: leads.id,
          name: leads.name,
          isTest: leads.isTest,
          aiScore: leads.aiScore,
          source: leads.source,
          createdAt: leads.createdAt,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            gte(leads.createdAt, todayStart),
            sql`${leads.status} in ('new','contacted','needs_action')`,
            sql`(${leads.agentReplyCount} is null or ${leads.agentReplyCount} = 0)`,
            sql`${leads.agentFirstReplyAt} is null`,
          )
        )
        .orderBy(desc(leads.aiScore), desc(leads.createdAt))
        .limit(5),

      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`${leads.appointmentBookedAt} >= ${monthStart}`,
          )
        ),

      db
        .select({
          agentId: leads.assignedAgentId,
          qualifiedThisWeek: sql<number>`count(*) filter (where ${leads.status} in ('qualified','assigned','converted','committed') and ${leads.updatedAt} >= ${sevenDaysAgo})::int`,
          activityThisWeek: sql<number>`count(*) filter (where ${leads.updatedAt} >= ${sevenDaysAgo})::int`,
        })
        .from(leads)
        .where(
          and(
            visibleLeadScope,
            sql`${leads.assignedAgentId} is not null`,
          )
        )
        .groupBy(leads.assignedAgentId),

      // canonical_buckets: SQL predicates mirror getCanonicalLeadState precedence.
      // Reference JS predicate: src/lib/leads/committed-lead-filter.ts (classifyLeadBucket).
      // Parity test: src/__tests__/dashboard-committed-lead-query.test.ts § canonical_buckets parity.
      db
        .select({
          new_count: sql<number>`count(*) filter (where
            (${leads.optedOut} is not true)
            and ${leads.status} not in ('dead','lost','do_not_contact','converted','closed','human_review','committed','qualified','assigned','needs_action','qualifying','contacted','appointment','handed_off')
            and (${leads.conversationState} is null or ${leads.conversationState} not in ('awaiting_commitment','commitment_pending','committed','ai_conversing','active','contacted'))
          )::int`,
          ai_working: sql<number>`count(*) filter (where
            (${leads.optedOut} is not true)
            and ${leads.status} not in ('dead','lost','do_not_contact','converted','closed','human_review','committed')
            and (${leads.conversationState} is null or ${leads.conversationState} not in ('awaiting_commitment','commitment_pending','committed'))
            and (
              ${leads.status} in ('qualifying','contacted')
              or ${leads.conversationState} in ('ai_conversing','active','contacted')
            )
          )::int`,
          awaiting_commitment: sql<number>`count(*) filter (where
            (${leads.optedOut} is not true)
            and ${leads.status} not in ('dead','lost','do_not_contact','converted','closed','human_review','committed')
            and ${leads.conversationState} in ('awaiting_commitment','commitment_pending')
          )::int`,
          committed_assigned: sql<number>`count(*) filter (where
            (${leads.optedOut} is not true)
            and ${leads.status} not in ('dead','lost','do_not_contact','converted','closed','human_review')
            and (
              ${leads.status} in ('committed','appointment')
              or ${leads.conversationState} = 'committed'
              or (${leads.metadata}->>'committedAt') is not null
              or ${leads.appointmentBookedAt} is not null
            )
            and ${leads.assignedAgentId} is not null
            and (${leads.ownershipState} is null or ${leads.ownershipState} != 'human_owned')
          )::int`,
          committed_unassigned: sql<number>`count(*) filter (where
            (${leads.optedOut} is not true)
            and ${leads.status} not in ('dead','lost','do_not_contact','converted','closed','human_review')
            and (
              ${leads.status} in ('committed','appointment')
              or ${leads.conversationState} = 'committed'
              or (${leads.metadata}->>'committedAt') is not null
              or ${leads.appointmentBookedAt} is not null
            )
            and ${leads.assignedAgentId} is null
          )::int`,
          needs_human_review: sql<number>`count(*) filter (where
            (${leads.optedOut} is not true)
            and (${leads.status} = 'human_review' or (${leads.metadata}->>'humanReviewRequired')::boolean = true)
          )::int`,
          messaging_issues: sql<number>`count(*) filter (where
            ${leads.optedOut} = true
            or ${leads.status} in ('do_not_contact','dead','lost')
          )::int`,
        })
        .from(leads)
        .where(visibleLeadScope),
    ]);

    const committedLeadIds = committedLeadsRows.map((r) => r.id);
    type CommittedTaskRow = { id: string; status: string; taskType: string | null; deadline: Date | null; escalated: boolean | null; outcomeType: string | null; leadId: string };
    let tasksByLeadId = new Map<string, CommittedTaskRow>();
    if (committedLeadIds.length > 0) {
      try {
        const tasks = await db
          .select({
            id: agentTasksTable.id,
            status: agentTasksTable.status,
            taskType: agentTasksTable.taskType,
            deadline: agentTasksTable.deadline,
            escalated: agentTasksTable.escalated,
            outcomeType: agentTasksTable.outcomeType,
            leadId: agentTasksTable.leadId,
          })
          .from(agentTasksTable)
          .where(
            and(
              eq(agentTasksTable.brokerageId, brokerageId),
              inArray(agentTasksTable.leadId, committedLeadIds),
            )
          )
          .orderBy(desc(agentTasksTable.createdAt));
        for (const t of tasks) {
          if (!tasksByLeadId.has(t.leadId)) {
            tasksByLeadId.set(t.leadId, t);
          }
        }
      } catch (taskErr) {
        console.warn("[overview] Failed to fetch agent tasks:", taskErr);
      }
    }

    const { getCanonicalLeadState } = await import("@/lib/leads/canonical-state");
    type LeadCanonicalState = import("@/lib/leads/canonical-state").LeadCanonicalState;
    const nowMs = Date.now();
    const urgentCommitted: Array<{
      id: string;
      name: string;
      isTest: boolean;
      phone: string;
      commitmentDetail: string | null;
      agentName: string | null;
      reason: string;
      state: "COMMITTED_UNASSIGNED" | "AGENT_WORKING";
      canonicalState: LeadCanonicalState;
      deadline: string | null;
      minutesPastDeadline: number | null;
      taskId: string | null;
      escalated: boolean;
    }> = [];

    for (const r of committedLeadsRows) {
      const meta = (r.metadata ?? {}) as Record<string, unknown>;
      const task = tasksByLeadId.get(r.id);
      const isUnassigned = !r.assignedAgentId;
      const isOverdueTask = task?.status === "overdue" || (task?.deadline && task.deadline.getTime() < nowMs);
      const isEscalated = !!task?.escalated;

      // An assigned commitment is already an accountability issue once its
      // deadline passes. Escalation is an additional signal, not a prerequisite
      // for showing the broker that follow-up is overdue.
      if (!isUnassigned && !isOverdueTask) continue;

      const minutesPast = task?.deadline
        ? Math.max(0, Math.floor((nowMs - task.deadline.getTime()) / 60000))
        : null;

      const canonical = getCanonicalLeadState(
        {
          status: r.status ?? null,
          conversationState: r.conversationState ?? null,
          ownershipState: r.ownershipState ?? null,
          assignedAgentId: r.assignedAgentId ?? null,
          metadata: meta,
          optedOut: false,
          consentStatus: null,
        },
        { hasActiveCommitmentTask: !!task },
      );

      urgentCommitted.push({
        id: r.id,
        name: r.name ?? "Unknown",
        isTest: r.isTest ?? false,
        phone: "",
        commitmentDetail: (meta.commitmentDetail as string | undefined) ?? null,
        agentName: r.assignedAgentId ? (agentMap.get(r.assignedAgentId) ?? null) : null,
        reason: isUnassigned
          ? "no_assigned_agent"
          : "committed_callback_overdue",
        state: isUnassigned ? "COMMITTED_UNASSIGNED" : "AGENT_WORKING",
        canonicalState: canonical,
        deadline: task?.deadline?.toISOString?.() ?? null,
        minutesPastDeadline: minutesPast,
        taskId: task?.id ?? null,
        escalated: isEscalated,
      });
    }

    urgentCommitted.sort((a, b) => {
      if (a.state !== b.state) return a.state === "COMMITTED_UNASSIGNED" ? -1 : 1;
      return (b.minutesPastDeadline ?? 0) - (a.minutesPastDeadline ?? 0);
    });

    const committedLeads = committedLeadsRows.map((r) => {
      const meta = (r.metadata ?? {}) as Record<string, unknown>;
      const task = tasksByLeadId.get(r.id);
      return {
        id: r.id,
        name: r.name ?? "Unknown",
        isTest: r.isTest ?? false,
        agentName: r.assignedAgentId ? (agentMap.get(r.assignedAgentId) ?? null) : null,
        commitmentDetail: (meta.commitmentDetail as string | undefined) ?? "Next step secured",
        area: (meta.area as string | undefined) ?? null,
        budget: (meta.budget as string | undefined) ?? null,
        timeline: (meta.timeline as string | undefined) ?? null,
        priority: derivePriority(r.aiScore),
        committedAt: r.updatedAt?.toISOString?.() ?? new Date().toISOString(),
        taskId: task?.id ?? null,
        taskType: task?.taskType ?? null,
        taskStatus: task?.status ?? null,
        deadline: task?.deadline?.toISOString?.() ?? null,
        escalated: task?.escalated ?? false,
        conversationState: r.conversationState ?? null,
        ownershipState: r.ownershipState ?? null,
        outcomeType: task?.outcomeType ?? null,
        reassignmentNote: (meta.reassignmentNote as string | undefined) ?? null,
      };
    });

    const hotLeadsToday: HotLeadTodayItem[] = hotLeadsTodayRows.map((r: any) => ({
      id: r.id,
      name: r.name ?? "Unknown",
      isTest: r.isTest ?? false,
      aiScore: r.aiScore ?? null,
      source: r.source ?? null,
      createdAt: r.createdAt?.toISOString?.() ?? new Date().toISOString(),
      priority: derivePriority(r.aiScore ?? null),
    }));

    const appointmentsToday: AppointmentTodayItem[] = committedLeads
      .filter((cl) => {
        if (!cl.deadline) return false;
        const d = new Date(cl.deadline);
        return d >= todayStart && d < tomorrowStart;
      })
      .sort((a, b) => new Date(a.deadline!).getTime() - new Date(b.deadline!).getTime())
      .map((cl) => ({
        id: cl.id,
        name: cl.name,
        agentName: cl.agentName,
        deadline: cl.deadline!,
        commitmentDetail: cl.commitmentDetail,
        taskStatus: cl.taskStatus,
      }));

    const appointmentsBookedThisMonth = appointmentsBookedThisMonthResult[0]?.count ?? 0;
    const roiAvgCommission = 9000;
    const roiCloseRate = 0.30;
    const roiThisMonth: RoiThisMonthData = {
      appointments_booked: appointmentsBookedThisMonth,
      avg_commission: roiAvgCommission,
      close_rate: roiCloseRate,
      estimated_value: Math.round(appointmentsBookedThisMonth * roiAvgCommission * roiCloseRate),
    };

    void teamWeeklyPerf;
    let topAgent: TeamPerformanceData["topAgent"] = null;
    const zeroActivityAgents: TeamPerformanceData["zeroActivityAgents"] = [];
    try {
      const teamPerf = await getAgentTeamPerformance(brokerageId, {
        windowDays: 7,
        darkAfterDays: 7,
      });
      for (const row of teamPerf.agents) {
        if (!row.isActive) continue;
        const displayName = row.name ?? row.email ?? "Unnamed";
        if (
          row.committedInWindow > 0 &&
          (!topAgent || row.committedInWindow > topAgent.qualifiedThisWeek)
        ) {
          topAgent = { id: row.agentId, name: displayName, qualifiedThisWeek: row.committedInWindow };
        }
        const noActivity =
          row.lastActiveAt == null ||
          (row.daysSinceLastActive != null && row.daysSinceLastActive >= 7);
        if (noActivity) {
          zeroActivityAgents.push({ id: row.agentId, name: displayName });
        }
      }
    } catch (perfErr) {
      console.warn("[overview] team performance fetch failed:", perfErr);
    }
    const teamPerformance: TeamPerformanceData = {
      topAgent,
      zeroActivityAgents,
      inactiveDays: 7,
    };

    const a2pApproved = !!brokerage.twilioMessagingServiceSid;

    const teamAgents = visibleAgentsList.map((a: any) => ({
      id: a.id,
      name: a.name ?? a.email ?? "Unnamed",
      role: a.role ?? "agent",
      active: !!a.isActive,
    }));
    const configuredSeatCount = (brokerage as any).agentCount ?? visibleAgentsList.length;

    const rescueRow = rescueStatsResult[0] ?? { totalRescued: 0, reactivated: 0, rescueSent: 0, noResponse: 0, totalStale: 0 };
    const pipelineValueRescued = Math.round((rescueRow.reactivated ?? 0) * roiAvgCommission * roiCloseRate);

    const payload: OverviewPayload = {
      stats: {
        new_leads_today: stats.new_leads_today ?? 0,
        needs_attention: stats.needs_attention ?? 0,
        qualified_today: stats.qualified_today ?? 0,
        qualified_this_month: qualifiedThisMonthResult[0]?.count ?? 0,
        appointments_today: appointmentsToday.length,
        pipeline_value_rescued: pipelineValueRescued,
        avg_time_to_qualify_seconds: avgQualify,
        contacted_today: (contactedTodayResult[0] as any)?.count ?? 0,
        handoffs_today: (handoffsTodayResult[0] as any)?.count ?? 0,
        awaiting_human_followup: (awaitingHumanResult[0] as any)?.count ?? 0,
        stale_leads: (staleLeadsResult[0] as any)?.count ?? 0,
        booked_count: (bookedResult[0] as any)?.count ?? 0,
      },
      needs_attention: needsAttention,
      recent_qualified: recentQualified,
      action_queue: actionQueue.slice(0, 15),
      health: {
        routing: {
          mode: brokerage.routingMode ?? "round-robin",
          active_agents: activeAgents,
          unassigned_qualified: unassignedQualifiedCount,
          last_route_event: lastRouteEventResult[0]?.last_event ?? null,
          healthy: routingHealthy,
        },
        messaging: {
          status: messagingStatus,
          label: messagingDetail.label,
          level: messagingDetail.level,
          last_inbound: lastInbound,
          last_outbound: lastOutbound,
          failedCount,
          queuedCount,
          smsNumber: brokerage.twilioFromNumber ?? null,
        },
        phone: {
          connected: !!brokerage.twilioFromNumber,
          number: brokerage.twilioFromNumber ?? null,
        },
        crm: {
          connected: (crmConn as any)?.status === "connected",
          provider: (crmConn as any)?.provider ?? null,
          lastSyncAt: (crmConn as any)?.lastSyncAt?.toISOString?.() ?? null,
          failedSyncs: crmHasError,
        },
        lastLeadReceived: (lastLeadReceivedResult[0] as any)?.last_received ?? null,
        lastOutboundMessage: lastOutbound,
        failedSends: failedCount,
        failedNotifications: failedNotificationsCount,
        registrationStatus: brokerage.twilioFromNumber ? "registered" : "not_registered",
        registrationLabel: deriveRegistrationLabel(hasNumber, brokerage.numberProvisionedAt ?? null, totalSends24h > 0),
      },
      plan: {
        tier: brokerage.plan ?? "pro",
      },
      escalation_pending: escalationPendingResult[0]?.count ?? 0,
      escalation_minutes: brokerage.escalationMinutes ?? null,
      ops: {
        failed_notifications_24h: failedNotifications24h,
        sms_issues_24h: failedCount,
        recent_imports: recentImports,
        failed_notifications: failedNotifications,
        routing_activity: routingActivity,
        sms_delivery_issues: smsDeliveryIssues,
      },
      rescue: {
        totalRescued: rescueRow.totalRescued,
        reactivated: rescueRow.reactivated,
        rescueSent: rescueRow.rescueSent,
        noResponse: rescueRow.noResponse,
        reactivationRate: rescueRow.totalRescued > 0 ? Math.round((rescueRow.reactivated / rescueRow.totalRescued) * 100) : 0,
        totalStale: rescueRow.totalStale,
        pipelineValueStale: Math.round((rescueRow.totalStale ?? 0) * roiAvgCommission * roiCloseRate),
      },
      hot_leads_today: hotLeadsToday,
      appointments_today: appointmentsToday,
      team_performance: teamPerformance,
      roi_this_month: roiThisMonth,
      a2p_approved: a2pApproved,
      pipeline_value: (() => {
        const qualifiedCount = qualifiedThisMonthResult[0]?.count ?? 0;
        const closeRate = 0.02;
        const avgCommission = 8000;
        return {
          qualified_leads_this_month: qualifiedCount,
          estimated_close_rate: closeRate,
          avg_commission: avgCommission,
          estimated_value: Math.round(qualifiedCount * closeRate * avgCommission),
        };
      })(),
      time_saved: (() => {
        const aiMsgCount = aiMessagesThisMonthResult[0]?.count ?? 0;
        const minutesPerMessage = 2;
        return {
          ai_messages_this_month: aiMsgCount,
          minutes_per_message: minutesPerMessage,
          total_minutes_saved: aiMsgCount * minutesPerMessage,
        };
      })(),
      adoption_score: (() => {
        const adoption = adoptionResult[0] ?? { total_qualified: 0, claimed: 0 };
        const claimRate = adoption.total_qualified > 0 ? Math.round((adoption.claimed / adoption.total_qualified) * 100) : 0;
        const avgResp = avgResponseResult[0]?.avg_minutes ?? null;
        return {
          claim_rate: claimRate,
          avg_response_minutes: avgResp,
        };
      })(),
      conversation_insights: buildConversationInsights(
        leadSourcesResult,
        convLengthResult,
        peakHoursResult,
        keywordResult.rows,
      ),
      urgent_committed: urgentCommitted,
      committed_leads: committedLeads,
      canonical_buckets: {
        new: canonicalBucketsResult[0]?.new_count ?? 0,
        ai_working: canonicalBucketsResult[0]?.ai_working ?? 0,
        awaiting_commitment: canonicalBucketsResult[0]?.awaiting_commitment ?? 0,
        committed_assigned: canonicalBucketsResult[0]?.committed_assigned ?? 0,
        committed_unassigned: canonicalBucketsResult[0]?.committed_unassigned ?? 0,
        agent_followup_overdue: urgentCommitted.filter((u) => u.state === "AGENT_WORKING").length,
        needs_human_review: canonicalBucketsResult[0]?.needs_human_review ?? 0,
        messaging_issues: canonicalBucketsResult[0]?.messaging_issues ?? 0,
      },
      task_summary: taskSummaryResult[0] ?? { pending: 0, overdue: 0, completed: 0, canceled: 0, no_show: 0, total: 0 },
      team: {
        agent_count: configuredSeatCount,
        agents: teamAgents,
      },
    };

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "private, max-age=10, stale-while-revalidate=5",
      },
    });
  } catch (err) {
    console.error("[overview]", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
