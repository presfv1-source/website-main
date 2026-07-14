import { eq, and, ne, sql, asc } from "drizzle-orm";
import { db } from "@/lib/db";
import { users, leads, brokerages, routingRules, type RoutingRuleCondition } from "@/lib/db/schema";
import { assignLeadToAgent } from "@/lib/db/queries";

import { mergeAgentAvailability } from "@/lib/commitment/business-hours";

function isAgentWithinWorkingHours(opts: {
  businessHoursStr: string | null | undefined;
  workingDays: number[] | null;
  startHour: number | null;
  endHour: number | null;
  timezone: string | null;
}): boolean {
  try {
    const merged = mergeAgentAvailability(opts.businessHoursStr, {
      workingDays: opts.workingDays,
      workingHoursStart: opts.startHour,
      workingHoursEnd: opts.endHour,
      timezone: opts.timezone,
    });
    const tz = merged.timezone;
    const tzNow = new Date(new Date().toLocaleString("en-US", { timeZone: tz }));
    const dayOfWeek = tzNow.getDay();
    const hour = tzNow.getHours();
    if (!merged.range.days.includes(dayOfWeek)) return false;
    return hour >= merged.range.start && hour < merged.range.end;
  } catch {
    return true;
  }
}

export type RoutingMode = "round-robin" | "broker-only" | "rules-based";

async function getRoutingConfig(brokerageId: string): Promise<{ mode: RoutingMode; fallbackMode: "round-robin" | "broker-only" }> {
  const results = await db
    .select({ routingMode: brokerages.routingMode, routingFallbackMode: brokerages.routingFallbackMode })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  const row = results[0];
  const mode = row?.routingMode;
  const fallback = row?.routingFallbackMode;

  const validMode: RoutingMode =
    mode === "broker-only" || mode === "rules-based" ? mode : "round-robin";
  const validFallback: "round-robin" | "broker-only" =
    fallback === "broker-only" ? "broker-only" : "round-robin";

  return { mode: validMode, fallbackMode: validFallback };
}

