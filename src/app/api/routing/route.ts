import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { resolveBrokerage, getAgentsForBrokerage } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { users, brokerages, leads, routingRules } from "@/lib/db/schema";
import { eq, and, isNull, sql, asc } from "drizzle-orm";
import { getEntitlements } from "@/lib/entitlements";
import { requireRole } from "@/lib/guards";
import { resolveCommitmentFlowByMode, isValidRoutingMode } from "@/lib/commitment/policy";

export async function GET() {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  try {
    const brokerage = await resolveBrokerage(session!.userId);
    const mode = brokerage?.routingMode ?? "round-robin";
    const fallbackMode = brokerage?.routingFallbackMode ?? "round-robin";
    const commitmentFlowByMode = resolveCommitmentFlowByMode(brokerage?.commitmentFlowByMode);
    const commitmentSystemEnabled = brokerage?.commitmentSystemEnabled !== false;

    const [agentsList, unassignedQualifiedResult, lastRoutedResult, rules] = await Promise.all([
      getAgentsForBrokerage(brokerage.id),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(leads)
        .where(
          and(
            eq(leads.brokerageId, brokerage.id),
            eq(leads.status, "qualified"),
            isNull(leads.assignedAgentId),
          )
        ),
      db
        .select({ last_event: sql<string>`max(${leads.updatedAt})::text` })
        .from(leads)
        .where(
          and(
            eq(leads.brokerageId, brokerage.id),
            eq(leads.status, "assigned"),
          )
        ),
      db
        .select()
        .from(routingRules)
        .where(eq(routingRules.brokerageId, brokerage.id))
        .orderBy(asc(routingRules.priority)),
    ]);

    const activeAgents = agentsList.filter((a: any) => a.isActive).length;

    const normalizedRules = rules.map((r) => ({
      ...r,
      conditions: Array.isArray(r.conditions) ? r.conditions : [],
    }));

    return NextResponse.json({
      success: true,
      data: {
        mode,
        fallbackMode,
        commitmentFlowByMode,
        commitmentSystemEnabled,
        rules: normalizedRules,
        health: {
          active_agents: activeAgents,
          total_agents: agentsList.length,
          unassigned_qualified: unassignedQualifiedResult[0]?.count ?? 0,
          last_routed: lastRoutedResult[0]?.last_event ?? null,
        },
      },
    });
  } catch (err) {
    console.error("[routing GET]", err);
    return NextResponse.json({ success: false, error: { code: "SERVER_ERROR", message: "Failed to load routing" } }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  let body: {
    weights?: Record<string, number>;
    mode?: string;
    fallbackMode?: string;
    commitmentFlowByMode?: Record<string, unknown>;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Invalid JSON" } },
      { status: 400 }
    );
  }

  try {
    const brokerage = await resolveBrokerage(session!.userId);
    if (!brokerage) {
      return NextResponse.json({ success: false, error: { code: "NOT_FOUND", message: "Brokerage not found" } }, { status: 404 });
    }

    const validModes = ["round-robin", "broker-only", "rules-based"];
    if (body.mode && validModes.includes(body.mode)) {
      const entitlements = getEntitlements(session!.effectiveRole ?? session!.role);
      if (body.mode === "rules-based" && !entitlements.canUseAdvancedRouting) {
        return NextResponse.json(
          { success: false, error: { code: "FORBIDDEN", message: "Rules-based routing requires a Pro plan" } },
          { status: 403 }
        );
      }
      await db.update(brokerages).set({ routingMode: body.mode }).where(eq(brokerages.id, brokerage.id));
    }

    if (body.fallbackMode && ["round-robin", "broker-only"].includes(body.fallbackMode)) {
      await db.update(brokerages).set({ routingFallbackMode: body.fallbackMode }).where(eq(brokerages.id, brokerage.id));
    }

    if (body.commitmentFlowByMode && typeof body.commitmentFlowByMode === "object") {
      const sanitized: Partial<Record<"round-robin" | "broker-only" | "rules-based", boolean>> = {};
      for (const [k, v] of Object.entries(body.commitmentFlowByMode)) {
        if (isValidRoutingMode(k) && typeof v === "boolean") {
          sanitized[k] = v;
        }
      }
      await db
        .update(brokerages)
        .set({ commitmentFlowByMode: sanitized })
        .where(eq(brokerages.id, brokerage.id));
    }

    const weights = body.weights;
    if (weights && typeof weights === "object") {
      for (const [agentId, w] of Object.entries(weights)) {
        const n = Number(w);
        if (Number.isNaN(n) || n < 1 || n > 10) continue;
        await db.update(users).set({ routingWeight: n }).where(
          and(eq(users.id, agentId), eq(users.brokerageId, brokerage.id))
        );
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[routing POST]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to save routing" } },
      { status: 500 }
    );
  }
}
