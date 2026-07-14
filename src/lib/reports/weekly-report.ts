import { db } from "@/lib/db";
import { brokerages, leads, getEffectivePolicy, type BrokeragePolicy } from "@/lib/db/schema";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { getCanonicalLeadState } from "@/lib/leads/canonical-state";
import {
  bucketLeadsByCanonicalState,
  estimatePipelineDollars,
  resolveWeekBounds,
} from "./weekly-metrics";
import { computeFollowUpSla } from "./weekly-metrics";

export interface OverdueTaskListItem {
  taskId: string;
  leadId: string;
  leadName: string | null;
  agentName: string | null;
  deadline: string;
  hoursOverdue: number;
}

export interface RescuedLeadListItem {
  leadId: string;
  leadName: string | null;
  source: string | null;
  reactivatedAt: string;
}

export interface AgentLeaderboardRow {
  agentId: string;
  name: string;
  assigned: number;
  qualified: number;
  committed: number;
  rescued: number;
  followUpSlaPct: number;
  followUpSlaMet: number;
  followUpSlaTotal: number;
  lastActionAt: string | null;
  avgResponseSeconds: number;
}

export interface WeeklyReportData {
  brokerageId: string;
  brokerageName: string;

  /** Start of the reporting window (inclusive). */
  weekStart: string;
  /** End of the reporting window (exclusive). */
  weekEnd: string;
  /** When the report was generated. */
  generatedAt: string;

  // ---- Backwards-compat fields used by the existing analytics page ----
  periodStart: string;
  periodEnd: string;
  totalLeads: number;
  totalLeadsPrior: number;
  qualifiedLeads: number;
  qualifiedLeadsPrior: number;
  qualifiedPct: number;
  assignedLeads: number;
  convertedLeads: number;
  convertedLeadsPrior: number;
  deadLeads: number;
  deadLeadsPrior: number;
  deadReasons: { reason: string; count: number }[];
  avgQualificationMinutes: number;
  medianResponseSeconds: number;
  escalationCount: number;
  topSourceByVolume: { source: string; count: number } | null;
  topSourceByQualRate: { source: string; rate: number; count: number; qualified: number } | null;
  sourceBreakdown: { source: string; count: number; qualified: number; qualRate: number }[];
  topAgent: { name: string; assignedLeads: number; qualifiedLeads: number; avgResponseMinutes: number } | null;
  agentStats: { name: string; assignedLeads: number; qualifiedLeads: number; avgResponseMinutes: number }[];
  aiInsight: string;
  appointmentCount: number;
  handoffCount: number;
  avgHandoffResponseMinutes: number;
  influencedPipeline: number;
  rescueStats: {
    rescued: number;
    reactivated: number;
    reactivationRate: number;
  };

  // ---- New canonical-metric fields (Task #97) ----
  /** Leads created in the window (== totalLeads, exposed under the new name). */
  leadsReceived: number;
  /** Leads where the AI sent at least one outbound message. */
  contacted: number;
  /** Leads where the lead replied at least once. */
  replied: number;
  /** Leads in canonical QUALIFIED state (NOT yet committed). Disjoint from `committed`. */
  qualified: number;
  /** Leads in canonical COMMITTED_* / COMPLETED / AGENT_WORKING state by the end of the window. */
  committed: number;
  /** Leads with any assigned agent at any point in the window. */
  assigned: number;
  /** Average and median first-AI-response time across the window's leads. */
  firstResponseTimeAvgSec: number;
  firstResponseTimeMedianSec: number;
  /** Brokerage-wide agent follow-up SLA met / total / pct. */
  agentFollowUpSlaMet: { met: number; total: number; pct: number };
  /** Overdue agent_tasks at the moment the report is generated. */
  overdueTasks: { count: number; items: OverdueTaskListItem[] };
  /** Leads reactivated by the rescue system this week. */
  rescuedLeads: { count: number; items: RescuedLeadListItem[] };
  /** Estimated pipeline dollars for committed leads in the window. */
  estimatedPipeline: { dollars: number; leadCount: number; heuristic: string };
  /** Per-agent leaderboard. */
  agentLeaderboard: AgentLeaderboardRow[];
  /** Echo of effective brokerage policy slice used for the SLA calc. */
  policyMeta: { callbackSlaMins: number };
}

