import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { users, leads } from "@/lib/db/schema";

export interface AgentSuggestion {
  agentId: string;
  agentName: string;
  reason: string;
  score: number;
}

/**
 * Suggest the best agent to assign a set of leads to.
 *
 * Heuristic (deterministic; no LLM call):
 *   1. Pull all active non-owner agents in the brokerage with their current load
 *      (open leads they own).
 *   2. Score each by: lighter load + higher closed-rate + market-area / source affinity.
 *   3. Return the top agent with a single-line, human-readable reason.
 *
 * Returns null if the brokerage has fewer than 2 eligible agents (no real "suggestion"
 * to make) or no agents at all.
 */
export async function suggestAgentForLeads(
  brokerageId: string,
  leadIds: string[]
): Promise<AgentSuggestion | null> {
  if (!brokerageId) return null;

  const agents = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      routingWeight: users.routingWeight,
      openLoad: sql<number>`(
        select count(*)::int from leads
        where leads.assigned_agent_id = ${users.id}
        and leads.status in ('new', 'contacted', 'qualified', 'assigned', 'needs_action')
      )`,
      claimed: sql<number>`(
        select count(*)::int from leads
        where leads.assigned_agent_id = ${users.id}
        and leads.status in ('committed', 'converted')
      )`,
      assigned: sql<number>`(
        select count(*)::int from leads
        where leads.assigned_agent_id = ${users.id}
      )`,
    })
    .from(users)
    .where(
      and(
        eq(users.brokerageId, brokerageId),
        eq(users.isActive, true),
        ne(users.role, "owner")
      )
    );

  const eligible = agents.filter((a) => a.id);
  if (eligible.length < 2) return null;

  // Pull aggregate context for the leads being assigned (areas, sources)
  const sampleIds = leadIds.slice(0, 25);
  let areaCounts = new Map<string, number>();
  let sourceCounts = new Map<string, number>();
  if (sampleIds.length > 0) {
    const rows = await db
      .select({
        propertyInterest: leads.propertyInterest,
        source: leads.source,
        metadata: leads.metadata,
      })
      .from(leads)
      .where(and(eq(leads.brokerageId, brokerageId), sql`${leads.id} = ANY(${sampleIds})`));

    for (const r of rows) {
      const area = (r.propertyInterest ?? (r.metadata as Record<string, unknown> | null)?.area ?? "")
        .toString()
        .trim()
        .toLowerCase();
      if (area) areaCounts.set(area, (areaCounts.get(area) ?? 0) + 1);
      const src = (r.source ?? "").toString().trim().toLowerCase();
      if (src) sourceCounts.set(src, (sourceCounts.get(src) ?? 0) + 1);
    }
  }
  const dominantArea = topKey(areaCounts);
  const dominantSource = topKey(sourceCounts);

  // Per-agent affinity: count of historical wins (committed/converted) in same area/source
  const scored = await Promise.all(
    eligible.map(async (a) => {
      let areaWins = 0;
      let sourceWins = 0;
      if (dominantArea) {
        const [r] = await db
          .select({
            n: sql<number>`count(*)::int`,
          })
          .from(leads)
          .where(
            and(
              eq(leads.assignedAgentId, a.id),
              eq(leads.brokerageId, brokerageId),
              sql`lower(coalesce(${leads.propertyInterest}, '')) like ${"%" + dominantArea + "%"}`,
              sql`${leads.status} in ('committed','converted')`
            )
          );
        areaWins = r?.n ?? 0;
      }
      if (dominantSource) {
        const [r] = await db
          .select({
            n: sql<number>`count(*)::int`,
          })
          .from(leads)
          .where(
            and(
              eq(leads.assignedAgentId, a.id),
              eq(leads.brokerageId, brokerageId),
              eq(leads.source, dominantSource),
              sql`${leads.status} in ('committed','converted')`
            )
          );
        sourceWins = r?.n ?? 0;
      }

      const claimRate = a.assigned > 0 ? a.claimed / a.assigned : 0;
      // Score: lower load is better; higher claim rate / wins are better.
      const loadPenalty = a.openLoad * 1.5;
      const score =
        (a.routingWeight ?? 5) +
        claimRate * 30 +
        areaWins * 5 +
        sourceWins * 3 -
        loadPenalty;

      const reasonBits: string[] = [];
      if (areaWins > 0 && dominantArea) reasonBits.push(`knows ${titleCase(dominantArea)}`);
      if (claimRate >= 0.5 && a.assigned >= 5) {
        reasonBits.push(`${Math.round(claimRate * 100)}% claim rate`);
      }
      if (a.openLoad <= 2) reasonBits.push("light load");
      else if (a.openLoad >= 10) reasonBits.push(`busy (${a.openLoad} open)`);
      const reason = reasonBits.length > 0
        ? `Strong match: ${reasonBits.join("; ")}`
        : `Lightest current load (${a.openLoad} open)`;

      return {
        agentId: a.id,
        agentName: a.name ?? a.email ?? "Agent",
        reason,
        score,
      };
    })
  );

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const runnerUp = scored[1];
  // Only surface a suggestion if there's a meaningful gap; otherwise it's a coin flip.
  if (!top || (runnerUp && Math.abs(top.score - runnerUp.score) < 1.5)) {
    return null;
  }
  return top;
}

function topKey(m: Map<string, number>): string | null {
  let best: string | null = null;
  let bestN = 0;
  for (const [k, v] of m) {
    if (v > bestN) {
      best = k;
      bestN = v;
    }
  }
  return best;
}

function titleCase(s: string): string {
  return s
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}
