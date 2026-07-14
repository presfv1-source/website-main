import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";

export interface MonthlyReportData {
  brokerageId: string;
  brokerageName: string;
  monthLabel: string;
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
  appointmentCount: number;
  appointmentCountPrior: number;
  handoffCount: number;
  avgHandoffResponseMinutes: number;
  influencedPipeline: number;
  topSourceByVolume: { source: string; count: number } | null;
  topSourceByQualRate: { source: string; rate: number; count: number; qualified: number } | null;
  sourceBreakdown: { source: string; count: number; qualified: number; qualRate: number }[];
  topAgent: { name: string; assignedLeads: number; qualifiedLeads: number; avgResponseMinutes: number } | null;
  agentStats: { name: string; assignedLeads: number; qualifiedLeads: number; convertedLeads: number; avgResponseMinutes: number }[];
  rescueStats: {
    rescued: number;
    reactivated: number;
    reactivationRate: number;
  };
  highlights: string[];
}

function monthBounds(monthsAgo: number): { start: Date; end: Date; label: string } {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
  const start = new Date(target.getFullYear(), target.getMonth(), 1);
  const end = new Date(target.getFullYear(), target.getMonth() + 1, 1);
  const label = start.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  return { start, end, label };
}

export async function getMonthlyReportData(
  brokerageId: string,
  monthsAgo: number = 1
): Promise<MonthlyReportData> {
  const now = new Date();
  const { start: periodStart, end: fullPeriodEnd, label: rawLabel } = monthBounds(monthsAgo);

  // For "This Month (so far)" — clamp end to now, compare against same elapsed
  // span of the prior month to avoid misleading MTD-vs-full-month trends.
  const isMtd = monthsAgo === 0;
  const periodEnd = isMtd ? now : fullPeriodEnd;
  const monthLabel = isMtd ? `${rawLabel} (so far)` : rawLabel;

  const { start: priorMonthStart } = monthBounds(monthsAgo + 1);
  const elapsedMs = periodEnd.getTime() - periodStart.getTime();
  const priorStart = priorMonthStart;
  const priorEnd = isMtd
    ? new Date(priorMonthStart.getTime() + elapsedMs)
    : periodStart;

  const [brokerage] = await db
    .select({ name: brokerages.name })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);
  const brokerageName = brokerage?.name ?? "Your Brokerage";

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
        AND created_at < ${priorEnd}
    ),
    current_kpis AS (
      SELECT
        COUNT(*)::int AS total_leads,
        COUNT(*) FILTER (WHERE status IN ('qualified', 'assigned', 'committed', 'converted'))::int AS qualified_leads,
        COUNT(*) FILTER (WHERE status = 'assigned')::int AS assigned_leads,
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
        COUNT(*) FILTER (WHERE status = 'dead')::int AS dead_leads,
        COUNT(*) FILTER (WHERE appointment_booked_at IS NOT NULL)::int AS appointment_count
      FROM prior_leads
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
        MIN(m.created_at) AS first_ai_at
      FROM messages m
      INNER JOIN current_leads cl ON cl.id = m.lead_id
      WHERE m.direction = 'outbound' AND m.is_ai_generated = true
      GROUP BY m.lead_id
    ),
    median_resp AS (
      SELECT
        PERCENTILE_CONT(0.5) WITHIN GROUP (
          ORDER BY EXTRACT(EPOCH FROM (fa.first_ai_at - cl.created_at))
        ) AS median_seconds
      FROM current_leads cl
      INNER JOIN first_ai fa ON fa.lead_id = cl.id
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
        u.name AS agent_name,
        COUNT(cl.id)::int AS assigned_leads,
        COUNT(cl.id) FILTER (WHERE cl.status IN ('qualified', 'assigned', 'committed', 'converted'))::int AS qualified_leads,
        COUNT(cl.id) FILTER (WHERE cl.status = 'converted')::int AS converted_leads,
        AVG(
          CASE WHEN m_first.first_human_at IS NOT NULL AND cl.assigned_at IS NOT NULL
          THEN EXTRACT(EPOCH FROM (m_first.first_human_at - cl.assigned_at)) / 60
          ELSE NULL END
        )::numeric AS avg_response_minutes
      FROM users u
      LEFT JOIN current_leads cl ON cl.assigned_agent_id = u.id
      LEFT JOIN LATERAL (
        SELECT MIN(m.created_at) AS first_human_at
        FROM messages m
        WHERE m.lead_id = cl.id
          AND m.direction = 'outbound'
          AND m.is_ai_generated = false
          AND m.created_at > cl.assigned_at
      ) m_first ON TRUE
      WHERE u.brokerage_id = ${brokerageId}
        AND u.is_active = true
        AND u.role IN ('agent', 'broker_pro')
      GROUP BY u.id, u.name
      HAVING COUNT(cl.id) > 0
      ORDER BY COUNT(cl.id) DESC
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
      'avgQualMinutes', (SELECT COALESCE(avg_minutes, 0) FROM qual_time),
      'medianResponseSeconds', (SELECT COALESCE(median_seconds, 0) FROM median_resp),
      'sourceStats', (SELECT COALESCE(json_agg(row_to_json(source_stats)), '[]'::json) FROM source_stats),
      'agentPerf', (SELECT COALESCE(json_agg(row_to_json(agent_perf)), '[]'::json) FROM agent_perf),
      'deadReasons', (SELECT COALESCE(json_agg(row_to_json(dead_reasons)), '[]'::json) FROM dead_reasons),
      'avgHandoffMinutes', (SELECT COALESCE(avg_handoff_minutes, 0) FROM handoff_resp)
    ) AS data
  `);

  const row = (result as unknown as { rows: { data: unknown }[] }).rows?.[0];
  const data = (row?.data ?? {}) as Record<string, unknown>;

  const currentKpis = (data.currentKpis ?? {}) as Record<string, number>;
  const priorKpis = (data.priorKpis ?? {}) as Record<string, number>;
  const sourceStats = (data.sourceStats ?? []) as { source: string; count: number; qualified: number }[];
  const agentPerf = (data.agentPerf ?? []) as { agent_name: string; assigned_leads: number; qualified_leads: number; converted_leads: number; avg_response_minutes: number | null }[];
  const deadReasons = (data.deadReasons ?? []) as { reason: string; count: number }[];

  const totalLeads = Number(currentKpis.total_leads ?? 0);
  const qualifiedLeads = Number(currentKpis.qualified_leads ?? 0);
  const assignedLeads = Number(currentKpis.assigned_leads ?? 0);
  const convertedLeads = Number(currentKpis.converted_leads ?? 0);
  const deadLeads = Number(currentKpis.dead_leads ?? 0);
  const escalationCount = Number(currentKpis.escalation_count ?? 0);
  const appointmentCount = Number(currentKpis.appointment_count ?? 0);
  const handoffCount = Number(currentKpis.handoff_count ?? 0);
  const influencedPipeline = Number(currentKpis.influenced_pipeline ?? 0);
  const rescueTotal = Number(currentKpis.rescue_total ?? 0);
  const rescueReactivated = Number(currentKpis.rescue_reactivated ?? 0);

  const sourceBreakdown = sourceStats.map((s) => ({
    source: s.source,
    count: Number(s.count),
    qualified: Number(s.qualified),
    qualRate: s.count > 0 ? Math.round((Number(s.qualified) / Number(s.count)) * 100) : 0,
  }));

  const topSourceByVolume = sourceBreakdown.length > 0 ? sourceBreakdown[0] : null;
  const sourcesWithQual = sourceBreakdown.filter((s) => s.count >= 2);
  const topSourceByQualRate = sourcesWithQual.length > 0
    ? (() => {
        const best = [...sourcesWithQual].sort((a, b) => b.qualRate - a.qualRate)[0];
        return { source: best.source, rate: best.qualRate, count: best.count, qualified: best.qualified };
      })()
    : null;

  const agents = agentPerf.map((a) => ({
    name: String(a.agent_name ?? "Unknown"),
    assignedLeads: Number(a.assigned_leads ?? 0),
    qualifiedLeads: Number(a.qualified_leads ?? 0),
    convertedLeads: Number(a.converted_leads ?? 0),
    avgResponseMinutes: Math.round(Number(a.avg_response_minutes ?? 0)),
  }));
  const topAgent = agents.length > 0 ? agents[0] : null;

  const avgQualificationMinutes = Math.round(Number(data.avgQualMinutes ?? 0));
  const medianResponseSeconds = Number(data.medianResponseSeconds ?? 0);
  const avgHandoffResponseMinutes = Math.round(Number(data.avgHandoffMinutes ?? 0));

  const highlights = generateHighlights({
    totalLeads,
    qualifiedLeads,
    convertedLeads,
    appointmentCount,
    totalLeadsPrior: Number(priorKpis.total_leads ?? 0),
    qualifiedPriorLeads: Number(priorKpis.qualified_leads ?? 0),
    convertedLeadsPrior: Number(priorKpis.converted_leads ?? 0),
    appointmentCountPrior: Number(priorKpis.appointment_count ?? 0),
    sourceBreakdown,
    agents,
    medianResponseSeconds,
    avgHandoffResponseMinutes,
    rescueReactivated,
  });

  return {
    brokerageId,
    brokerageName,
    monthLabel,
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
    medianResponseSeconds,
    escalationCount,
    appointmentCount,
    appointmentCountPrior: Number(priorKpis.appointment_count ?? 0),
    handoffCount,
    avgHandoffResponseMinutes,
    influencedPipeline,
    topSourceByVolume,
    topSourceByQualRate,
    sourceBreakdown,
    topAgent,
    agentStats: agents,
    rescueStats: {
      rescued: rescueTotal,
      reactivated: rescueReactivated,
      reactivationRate: rescueTotal > 0 ? Math.round((rescueReactivated / rescueTotal) * 100) : 0,
    },
    highlights,
  };
}

function generateHighlights(p: {
  totalLeads: number;
  qualifiedLeads: number;
  convertedLeads: number;
  appointmentCount: number;
  totalLeadsPrior: number;
  qualifiedPriorLeads: number;
  convertedLeadsPrior: number;
  appointmentCountPrior: number;
  sourceBreakdown: { source: string; count: number; qualified: number; qualRate: number }[];
  agents: { name: string; assignedLeads: number; qualifiedLeads: number; avgResponseMinutes: number }[];
  medianResponseSeconds: number;
  avgHandoffResponseMinutes: number;
  rescueReactivated: number;
}): string[] {
  const out: string[] = [];

  if (p.totalLeads === 0) {
    out.push("No new leads were received this month. Check your lead sources and intake routing.");
    return out;
  }

  const qualRate = Math.round((p.qualifiedLeads / Math.max(1, p.totalLeads)) * 100);
  out.push(`${p.totalLeads} new leads received. ${p.qualifiedLeads} qualified (${qualRate}%) and ${p.appointmentCount} booked an appointment.`);

  if (p.totalLeadsPrior > 0) {
    const diff = p.totalLeads - p.totalLeadsPrior;
    const pct = Math.round((diff / p.totalLeadsPrior) * 100);
    if (Math.abs(pct) >= 10) {
      out.push(`${pct >= 0 ? "Up" : "Down"} ${Math.abs(pct)}% in lead volume vs. last month (${p.totalLeadsPrior} → ${p.totalLeads}).`);
    }
  }

  if (p.qualifiedPriorLeads > 0 && p.qualifiedLeads >= p.qualifiedPriorLeads + 3) {
    out.push(`Qualification volume grew from ${p.qualifiedPriorLeads} to ${p.qualifiedLeads} qualified leads month-over-month.`);
  }

  if (p.medianResponseSeconds > 0 && p.medianResponseSeconds < 60) {
    out.push(`Median first-touch response time was ${Math.round(p.medianResponseSeconds)} seconds — every lead got an answer immediately.`);
  } else if (p.medianResponseSeconds > 0 && p.medianResponseSeconds < 600) {
    out.push(`Median first-touch response time was ${Math.round(p.medianResponseSeconds / 60)} minutes.`);
  }

  const sourcesWithEnough = p.sourceBreakdown.filter((s) => s.count >= 3);
  if (sourcesWithEnough.length >= 2) {
    const sorted = [...sourcesWithEnough].sort((a, b) => b.qualRate - a.qualRate);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    if (best.qualRate > worst.qualRate + 15) {
      out.push(`${best.source} qualified at ${best.qualRate}% vs. ${worst.source} at ${worst.qualRate}%. Worth more focus on ${best.source}.`);
    }
  } else if (p.sourceBreakdown.length > 0) {
    const top = p.sourceBreakdown[0];
    if (top.count >= 5) {
      out.push(`${top.source} was your top source by volume — ${top.count} leads (${top.qualified} qualified).`);
    }
  }

  const agentsWithLeads = p.agents.filter((a) => a.assignedLeads >= 2);
  if (agentsWithLeads.length > 0) {
    const sorted = [...agentsWithLeads].sort((a, b) => b.qualifiedLeads - a.qualifiedLeads);
    const top = sorted[0];
    out.push(`${top.name} led the team with ${top.qualifiedLeads} qualified leads from ${top.assignedLeads} assignments.`);
  }

  if (p.rescueReactivated >= 1) {
    out.push(`${p.rescueReactivated} stale ${p.rescueReactivated === 1 ? "lead was" : "leads were"} reactivated through rescue campaigns.`);
  }

  return out;
}