export async function getWeeklyReportData(
  brokerageId: string,
  weeksAgo: number = 0,
  nowOverride?: Date,
): Promise<WeeklyReportData> {
  const now = nowOverride ?? new Date();
  const { weekStart: periodStart, weekEnd: periodEnd } = resolveWeekBounds(now, weeksAgo);
  const priorStart = new Date(periodStart.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  const brokerageName = brokerage?.name ?? "Your Brokerage";
  const policy: BrokeragePolicy = getEffectivePolicy(brokerage ?? { policy: null });
  const slaSeconds = policy.callbackSlaMins * 60;

  // Load the window's leads with the fields the canonical-state classifier
  // needs. Doing this in JS (rather than encoding the full precedence in SQL)
  // lets us reuse the single source of truth in `getCanonicalLeadState`.
  // Volume is bounded — one week of leads per brokerage.
  const windowLeadRows = await db
    .select({
      id: leads.id,
      status: leads.status,
      conversationState: leads.conversationState,
      ownershipState: leads.ownershipState,
      assignedAgentId: leads.assignedAgentId,
      optedOut: leads.optedOut,
      consentStatus: leads.consentStatus,
      nbaAction: leads.nbaAction,
      metadata: leads.metadata,
      appointmentBookedAt: leads.appointmentBookedAt,
      budget: leads.budget,
    })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        gte(leads.createdAt, periodStart),
        lt(leads.createdAt, periodEnd),
      ),
    );

  // Canonical-state buckets — disjoint by precedence in `getCanonicalLeadState`.
  const canonicalBuckets = bucketLeadsByCanonicalState(windowLeadRows);
  const committedLeadsForPipeline = windowLeadRows.filter((l) => {
    const state = getCanonicalLeadState(l);
    return (
      state === "COMMITTED_ASSIGNED" ||
      state === "COMMITTED_UNASSIGNED" ||
      state === "AGENT_WORKING" ||
      state === "COMPLETED"
    );
  });

  const result = await db.execute(sql`
    WITH current_leads AS (
      SELECT * FROM leads
      WHERE brokerage_id = ${brokerageId}
        AND created_at >= ${periodStart}
        AND created_at < ${periodEnd}
    ),
    prior_leads AS (
      SELECT * FROM leads
      WHERE brokerage_id = ${brokerageId}
        AND created_at >= ${priorStart}
        AND created_at < ${periodStart}
    ),
    committed_leads AS (
      SELECT * FROM current_leads
      WHERE status IN ('committed', 'appointment', 'converted')
         OR conversation_state = 'committed'
         OR appointment_booked_at IS NOT NULL
         OR (metadata->>'committedAt') IS NOT NULL
    ),
    current_kpis AS (
      SELECT
        COUNT(*)::int AS total_leads,
        COUNT(*) FILTER (WHERE status IN ('qualified', 'assigned', 'committed', 'converted'))::int AS qualified_leads,
        COUNT(*) FILTER (WHERE status = 'assigned')::int AS assigned_leads,
        COUNT(*) FILTER (WHERE assigned_agent_id IS NOT NULL)::int AS assigned_any,
        COUNT(*) FILTER (WHERE status = 'converted')::int AS converted_leads,
        COUNT(*) FILTER (WHERE status = 'dead')::int AS dead_leads,
        COUNT(*) FILTER (WHERE (metadata->>'escalatedAt') IS NOT NULL)::int AS escalation_count,
        COUNT(*) FILTER (WHERE appointment_booked_at IS NOT NULL)::int AS appointment_count,
        COUNT(*) FILTER (WHERE conversation_state = 'handed_off' OR ownership_state = 'human_owned')::int AS handoff_count,
        COUNT(*) FILTER (WHERE status IN ('qualified', 'assigned', 'committed', 'converted') AND (appointment_booked_at IS NOT NULL OR status = 'converted'))::int AS influenced_pipeline,
        COUNT(*) FILTER (WHERE rescue_status IN ('rescue_sent', 'reactivated', 'no_response'))::int AS rescue_total,
        COUNT(*) FILTER (WHERE rescue_status = 'reactivated')::int AS rescue_reactivated
      FROM current_leads
    ),
    prior_kpis AS (
      SELECT
        COUNT(*)::int AS total_leads,
        COUNT(*) FILTER (WHERE status IN ('qualified', 'assigned', 'committed', 'converted'))::int AS qualified_leads,
        COUNT(*) FILTER (WHERE status = 'converted')::int AS converted_leads,
        COUNT(*) FILTER (WHERE status = 'dead')::int AS dead_leads
      FROM prior_leads
    ),
    contacted_count AS (
      SELECT COUNT(DISTINCT cl.id)::int AS n
      FROM current_leads cl
      INNER JOIN messages m ON m.lead_id = cl.id
      WHERE m.direction = 'outbound' AND m.is_ai_generated = true
    ),
    replied_count AS (
      SELECT COUNT(DISTINCT cl.id)::int AS n
      FROM current_leads cl
      INNER JOIN messages m ON m.lead_id = cl.id
      WHERE m.direction = 'inbound'
    ),
    committed_kpi AS (
      SELECT COUNT(*)::int AS n FROM committed_leads
    ),
    committed_pipeline_data AS (
      SELECT id, name, budget, source FROM committed_leads
    ),
    qual_time AS (
      SELECT
        AVG(
          COALESCE(
            NULLIF(cl.metadata->>'timeToQualificationMinutes', '')::numeric,
            EXTRACT(EPOCH FROM (COALESCE(cl.assigned_at, cl.updated_at) - cl.created_at)) / 60.0
          )
        )::numeric AS avg_minutes
      FROM current_leads cl
      WHERE cl.status IN ('qualified', 'assigned', 'committed', 'converted')
    ),
    first_ai AS (
      SELECT
        m.lead_id,
        EXTRACT(EPOCH FROM (MIN(m.created_at) - cl.created_at)) AS resp_seconds
      FROM messages m
      INNER JOIN current_leads cl ON cl.id = m.lead_id
      WHERE m.direction = 'outbound' AND m.is_ai_generated = true
      GROUP BY m.lead_id, cl.created_at
    ),
    response_stats AS (
      SELECT
        AVG(resp_seconds)::numeric AS avg_seconds,
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY resp_seconds) AS median_seconds
      FROM first_ai
      WHERE resp_seconds IS NOT NULL AND resp_seconds >= 0
    ),
    source_stats AS (
      SELECT
        COALESCE(source, 'unknown') AS source,
        COUNT(*)::int AS count,
        COUNT(*) FILTER (WHERE status IN ('qualified', 'assigned', 'committed', 'converted'))::int AS qualified
      FROM current_leads
      GROUP BY COALESCE(source, 'unknown')
      ORDER BY COUNT(*) DESC
    ),
    agent_perf AS (
      SELECT
        u.id AS agent_id,
        u.name AS agent_name,
        u.email AS agent_email,
        COUNT(cl.id)::int AS assigned_leads,
        COUNT(cl.id) FILTER (WHERE cl.status IN ('qualified', 'assigned', 'committed', 'converted'))::int AS qualified_leads,
        COUNT(cl.id) FILTER (
          WHERE cl.status IN ('committed', 'appointment', 'converted')
             OR cl.conversation_state = 'committed'
             OR cl.appointment_booked_at IS NOT NULL
        )::int AS committed_leads,
        COUNT(cl.id) FILTER (WHERE cl.rescue_status = 'reactivated')::int AS rescued_leads,
        AVG(
          CASE WHEN cl.agent_first_reply_at IS NOT NULL AND cl.assigned_at IS NOT NULL
                AND cl.agent_first_reply_at > cl.assigned_at
          THEN EXTRACT(EPOCH FROM (cl.agent_first_reply_at - cl.assigned_at))
          ELSE NULL END
        )::numeric AS avg_response_seconds
      FROM users u
      LEFT JOIN current_leads cl ON cl.assigned_agent_id = u.id
      WHERE u.brokerage_id = ${brokerageId}
        AND u.is_active = true
        AND u.role IN ('agent', 'broker_pro')
      GROUP BY u.id, u.name, u.email
      ORDER BY COUNT(cl.id) DESC
    ),
    agent_last_action AS (
      SELECT
        u.id AS agent_id,
        GREATEST(
          COALESCE((SELECT MAX(m.created_at) FROM messages m
                     WHERE m.sent_by_user_id = u.id AND m.direction = 'outbound'), 'epoch'::timestamp),
          COALESCE((SELECT MAX(l.assigned_at) FROM leads l
                     WHERE l.assigned_agent_id = u.id), 'epoch'::timestamp)
        ) AS last_action_at
      FROM users u
      WHERE u.brokerage_id = ${brokerageId}
    ),
    sla_rows AS (
      SELECT
        cl.assigned_agent_id AS agent_id,
        u.name AS agent_name,
        cl.assigned_at,
        cl.agent_first_reply_at
      FROM current_leads cl
      INNER JOIN users u ON u.id = cl.assigned_agent_id
      WHERE cl.assigned_at IS NOT NULL
    ),
    overdue_tasks AS (
      SELECT
        t.id AS task_id,
        t.lead_id,
        t.deadline,
        l.name AS lead_name,
        u.name AS agent_name,
        EXTRACT(EPOCH FROM (NOW() - t.deadline)) / 3600.0 AS hours_overdue
      FROM agent_tasks t
      INNER JOIN leads l ON l.id = t.lead_id
      LEFT JOIN users u ON u.id = t.agent_id
      WHERE t.brokerage_id = ${brokerageId}
        AND (
          t.status = 'overdue'
          OR (t.status = 'pending' AND t.deadline < NOW())
        )
      ORDER BY t.deadline ASC
      LIMIT 25
    ),
    rescued_list AS (
      SELECT id AS lead_id, name AS lead_name, source, reactivated_at
      FROM leads
      WHERE brokerage_id = ${brokerageId}
        AND rescue_status = 'reactivated'
        AND reactivated_at >= ${periodStart}
        AND reactivated_at < ${periodEnd}
      ORDER BY reactivated_at DESC
      LIMIT 25
    ),
    dead_reasons AS (
      SELECT
        COALESCE(needs_action_reason, conversation_state, 'unknown') AS reason,
        COUNT(*)::int AS count
      FROM current_leads
      WHERE status = 'dead'
      GROUP BY COALESCE(needs_action_reason, conversation_state, 'unknown')
      ORDER BY COUNT(*) DESC
      LIMIT 5
    ),
    handoff_resp AS (
      SELECT
        AVG(
          CASE WHEN m_human.first_human_at IS NOT NULL AND cl.assigned_at IS NOT NULL
          THEN EXTRACT(EPOCH FROM (m_human.first_human_at - cl.assigned_at)) / 60
          ELSE NULL END
        )::numeric AS avg_handoff_minutes
      FROM current_leads cl
      LEFT JOIN LATERAL (
        SELECT MIN(m.created_at) AS first_human_at
        FROM messages m
        WHERE m.lead_id = cl.id
          AND m.direction = 'outbound'
          AND m.is_ai_generated = false
          AND m.created_at > cl.assigned_at
      ) m_human ON TRUE
      WHERE cl.conversation_state = 'handed_off' OR cl.ownership_state = 'human_owned'
    )
    SELECT json_build_object(
      'currentKpis', (SELECT row_to_json(current_kpis) FROM current_kpis),
      'priorKpis', (SELECT row_to_json(prior_kpis) FROM prior_kpis),
      'contactedCount', (SELECT n FROM contacted_count),
      'repliedCount', (SELECT n FROM replied_count),
      'committedCount', (SELECT n FROM committed_kpi),
      'committedPipeline', (SELECT COALESCE(json_agg(row_to_json(committed_pipeline_data)), '[]'::json) FROM committed_pipeline_data),
      'avgQualMinutes', (SELECT COALESCE(avg_minutes, 0) FROM qual_time),
      'avgResponseSeconds', (SELECT COALESCE(avg_seconds, 0) FROM response_stats),
      'medianResponseSeconds', (SELECT COALESCE(median_seconds, 0) FROM response_stats),
      'sourceStats', (SELECT COALESCE(json_agg(row_to_json(source_stats)), '[]'::json) FROM source_stats),
      'agentPerf', (SELECT COALESCE(json_agg(row_to_json(agent_perf)), '[]'::json) FROM agent_perf),
      'agentLastAction', (SELECT COALESCE(json_agg(row_to_json(agent_last_action)), '[]'::json) FROM agent_last_action),
      'slaRows', (SELECT COALESCE(json_agg(row_to_json(sla_rows)), '[]'::json) FROM sla_rows),
      'overdueTasks', (SELECT COALESCE(json_agg(row_to_json(overdue_tasks)), '[]'::json) FROM overdue_tasks),
      'rescuedList', (SELECT COALESCE(json_agg(row_to_json(rescued_list)), '[]'::json) FROM rescued_list),
      'deadReasons', (SELECT COALESCE(json_agg(row_to_json(dead_reasons)), '[]'::json) FROM dead_reasons),
      'avgHandoffMinutes', (SELECT COALESCE(avg_handoff_minutes, 0) FROM handoff_resp)
    ) AS data
  `);

  const row = (result as unknown as { rows: { data: unknown }[] }).rows?.[0];
  const data = (row?.data ?? {}) as Record<string, unknown>;

  const currentKpis = (data.currentKpis ?? {}) as Record<string, number>;
  const priorKpis = (data.priorKpis ?? {}) as Record<string, number>;
  const sourceStats = (data.sourceStats ?? []) as { source: string; count: number; qualified: number }[];
  const agentPerf = (data.agentPerf ?? []) as Array<{
    agent_id: string;
    agent_name: string;
    agent_email: string;
    assigned_leads: number;
    qualified_leads: number;
    committed_leads: number;
    rescued_leads: number;
    avg_response_seconds: number | null;
  }>;
  const agentLastAction = (data.agentLastAction ?? []) as Array<{ agent_id: string; last_action_at: string }>;
  const slaRows = (data.slaRows ?? []) as Array<{
    agent_id: string;
    agent_name: string;
    assigned_at: string;
    agent_first_reply_at: string | null;
  }>;
  const overdueTasksRaw = (data.overdueTasks ?? []) as Array<{
    task_id: string;
    lead_id: string;
    lead_name: string | null;
    agent_name: string | null;
    deadline: string;
    hours_overdue: number;
  }>;
  const rescuedListRaw = (data.rescuedList ?? []) as Array<{
    lead_id: string;
    lead_name: string | null;
    source: string | null;
    reactivated_at: string;
  }>;
  // committedPipeline is sourced via canonical-state from `windowLeadRows`
  // above, so we don't read `data.committedPipeline` here.
  const deadReasons = (data.deadReasons ?? []) as { reason: string; count: number }[];

  const totalLeads = Number(currentKpis.total_leads ?? 0);
  const qualifiedLeads = Number(currentKpis.qualified_leads ?? 0);
  const assignedLeads = Number(currentKpis.assigned_leads ?? 0);
  const convertedLeads = Number(currentKpis.converted_leads ?? 0);
  const deadLeads = Number(currentKpis.dead_leads ?? 0);
  const escalationCount = Number(currentKpis.escalation_count ?? 0);

  const sourceBreakdown = sourceStats.map((s) => ({
    source: s.source,
    count: Number(s.count),
    qualified: Number(s.qualified),
    qualRate: s.count > 0 ? Math.round((Number(s.qualified) / Number(s.count)) * 100) : 0,
  }));

  const topSourceByVolume = sourceBreakdown.length > 0 ? sourceBreakdown[0] : null;

  const sourcesWithQual = sourceBreakdown.filter((s) => s.count >= 2);
  const topSourceByQualRate =
    sourcesWithQual.length > 0
      ? (() => {
          const best = [...sourcesWithQual].sort((a, b) => b.qualRate - a.qualRate)[0];
          return { source: best.source, rate: best.qualRate, count: best.count, qualified: best.qualified };
        })()
      : null;

  const lastActionMap = new Map(agentLastAction.map((a) => [a.agent_id, a.last_action_at]));

  // Per-agent canonical-state counts (qualified-only / committed) — disjoint by
  // construction. Drives the leaderboard so it never double-counts a lead that
  // moved from QUALIFIED into COMMITTED within the same week.
  const perAgentCanonical = new Map<string, { qualifiedOnly: number; committed: number }>();
  for (const lead of windowLeadRows) {
    if (!lead.assignedAgentId) continue;
    const state = getCanonicalLeadState(lead);
    const cur = perAgentCanonical.get(lead.assignedAgentId) ?? { qualifiedOnly: 0, committed: 0 };
    if (
      state === "COMMITTED_ASSIGNED" ||
      state === "COMMITTED_UNASSIGNED" ||
      state === "AGENT_WORKING" ||
      state === "COMPLETED"
    ) {
      cur.committed++;
    } else if (state === "QUALIFIED") {
      cur.qualifiedOnly++;
    }
    perAgentCanonical.set(lead.assignedAgentId, cur);
  }

  const sla = computeFollowUpSla(
    slaRows.map((r) => ({
      agentId: r.agent_id,
      agentName: r.agent_name,
      assignedAt: r.assigned_at,
      agentFirstReplyAt: r.agent_first_reply_at,
    })),
    slaSeconds,
  );
  const slaByAgent = new Map(sla.byAgent.map((a) => [a.agentId, a]));

  const agents = agentPerf.map((a) => ({
    name: String(a.agent_name ?? "Unknown"),
    assignedLeads: Number(a.assigned_leads ?? 0),
    qualifiedLeads: Number(a.qualified_leads ?? 0),
    avgResponseMinutes: Math.round(Number(a.avg_response_seconds ?? 0) / 60),
  }));

  const topAgent = agents.length > 0 ? agents[0] : null;

  const agentLeaderboard: AgentLeaderboardRow[] = agentPerf.map((a) => {
    const slaInfo = slaByAgent.get(a.agent_id) ?? { met: 0, total: 0, pct: 0 };
    const lastAction = lastActionMap.get(a.agent_id) ?? null;
    const canonical = perAgentCanonical.get(a.agent_id) ?? { qualifiedOnly: 0, committed: 0 };
    return {
      agentId: a.agent_id,
      name: String(a.agent_name ?? a.agent_email ?? "Unknown"),
      assigned: Number(a.assigned_leads ?? 0),
      qualified: canonical.qualifiedOnly,
      committed: canonical.committed,
      rescued: Number(a.rescued_leads ?? 0),
      followUpSlaPct: slaInfo.pct,
      followUpSlaMet: slaInfo.met,
      followUpSlaTotal: slaInfo.total,
      lastActionAt:
        lastAction && new Date(lastAction).getTime() > 0
          ? new Date(lastAction).toISOString()
          : null,
      avgResponseSeconds: Math.round(Number(a.avg_response_seconds ?? 0)),
    };
  });

  const avgQualificationMinutes = Math.round(Number(data.avgQualMinutes ?? 0));
  const firstResponseTimeAvgSec = Math.round(Number(data.avgResponseSeconds ?? 0));
  const firstResponseTimeMedianSec = Math.round(Number(data.medianResponseSeconds ?? 0));

  const aiInsight = generateAiInsight({
    totalLeads,
    qualifiedLeads,
    deadLeads,
    sourceBreakdown,
    agents,
    avgQualificationMinutes,
    deadReasons,
    escalationCount,
  });

  const appointmentCount = Number(currentKpis.appointment_count ?? 0);
  const handoffCount = Number(currentKpis.handoff_count ?? 0);
  const influencedPipeline = Number(currentKpis.influenced_pipeline ?? 0);
  const rescueTotal = Number(currentKpis.rescue_total ?? 0);
  const rescueReactivated = Number(currentKpis.rescue_reactivated ?? 0);
  const avgHandoffResponseMinutes = Math.round(Number(data.avgHandoffMinutes ?? 0));

  const overdueItems: OverdueTaskListItem[] = overdueTasksRaw.map((t) => ({
    taskId: String(t.task_id),
    leadId: String(t.lead_id),
    leadName: t.lead_name ?? null,
    agentName: t.agent_name ?? null,
    deadline: new Date(t.deadline).toISOString(),
    hoursOverdue: Math.round(Number(t.hours_overdue ?? 0) * 10) / 10,
  }));

  const rescuedItems: RescuedLeadListItem[] = rescuedListRaw.map((r) => ({
    leadId: String(r.lead_id),
    leadName: r.lead_name ?? null,
    source: r.source ?? null,
    reactivatedAt: new Date(r.reactivated_at).toISOString(),
  }));

  const estimatedDollars = estimatePipelineDollars(committedLeadsForPipeline);

  return {
    brokerageId,
    brokerageName,
    weekStart: periodStart.toISOString(),
    weekEnd: periodEnd.toISOString(),
    generatedAt: now.toISOString(),
    periodStart: periodStart.toISOString(),
    periodEnd: periodEnd.toISOString(),
    totalLeads,
    totalLeadsPrior: Number(priorKpis.total_leads ?? 0),
    qualifiedLeads,
    qualifiedLeadsPrior: Number(priorKpis.qualified_leads ?? 0),
    qualifiedPct: totalLeads > 0 ? Math.round((qualifiedLeads / totalLeads) * 100) : 0,
    assignedLeads,
    convertedLeads,
    convertedLeadsPrior: Number(priorKpis.converted_leads ?? 0),
    deadLeads,
    deadLeadsPrior: Number(priorKpis.dead_leads ?? 0),
    deadReasons,
    avgQualificationMinutes,
    medianResponseSeconds: firstResponseTimeMedianSec,
    escalationCount,
    topSourceByVolume,
    topSourceByQualRate,
    sourceBreakdown,
    topAgent,
    agentStats: agents,
    aiInsight,
    appointmentCount,
    handoffCount,
    avgHandoffResponseMinutes,
    influencedPipeline,
    rescueStats: {
      rescued: rescueTotal,
      reactivated: rescueReactivated,
      reactivationRate: rescueTotal > 0 ? Math.round((rescueReactivated / rescueTotal) * 100) : 0,
    },

    leadsReceived: totalLeads,
    contacted: Number(data.contactedCount ?? 0),
    replied: Number(data.repliedCount ?? 0),
    qualified: canonicalBuckets.qualifiedOnly,
    committed: canonicalBuckets.committed,
    assigned: Number(currentKpis.assigned_any ?? 0),
    firstResponseTimeAvgSec,
    firstResponseTimeMedianSec,
    agentFollowUpSlaMet: { met: sla.met, total: sla.total, pct: sla.pct },
    overdueTasks: { count: overdueItems.length, items: overdueItems },
    rescuedLeads: { count: rescueReactivated, items: rescuedItems },
    estimatedPipeline: {
      dollars: estimatedDollars,
      leadCount: committedLeadsForPipeline.length,
      heuristic:
        "Sum of price-band midpoints parsed from each committed lead's `budget` field; falls back to $350,000 default when unparseable.",
    },
    agentLeaderboard,
    policyMeta: { callbackSlaMins: policy.callbackSlaMins },
  };
}

