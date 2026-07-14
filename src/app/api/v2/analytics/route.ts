import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { resolveBrokerage } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { leads, overrideLogs, agentTasks, users } from "@/lib/db/schema";
import { eq, and, gte, lte, sql, desc } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    const brokerageId = brokerage.id;

    const range = req.nextUrl.searchParams.get("range") ?? "month";
    const now = new Date();
    let start: Date;
    if (range === "today") {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if (range === "week") {
      const day = now.getDay();
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day);
    } else {
      start = new Date(now.getFullYear(), now.getMonth(), 1);
    }

    const result = await db.execute(sql`
      WITH period_leads AS (
        -- Task #115: exclude test leads from all analytics/reporting by default.
        SELECT * FROM leads
        WHERE brokerage_id = ${brokerageId}
          AND created_at >= ${start}
          AND is_test = FALSE
      ),
      outcome_counts AS (
        SELECT
          outcome_type,
          COUNT(*)::int AS cnt
        FROM period_leads
        WHERE outcome_type IS NOT NULL
        GROUP BY outcome_type
      ),
      nba_accuracy AS (
        SELECT
          e->>'nbaAction' AS nba_action,
          e->>'outcomeType' AS outcome_type,
          COUNT(*)::int AS cnt
        FROM period_leads,
        LATERAL jsonb_array_elements(COALESCE(decision_outcomes, '[]'::jsonb)) AS e
        GROUP BY e->>'nbaAction', e->>'outcomeType'
      ),
      override_counts AS (
        SELECT
          human_action,
          COUNT(*)::int AS cnt
        FROM override_logs
        WHERE brokerage_id = ${brokerageId}
          AND created_at >= ${start}
        GROUP BY human_action
      ),
      agent_outcomes AS (
        SELECT
          u.id AS agent_id,
          u.name AS agent_name,
          COUNT(t.id)::int AS total_tasks,
          COUNT(t.id) FILTER (WHERE t.status = 'completed')::int AS completed_tasks,
          COUNT(t.id) FILTER (WHERE t.outcome_type = 'converted')::int AS converted,
          COUNT(t.id) FILTER (WHERE t.outcome_type = 'lost')::int AS lost,
          COUNT(t.id) FILTER (WHERE t.outcome_type = 'no_show')::int AS no_shows,
          AVG(
            CASE WHEN t.completed_at IS NOT NULL AND t.created_at IS NOT NULL
            THEN EXTRACT(EPOCH FROM (t.completed_at - t.created_at)) / 60.0
            ELSE NULL END
          )::numeric AS avg_completion_mins
        FROM users u
        LEFT JOIN agent_tasks t ON t.agent_id = u.id AND t.created_at >= ${start}
        WHERE u.brokerage_id = ${brokerageId}
          AND u.is_active = true
          AND u.role != 'owner'
        GROUP BY u.id, u.name
        ORDER BY converted DESC, completed_tasks DESC
      ),
      pipeline_velocity AS (
        SELECT
          AVG(
            CASE WHEN assigned_at IS NOT NULL
            THEN EXTRACT(EPOCH FROM (assigned_at - created_at)) / 60.0
            ELSE NULL END
          )::numeric AS avg_creation_to_assignment_mins,
          AVG(
            CASE WHEN agent_first_reply_at IS NOT NULL AND assigned_at IS NOT NULL
            THEN EXTRACT(EPOCH FROM (agent_first_reply_at - assigned_at)) / 60.0
            ELSE NULL END
          )::numeric AS avg_assignment_to_first_reply_mins
        FROM period_leads
      )
      SELECT json_build_object(
        'outcomeBreakdown', (SELECT COALESCE(json_agg(json_build_object('outcomeType', outcome_type, 'count', cnt)), '[]'::json) FROM outcome_counts),
        'nbaAccuracy', (SELECT COALESCE(json_agg(json_build_object('nbaAction', nba_action, 'outcomeType', outcome_type, 'count', cnt)), '[]'::json) FROM nba_accuracy),
        'overrideBreakdown', (SELECT COALESCE(json_agg(json_build_object('humanAction', human_action, 'count', cnt)), '[]'::json) FROM override_counts),
        'agentOutcomes', (SELECT COALESCE(json_agg(json_build_object(
          'agentId', agent_id, 'agentName', agent_name, 'totalTasks', total_tasks,
          'completedTasks', completed_tasks, 'converted', converted, 'lost', lost,
          'noShows', no_shows, 'avgCompletionMins', avg_completion_mins
        )), '[]'::json) FROM agent_outcomes),
        'pipelineVelocity', (SELECT json_build_object(
          'avgCreationToAssignmentMins', COALESCE(ROUND(avg_creation_to_assignment_mins, 1), 0),
          'avgAssignmentToFirstReplyMins', COALESCE(ROUND(avg_assignment_to_first_reply_mins, 1), 0)
        ) FROM pipeline_velocity)
      ) AS data
    `);

    const row = (result as unknown as { rows: { data: unknown }[] }).rows?.[0];
    const data = row?.data ?? {};

    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error("[analytics GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
