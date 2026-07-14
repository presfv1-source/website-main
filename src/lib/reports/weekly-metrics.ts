/**
 * Weekly broker report — pure metric helpers (Task #97).
 *
 * These functions are deliberately DB-free so they can be unit-tested with
 * deterministic fixtures. The DB query layer in `weekly-report.ts` does the
 * SQL aggregations and then composes the final report payload.
 *
 * The "estimated pipeline" heuristic is intentionally simple and documented
 * here so brokers can understand exactly how the number is derived.
 */

import { getCanonicalLeadState, type CanonicalStateLead } from "@/lib/leads/canonical-state";

export const PIPELINE_DEFAULT_MIDPOINT = 350_000;

/**
 * Parse a free-form `budget` string (as captured from leads/CRMs) and return
 * a midpoint in dollars, or `null` if no number is recoverable.
 *
 * Supports patterns like:
 *   - "$300k - $500k"  -> 400_000
 *   - "300000-500000"  -> 400_000
 *   - "$1M+"            -> 1_000_000
 *   - "around 750k"    -> 750_000
 */
export function parseBudgetMidpoint(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const text = raw.toString().toLowerCase().replace(/[,\s$]/g, "");
  if (!text) return null;

  const numRegex = /(\d+(?:\.\d+)?)([km]?)/gi;
  const nums: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = numRegex.exec(text)) !== null) {
    const base = parseFloat(m[1]);
    const suffix = m[2]?.toLowerCase();
    if (!Number.isFinite(base)) continue;
    let value = base;
    if (suffix === "k") value = base * 1_000;
    else if (suffix === "m") value = base * 1_000_000;
    // Heuristic: if 4-7 digit raw integer with no suffix, assume dollars.
    else if (base < 1000) value = base * 1_000; // "350" -> 350k
    nums.push(value);
  }
  if (nums.length === 0) return null;
  if (nums.length === 1) return Math.round(nums[0]);
  // Range: midpoint of first two distinct numbers.
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  return Math.round((lo + hi) / 2);
}

/**
 * Sum the estimated pipeline dollars across the committed leads. Each lead
 * contributes:
 *   - parseBudgetMidpoint(lead.budget) when parseable;
 *   - PIPELINE_DEFAULT_MIDPOINT otherwise.
 *
 * Documented in replit.md.
 */
export function estimatePipelineDollars(
  committedLeads: Array<{ budget?: string | null }>,
): number {
  let total = 0;
  for (const lead of committedLeads) {
    total += parseBudgetMidpoint(lead.budget) ?? PIPELINE_DEFAULT_MIDPOINT;
  }
  return total;
}

/**
 * Count leads in each canonical bucket from a flat list of lead rows.
 * Buckets are NON-overlapping for the explicit count fields the report exposes:
 *   - committed: COMMITTED_*, COMPLETED, AGENT_WORKING (a deal is in motion)
 *   - qualifiedOnly: QUALIFIED state but not yet committed
 *   - awaitingCommitment: AWAITING_COMMITMENT
 *   - inProgress: NEW / AI_CONTACTING / QUALIFYING
 *   - dead: DEAD / OPTED_OUT / HUMAN_REVIEW (terminal-ish)
 */
export function bucketLeadsByCanonicalState(
  leads: CanonicalStateLead[],
): {
  committed: number;
  qualifiedOnly: number;
  awaitingCommitment: number;
  inProgress: number;
  dead: number;
} {
  let committed = 0;
  let qualifiedOnly = 0;
  let awaitingCommitment = 0;
  let inProgress = 0;
  let dead = 0;
  for (const lead of leads) {
    const state = getCanonicalLeadState(lead);
    switch (state) {
      case "COMMITTED_ASSIGNED":
      case "COMMITTED_UNASSIGNED":
      case "AGENT_WORKING":
      case "COMPLETED":
        committed++;
        break;
      case "QUALIFIED":
        qualifiedOnly++;
        break;
      case "AWAITING_COMMITMENT":
        awaitingCommitment++;
        break;
      case "NEW":
      case "AI_CONTACTING":
      case "QUALIFYING":
        inProgress++;
        break;
      case "DEAD":
      case "OPTED_OUT":
      case "HUMAN_REVIEW":
      case "STALE":
        dead++;
        break;
    }
  }
  return { committed, qualifiedOnly, awaitingCommitment, inProgress, dead };
}

/**
 * Compute SLA-met counts from per-agent first-response timestamps.
 * "SLA met" = agent first reply arrived within `slaSeconds` of assignment.
 * Tasks where the agent never responded count as MISSED.
 */
export function computeFollowUpSla(
  rows: Array<{
    agentId: string;
    agentName: string;
    assignedAt: Date | string | null;
    agentFirstReplyAt: Date | string | null;
  }>,
  slaSeconds: number,
): {
  total: number;
  met: number;
  pct: number;
  byAgent: Array<{ agentId: string; agentName: string; total: number; met: number; pct: number }>;
} {
  const grouped = new Map<string, { agentName: string; total: number; met: number }>();
  let total = 0;
  let met = 0;
  for (const r of rows) {
    if (!r.assignedAt) continue;
    total++;
    const isMet =
      !!r.agentFirstReplyAt &&
      (new Date(r.agentFirstReplyAt).getTime() - new Date(r.assignedAt).getTime()) / 1000 <= slaSeconds;
    if (isMet) met++;
    const cur = grouped.get(r.agentId) ?? { agentName: r.agentName, total: 0, met: 0 };
    cur.total++;
    if (isMet) cur.met++;
    grouped.set(r.agentId, cur);
  }
  const byAgent = Array.from(grouped.entries()).map(([agentId, v]) => ({
    agentId,
    agentName: v.agentName,
    total: v.total,
    met: v.met,
    pct: v.total > 0 ? Math.round((v.met / v.total) * 100) : 0,
  }));
  return {
    total,
    met,
    pct: total > 0 ? Math.round((met / total) * 100) : 0,
    byAgent,
  };
}

/**
 * Compute the average and median (in seconds) of a list of response durations.
 * Returns 0 for both when no values are provided.
 */
export function computeResponseStats(secondsValues: number[]): {
  avgSec: number;
  medianSec: number;
} {
  const finite = secondsValues.filter((n) => Number.isFinite(n) && n >= 0);
  if (finite.length === 0) return { avgSec: 0, medianSec: 0 };
  const avg = finite.reduce((s, v) => s + v, 0) / finite.length;
  const sorted = [...finite].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return { avgSec: Math.round(avg), medianSec: Math.round(median) };
}

/**
 * Resolve the start (Monday 00:00 in the brokerage's local sense — the caller
 * passes a `now` reference) and end of a target week. `weeksAgo=0` is the
 * current week up to now; weeksAgo=N is the full N-th-prior Monday-Sunday week.
 */
export function resolveWeekBounds(now: Date, weeksAgo: number): { weekStart: Date; weekEnd: Date } {
  const dayOfWeek = now.getDay();
  const thisMondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const thisMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + thisMondayOffset);
  thisMonday.setHours(0, 0, 0, 0);
  if (weeksAgo === 0) {
    return { weekStart: thisMonday, weekEnd: now };
  }
  const weekEnd = new Date(thisMonday.getTime() - (weeksAgo - 1) * 7 * 24 * 60 * 60 * 1000);
  const weekStart = new Date(weekEnd.getTime() - 7 * 24 * 60 * 60 * 1000);
  return { weekStart, weekEnd };
}