function generateAiInsight(params: {
  totalLeads: number;
  qualifiedLeads: number;
  deadLeads: number;
  sourceBreakdown: { source: string; count: number; qualified: number; qualRate: number }[];
  agents: { name: string; assignedLeads: number; qualifiedLeads: number; avgResponseMinutes: number }[];
  avgQualificationMinutes: number;
  deadReasons: { reason: string; count: number }[];
  escalationCount: number;
}): string {
  const { sourceBreakdown, agents, deadLeads, deadReasons, totalLeads, qualifiedLeads, avgQualificationMinutes, escalationCount } = params;

  if (totalLeads === 0) {
    return "No leads were received this week. Consider checking your lead sources and intake channels.";
  }

  const sourcesWithEnough = sourceBreakdown.filter((s) => s.count >= 3);
  if (sourcesWithEnough.length >= 2) {
    const sorted = [...sourcesWithEnough].sort((a, b) => b.qualRate - a.qualRate);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    if (best.qualRate > worst.qualRate + 15) {
      return `Your ${best.source} leads qualify at ${best.qualRate}% vs ${worst.source} at ${worst.qualRate}%. Consider reallocating ad spend toward ${best.source}.`;
    }
  }

  const agentsWithLeads = agents.filter((a) => a.assignedLeads >= 2 && a.avgResponseMinutes > 0);
  if (agentsWithLeads.length >= 2) {
    const sorted = [...agentsWithLeads].sort((a, b) => a.avgResponseMinutes - b.avgResponseMinutes);
    const fastest = sorted[0];
    const teamAvg = Math.round(agentsWithLeads.reduce((s, a) => s + a.avgResponseMinutes, 0) / agentsWithLeads.length);
    if (fastest.avgResponseMinutes > 0 && teamAvg > 0 && teamAvg / fastest.avgResponseMinutes >= 2) {
      return `${fastest.name} responds in an average of ${fastest.avgResponseMinutes} minutes — ${Math.round(teamAvg / fastest.avgResponseMinutes)}x faster than your team average of ${teamAvg} minutes.`;
    }
  }

  if (deadLeads >= 3 && deadReasons.length > 0) {
    const topReason = deadReasons[0];
    const reasonLabel = topReason.reason === "declined_interest" ? "declining interest"
      : topReason.reason === "dead" ? "going unresponsive"
      : topReason.reason;
    return `${deadLeads} leads went dead this week, with ${topReason.count} due to ${reasonLabel}. Consider adjusting your messaging or follow-up timing.`;
  }

  if (escalationCount >= 2) {
    return `${escalationCount} leads were escalated due to slow agent response. Faster follow-up could improve conversion.`;
  }

  const qualRate = totalLeads > 0 ? Math.round((qualifiedLeads / totalLeads) * 100) : 0;
  if (qualRate >= 40) {
    return `Strong week — ${qualRate}% of leads qualified. Your AI is effectively identifying serious prospects.`;
  }

  if (avgQualificationMinutes > 0 && avgQualificationMinutes < 30) {
    return `Average qualification time was ${avgQualificationMinutes} minutes — fast conversations mean engaged leads.`;
  }

  return `${totalLeads} leads processed this week with a ${qualRate}% qualification rate. Keep monitoring source performance for optimization opportunities.`;
}