export async function getActiveAgents(brokerageId: string) {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      routingWeight: users.routingWeight,
      workingDays: users.workingDays,
      workingHoursStart: users.workingHoursStart,
      workingHoursEnd: users.workingHoursEnd,
      timezone: users.timezone,
      assignedCount: sql<number>`(
        select count(*)::int from leads
        where leads.assigned_agent_id = ${users.id}
        and leads.status in ('new', 'contacted', 'qualified', 'assigned', 'needs_action')
      )`,
    })
    .from(users)
    .where(
      and(
        eq(users.brokerageId, brokerageId),
        eq(users.isActive, true),
        ne(users.role, "owner")
      )
    )
    .orderBy(asc(sql`(
      select count(*)::int from leads
      where leads.assigned_agent_id = ${users.id}
      and leads.status in ('new', 'contacted', 'qualified', 'assigned', 'needs_action')
    )`));

  // Resilience: brokerages sometimes accumulate duplicate/stale agent rows
  // (e.g. the same person re-invited, or a CRM sync that double-inserts). Two
  // rows sharing an email would let round-robin "pick" a ghost row and skew
  // load balancing. Collapse to one row per identity — email (case-insensitive)
  // when present, otherwise the id — keeping the first (lowest assignedCount,
  // since the query is already ordered ascending) so we still route to the
  // least-loaded live agent. The Lead Routing rotation-order UI reuses this same
  // function so it shows exactly the rows (and survivor per identity) the engine
  // routes to.
  const seen = new Set<string>();
  const deduped: typeof rows = [];
  for (const row of rows) {
    const key = row.email ? `email:${row.email.trim().toLowerCase()}` : `id:${row.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(row);
  }
  return deduped;
}

async function roundRobinRoute(brokerageId: string): Promise<string | null> {
  const allAgents = await getActiveAgents(brokerageId);
  if (allAgents.length === 0) return null;

  const [brokerage] = await db
    .select({ businessHours: brokerages.businessHours })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  const inHours = allAgents.filter((a) =>
    isAgentWithinWorkingHours({
      businessHoursStr: brokerage?.businessHours ?? null,
      workingDays: a.workingDays as number[] | null,
      startHour: a.workingHoursStart,
      endHour: a.workingHoursEnd,
      timezone: a.timezone,
    }),
  );

  const skipped = allAgents.filter((a) => !inHours.find((b) => b.id === a.id));
  if (skipped.length > 0) {
    console.info(
      `[routing] Skipped ${skipped.length} agent(s) outside working hours: ${skipped.map((a) => a.id).join(", ")}`,
    );
  }

  const agents = inHours.length > 0 ? inHours : allAgents;
  if (inHours.length === 0 && allAgents.length > 0) {
    console.info(`[routing] No agents in working hours for brokerage ${brokerageId} — falling back to next-available`);
  }

  if (agents.length === 0) return null;

  const minCount = agents[0].assignedCount;
  const tied = agents.filter((a) => a.assignedCount === minCount);

  const selected = tied[Math.floor(Math.random() * tied.length)];
  return selected.id;
}

function parseBudgetNumber(budget: string | null | undefined): number | null {
  if (!budget) return null;
  const cleaned = budget.replace(/[^0-9.]/g, "");
  const num = parseFloat(cleaned);
  return isNaN(num) ? null : num;
}

function matchCondition(
  condition: RoutingRuleCondition,
  leadData: {
    source?: string | null;
    leadType?: string | null;
    budget?: string | null;
    area?: string | null;
    propertyInterest?: string | null;
    tags?: string[];
    metadata?: Record<string, unknown>;
  }
): boolean {
  const { field, operator, value } = condition;
  const val = value.toLowerCase().trim();

  switch (field) {
    case "source": {
      const src = (leadData.source ?? "").toLowerCase().trim();
      if (operator === "equals") return src === val;
      if (operator === "contains") return src.includes(val);
      return false;
    }
    case "lead_type": {
      const lt = (leadData.leadType ?? (leadData.metadata?.lead_type as string) ?? "").toLowerCase().trim();
      if (operator === "equals") return lt === val;
      if (operator === "contains") return lt.includes(val);
      return false;
    }
    case "budget_min": {
      const budgetNum = parseBudgetNumber(leadData.budget);
      if (budgetNum === null) return false;
      const threshold = parseFloat(val);
      if (isNaN(threshold)) return false;
      return budgetNum >= threshold;
    }
    case "budget_max": {
      const budgetNum = parseBudgetNumber(leadData.budget);
      if (budgetNum === null) return false;
      const threshold = parseFloat(val);
      if (isNaN(threshold)) return false;
      return budgetNum <= threshold;
    }
    case "area":
    case "zip": {
      const location = (leadData.area ?? leadData.propertyInterest ?? "").toLowerCase().trim();
      if (operator === "equals") return location === val;
      if (operator === "contains") return location.includes(val);
      return false;
    }
    case "property_type": {
      const pt = ((leadData.metadata?.property_type as string) ?? leadData.propertyInterest ?? "").toLowerCase().trim();
      if (operator === "equals") return pt === val;
      if (operator === "contains") return pt.includes(val);
      return false;
    }
    case "language": {
      const lang = ((leadData.metadata?.language as string) ?? "").toLowerCase().trim();
      if (operator === "equals") return lang === val;
      if (operator === "contains") return lang.includes(val);
      return false;
    }
    case "tags": {
      const leadTags = (leadData.tags ?? []).map(t => t.toLowerCase().trim());
      if (operator === "equals" || operator === "contains") return leadTags.includes(val);
      if (operator === "in") {
        const vals = val.split(",").map(v => v.trim());
        return vals.some(v => leadTags.includes(v));
      }
      return false;
    }
    default:
      return false;
  }
}

async function rulesBasedRoute(
  brokerageId: string,
  leadId: string,
  fallbackMode: "round-robin" | "broker-only"
): Promise<string | null> {
  const rules = await db
    .select()
    .from(routingRules)
    .where(
      and(
        eq(routingRules.brokerageId, brokerageId),
        eq(routingRules.isActive, true)
      )
    )
    .orderBy(asc(routingRules.priority));

  if (rules.length === 0) {
    if (fallbackMode === "round-robin") return roundRobinRoute(brokerageId);
    return null;
  }

  const [leadRow] = await db
    .select({
      source: leads.source,
      budget: leads.budget,
      propertyInterest: leads.propertyInterest,
      tags: leads.tags,
      metadata: leads.metadata,
    })
    .from(leads)
    .where(eq(leads.id, leadId))
    .limit(1);

  if (!leadRow) {
    if (fallbackMode === "round-robin") return roundRobinRoute(brokerageId);
    return null;
  }

  const leadData = {
    source: leadRow.source,
    leadType: (leadRow.metadata as Record<string, unknown>)?.lead_type as string | undefined,
    budget: leadRow.budget,
    area: (leadRow.metadata as Record<string, unknown>)?.area as string | undefined,
    propertyInterest: leadRow.propertyInterest,
    tags: (leadRow.tags ?? []) as string[],
    metadata: (leadRow.metadata ?? {}) as Record<string, unknown>,
  };

  for (const rule of rules) {
    const rawConditions = rule.conditions;
    const conditions: RoutingRuleCondition[] = Array.isArray(rawConditions) ? rawConditions as RoutingRuleCondition[] : [];
    if (conditions.length === 0) continue;

    const allMatch = conditions.every(c => matchCondition(c, leadData));
    if (allMatch && rule.targetAgentId) {
      const [agent] = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.id, rule.targetAgentId),
            eq(users.brokerageId, brokerageId),
            eq(users.isActive, true)
          )
        )
        .limit(1);

      if (agent) {
        console.info(`[routing] Rule "${rule.name}" matched lead ${leadId} → agent ${agent.id}`);
        return agent.id;
      }
    }
  }

  console.info(`[routing] No rules matched lead ${leadId}, using fallback: ${fallbackMode}`);
  if (fallbackMode === "round-robin") return roundRobinRoute(brokerageId);
  return null;
}

export async function routeLead(
  brokerageId: string,
  leadId: string
): Promise<{ agentId: string | null; mode: RoutingMode; reason: string | null }> {
  const [brokerageRow] = await db
    .select({ routingPaused: brokerages.routingPaused })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (brokerageRow?.routingPaused) {
    console.info(`[routing] Brokerage ${brokerageId} routing is paused — skipping assignment`);
    return { agentId: null, mode: "round-robin", reason: "routing paused" };
  }

  const { mode, fallbackMode } = await getRoutingConfig(brokerageId);

  let agentId: string | null = null;
  let reason: string | null = null;

  switch (mode) {
    case "round-robin":
      agentId = await roundRobinRoute(brokerageId);
      if (!agentId) reason = "no active agents available";
      break;

    case "broker-only":
      // Intentionally unassigned — the broker handles these directly. This is
      // NOT a routing failure, so leave `reason` null.
      agentId = null;
      break;

    case "rules-based":
      agentId = await rulesBasedRoute(brokerageId, leadId, fallbackMode);
      if (!agentId) reason = "no matching routing rule and no fallback agent available";
      break;
  }

  if (agentId) {
    const assigned = await assignLeadToAgent(leadId, agentId);
    if (!assigned) {
      console.info(`[routing] Lead ${leadId} already assigned — skipping`);
      return { agentId: null, mode, reason: "lead already assigned" };
    }
  }

  return { agentId, mode, reason };
}
