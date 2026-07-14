import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { resolveBrokerage } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { routingRules, type RoutingRuleCondition } from "@/lib/db/schema";
import { eq, and, asc } from "drizzle-orm";
import { getEntitlements } from "@/lib/entitlements";
import { requireRole } from "@/lib/guards";

const VALID_FIELDS = ["source", "lead_type", "budget_min", "budget_max", "area", "zip", "property_type", "language", "tags"];
const VALID_OPERATORS = ["equals", "contains", "gte", "lte", "in"];

function validateConditions(conditions: unknown): conditions is RoutingRuleCondition[] {
  if (!Array.isArray(conditions)) return false;
  return conditions.every(
    (c: any) =>
      c &&
      typeof c.field === "string" &&
      VALID_FIELDS.includes(c.field) &&
      typeof c.operator === "string" &&
      VALID_OPERATORS.includes(c.operator) &&
      typeof c.value === "string" &&
      c.value.trim().length > 0
  );
}

export async function GET() {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  try {
    const brokerage = await resolveBrokerage(session!.userId);
    const rules = await db
      .select()
      .from(routingRules)
      .where(eq(routingRules.brokerageId, brokerage.id))
      .orderBy(asc(routingRules.priority));

    const normalizedRules = rules.map((r) => ({
      ...r,
      conditions: Array.isArray(r.conditions) ? r.conditions : [],
    }));

    return NextResponse.json({ success: true, data: normalizedRules });
  } catch (err) {
    console.error("[routing/rules GET]", err);
    return NextResponse.json({ success: false, error: { code: "SERVER_ERROR", message: "Failed to load rules" } }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const entitlements = getEntitlements(session!.effectiveRole ?? session!.role);
  if (!entitlements.canUseAdvancedRouting) {
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Rules-based routing requires a Pro plan" } },
      { status: 403 }
    );
  }

  let body: { name?: string; conditions?: unknown; targetAgentId?: string; priority?: number; isActive?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Invalid JSON" } },
      { status: 400 }
    );
  }

  if (!body.name || typeof body.name !== "string" || body.name.trim().length === 0) {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Rule name is required" } },
      { status: 400 }
    );
  }

  if (!validateConditions(body.conditions)) {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Invalid conditions format" } },
      { status: 400 }
    );
  }

  if (!body.targetAgentId) {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Target agent is required" } },
      { status: 400 }
    );
  }

  try {
    const brokerage = await resolveBrokerage(session!.userId);

    const [rule] = await db
      .insert(routingRules)
      .values({
        brokerageId: brokerage.id,
        name: body.name.trim(),
        conditions: body.conditions as RoutingRuleCondition[],
        targetAgentId: body.targetAgentId,
        priority: body.priority ?? 0,
        isActive: body.isActive ?? true,
      })
      .returning();

    return NextResponse.json({ success: true, data: rule }, { status: 201 });
  } catch (err) {
    console.error("[routing/rules POST]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to create rule" } },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const entitlements = getEntitlements(session!.effectiveRole ?? session!.role);
  if (!entitlements.canUseAdvancedRouting) {
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Rules-based routing requires a Pro plan" } },
      { status: 403 }
    );
  }

  let body: { id: string; name?: string; conditions?: unknown; targetAgentId?: string; priority?: number; isActive?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Invalid JSON" } },
      { status: 400 }
    );
  }

  if (!body.id) {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Rule ID is required" } },
      { status: 400 }
    );
  }

  try {
    const brokerage = await resolveBrokerage(session!.userId);

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (body.name !== undefined) updates.name = body.name.trim();
    if (body.conditions !== undefined) {
      if (!validateConditions(body.conditions)) {
        return NextResponse.json(
          { success: false, error: { code: "BAD_REQUEST", message: "Invalid conditions format" } },
          { status: 400 }
        );
      }
      updates.conditions = body.conditions;
    }
    if (body.targetAgentId !== undefined) updates.targetAgentId = body.targetAgentId;
    if (body.priority !== undefined) updates.priority = body.priority;
    if (body.isActive !== undefined) updates.isActive = body.isActive;

    const [updated] = await db
      .update(routingRules)
      .set(updates)
      .where(
        and(
          eq(routingRules.id, body.id),
          eq(routingRules.brokerageId, brokerage.id)
        )
      )
      .returning();

    if (!updated) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Rule not found" } },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[routing/rules PUT]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to update rule" } },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const entitlements = getEntitlements(session!.effectiveRole ?? session!.role);
  if (!entitlements.canUseAdvancedRouting) {
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Rules-based routing requires a Pro plan" } },
      { status: 403 }
    );
  }

  let body: { id: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Invalid JSON" } },
      { status: 400 }
    );
  }

  if (!body.id) {
    return NextResponse.json(
      { success: false, error: { code: "BAD_REQUEST", message: "Rule ID is required" } },
      { status: 400 }
    );
  }

  try {
    const brokerage = await resolveBrokerage(session!.userId);

    const [deleted] = await db
      .delete(routingRules)
      .where(
        and(
          eq(routingRules.id, body.id),
          eq(routingRules.brokerageId, brokerage.id)
        )
      )
      .returning();

    if (!deleted) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Rule not found" } },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[routing/rules DELETE]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to delete rule" } },
      { status: 500 }
    );
  }
}