export async function getActiveBrokeragesForWeeklyReport(filterTimezone?: boolean): Promise<
  { id: string; name: string; timezone: string; ownerEmail: string; recipients: string[] }[]
> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const result = await db.execute(sql`
    SELECT
      b.id,
      b.name,
      COALESCE(b.timezone, 'America/Chicago') AS timezone,
      u.email AS owner_email,
      b.weekly_report_recipients AS recipients
    FROM brokerages b
    INNER JOIN users u ON u.brokerage_id = b.id AND u.role = 'owner' AND u.is_active = true
    WHERE b.notify_weekly_report = true
      AND EXISTS (
        SELECT 1 FROM leads l
        WHERE l.brokerage_id = b.id
          AND l.created_at >= ${sevenDaysAgo}
      )
  `);

  const rows = (result as unknown as { rows: Record<string, unknown>[] }).rows ?? [];
  const brokerageList = rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    timezone: String(r.timezone),
    ownerEmail: String(r.owner_email),
    recipients: Array.isArray(r.recipients) ? (r.recipients as string[]) : [],
  }));

  if (filterTimezone) {
    return brokerageList.filter((b) => {
      try {
        const now = new Date();
        const fmt = new Intl.DateTimeFormat("en-US", {
          timeZone: b.timezone,
          weekday: "short",
          hour: "numeric",
          hour12: false,
        });
        const parts = fmt.formatToParts(now);
        const weekday = parts.find((p) => p.type === "weekday")?.value;
        const hour = parseInt(parts.find((p) => p.type === "hour")?.value ?? "0", 10);
        return weekday === "Mon" && hour >= 7 && hour <= 9;
      } catch {
        return true;
      }
    });
  }

  return brokerageList;
}

/**
 * Resolve the canonical recipient email list for a brokerage's weekly report.
 * If the brokerage has an explicit override list (`weeklyReportRecipients`),
 * use it; otherwise fall back to all active owner emails for the brokerage.
 */
export async function resolveWeeklyReportRecipients(brokerageId: string): Promise<string[]> {
  const [brokerage] = await db
    .select({ recipients: brokerages.weeklyReportRecipients })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  const override = (brokerage?.recipients ?? []) as string[];
  const cleanedOverride = override
    .map((s) => (typeof s === "string" ? s.trim() : ""))
    .filter((s) => s.length > 0 && s.includes("@"));
  if (cleanedOverride.length > 0) return Array.from(new Set(cleanedOverride));

  const owners = await db.execute(sql`
    SELECT email FROM users
    WHERE brokerage_id = ${brokerageId}
      AND role = 'owner'
      AND is_active = true
  `);
  const ownerRows = (owners as unknown as { rows: { email: string }[] }).rows ?? [];
  return Array.from(new Set(ownerRows.map((r) => r.email).filter(Boolean)));
}
