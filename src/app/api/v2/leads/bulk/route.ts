import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { leads as leadsTable, leadStatusEnum, overrideLogs, users } from "@/lib/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { isSuperAdmin, requireAuth } from "@/lib/guards";
import { hasAtLeastRole } from "@/lib/roles";
import { suggestAgentForLeads } from "@/lib/leads/agent-suggestion";

type LeadStatus = (typeof leadStatusEnum.enumValues)[number];
const VALID_STATUS_VALUES = leadStatusEnum.enumValues as readonly LeadStatus[];
function isLeadStatus(value: string): value is LeadStatus {
  return (VALID_STATUS_VALUES as readonly string[]).includes(value);
}

const MAX_BULK = 200;

const VALID_ACTIONS = new Set(["assign", "status", "rescue_queue", "suggest_agent"]);

export async function POST(request: NextRequest) {
  const session = await getSession();
  const authDeny = requireAuth(session);
  if (authDeny) return authDeny;

  const effectiveRole = session!.effectiveRole ?? session!.role;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
  }

  const action = String(body.action ?? "");
  if (!VALID_ACTIONS.has(action)) {
    return NextResponse.json(
      { success: false, error: `Unknown action '${action}'` },
      { status: 400 }
    );
  }

  const leadIds: string[] = Array.isArray(body.leadIds)
    ? body.leadIds.filter((x: unknown): x is string => typeof x === "string" && x.length > 0)
    : [];

  if (leadIds.length === 0) {
    return NextResponse.json({ success: false, error: "leadIds is required" }, { status: 400 });
  }
  if (leadIds.length > MAX_BULK) {
    return NextResponse.json(
      { success: false, error: `Too many leads (max ${MAX_BULK} per call)` },
      { status: 400 }
    );
  }

  // Role guards (per-action). Agents may bulk-change-status on their own leads only;
  // assignment is broker+ only.
  if (action === "assign" && effectiveRole === "agent") {
    return NextResponse.json(
      { success: false, error: "Agents cannot bulk-assign leads" },
      { status: 403 }
    );
  }
  if (action === "rescue_queue" && !isSuperAdmin(session) && !hasAtLeastRole(effectiveRole, "broker")) {
    return NextResponse.json(
      { success: false, error: "Broker access required for rescue queueing" },
      { status: 403 }
    );
  }

  // Fetch all referenced leads in a single query for tenant safety + agent ownership checks.
  const targetLeads = await db
    .select({
      id: leadsTable.id,
      brokerageId: leadsTable.brokerageId,
      assignedAgentId: leadsTable.assignedAgentId,
      status: leadsTable.status,
      source: leadsTable.source,
      nbaAction: leadsTable.nbaAction,
      nbaReason: leadsTable.nbaReason,
      playbookId: leadsTable.playbookId,
      rescueStatus: leadsTable.rescueStatus,
    })
    .from(leadsTable)
    .where(inArray(leadsTable.id, leadIds));

  // Cross-brokerage safety: silently exclude leads outside the caller's tenant
  // (do not even acknowledge their existence). Super-admin bypasses.
  const callerBrokerage = session!.brokerageId ?? null;
  const allowed = targetLeads.filter((l) => {
    if (isSuperAdmin(session)) return true;
    if (!callerBrokerage) return false;
    if (l.brokerageId !== callerBrokerage) return false;
    if (effectiveRole === "agent") {
      return l.assignedAgentId === (session!.dbUserId ?? session!.agentId);
    }
    return true;
  });

  const skipped = leadIds.length - allowed.length;

  if (action === "suggest_agent") {
    const brokerageId = isSuperAdmin(session)
      ? (allowed[0]?.brokerageId ?? null)
      : callerBrokerage;
    if (!brokerageId) {
      return NextResponse.json({ success: true, data: { suggestion: null } });
    }
    const suggestion = await suggestAgentForLeads(
      brokerageId,
      allowed.map((l) => l.id)
    );
    return NextResponse.json({ success: true, data: { suggestion } });
  }

  if (allowed.length === 0) {
    return NextResponse.json(
      { success: false, error: "No accessible leads to update", skipped },
      { status: 403 }
    );
  }

  let updated = 0;
  const allowedIds = allowed.map((l) => l.id);

  if (action === "status") {
    const newStatus = String(body.status ?? "");
    if (!isLeadStatus(newStatus)) {
      return NextResponse.json(
        { success: false, error: `Invalid status '${newStatus}'` },
        { status: 400 }
      );
    }
    const result = await db
      .update(leadsTable)
      .set({
        status: newStatus,
        needsActionReason: newStatus !== "needs_action" ? null : undefined,
        updatedAt: new Date(),
      })
      .where(inArray(leadsTable.id, allowedIds))
      .returning({ id: leadsTable.id });
    updated = result.length;

    // Audit each status change that actually moved the lead
    const audits = allowed
      .filter((l) => l.status !== newStatus)
      .map((l) => ({
        leadId: l.id,
        brokerageId: l.brokerageId,
        userId: session!.dbUserId ?? null,
        overriddenNbaAction: l.nbaAction ?? null,
        overriddenNbaReason: l.nbaReason ?? null,
        humanAction: "status_change_bulk",
        humanActionDetail: `Bulk status change: ${l.status ?? "unknown"} → ${newStatus}`,
        playbookId: l.playbookId ?? null,
        leadSource: l.source ?? null,
      }));
    if (audits.length > 0) {
      await db.insert(overrideLogs).values(audits).catch((err) => {
        console.warn("[leads/bulk] audit log insert failed (non-blocking):", err);
      });
    }
  } else if (action === "assign") {
    const rawAgentId = body.assignedAgentId;
    const agentId: string | null =
      rawAgentId === null || rawAgentId === "none" || rawAgentId === undefined
        ? null
        : String(rawAgentId);

    // Validate target agent belongs to the caller's brokerage (block cross-tenant assignment)
    if (agentId) {
      const [targetAgent] = await db
        .select({ id: users.id, brokerageId: users.brokerageId, isActive: users.isActive })
        .from(users)
        .where(eq(users.id, agentId))
        .limit(1);
      if (!targetAgent) {
        return NextResponse.json(
          { success: false, error: "Target agent not found" },
          { status: 400 }
        );
      }
      if (!isSuperAdmin(session) && targetAgent.brokerageId !== callerBrokerage) {
        return NextResponse.json(
          { success: false, error: "Cannot assign to an agent in another brokerage" },
          { status: 403 }
        );
      }
      if (!targetAgent.isActive) {
        return NextResponse.json(
          { success: false, error: "Target agent is inactive" },
          { status: 400 }
        );
      }
    }

    const note = typeof body.reassignmentNote === "string"
      ? body.reassignmentNote.trim().slice(0, 500)
      : null;

    const result = await db
      .update(leadsTable)
      .set({
        assignedAgentId: agentId,
        assignedAt: agentId ? new Date() : null,
        autoAssigned: false,
        updatedAt: new Date(),
      })
      .where(inArray(leadsTable.id, allowedIds))
      .returning({ id: leadsTable.id });
    updated = result.length;

    // Audit each reassignment that actually changes the agent
    const audits = allowed
      .filter((l) => l.assignedAgentId !== agentId)
      .map((l) => ({
        leadId: l.id,
        brokerageId: l.brokerageId,
        userId: session!.dbUserId ?? null,
        overriddenNbaAction: l.nbaAction ?? null,
        overriddenNbaReason: l.nbaReason ?? null,
        humanAction: "agent_reassignment_bulk",
        humanActionDetail: agentId
          ? `Bulk-assigned to agent ${agentId}${note ? `. Note: ${note}` : ""}`
          : `Bulk-unassigned${note ? `. Note: ${note}` : ""}`,
        playbookId: l.playbookId ?? null,
        leadSource: l.source ?? null,
      }));
    if (audits.length > 0) {
      await db.insert(overrideLogs).values(audits).catch((err) => {
        console.warn("[leads/bulk] audit log insert failed (non-blocking):", err);
      });
    }
  } else if (action === "rescue_queue") {
    const result = await db
      .update(leadsTable)
      .set({
        rescueStatus: "queued",
        updatedAt: new Date(),
      })
      .where(inArray(leadsTable.id, allowedIds))
      .returning({ id: leadsTable.id });
    updated = result.length;

    const audits = allowed.map((l) => ({
      leadId: l.id,
      brokerageId: l.brokerageId,
      userId: session!.dbUserId ?? null,
      overriddenNbaAction: l.nbaAction ?? null,
      overriddenNbaReason: l.nbaReason ?? null,
      humanAction: "sent_to_rescue_bulk",
      humanActionDetail: "Queued for rescue campaign via bulk action",
      playbookId: l.playbookId ?? null,
      leadSource: l.source ?? null,
    }));
    if (audits.length > 0) {
      await db.insert(overrideLogs).values(audits).catch((err) => {
        console.warn("[leads/bulk] audit log insert failed (non-blocking):", err);
      });
    }
  }

  return NextResponse.json({
    success: true,
    data: { updated, skipped, total: leadIds.length },
  });
}
