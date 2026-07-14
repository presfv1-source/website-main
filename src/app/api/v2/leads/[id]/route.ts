import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getLeadWithMessages, updateLead, deleteLead, getLeadById } from "@/lib/db/queries";
import { getEntitlements, stripProFieldsFromLead } from "@/lib/entitlements";
import { requireAuth, requireRole, requireAgentLeadAccess } from "@/lib/guards";
import { sendQualificationNotifications } from "@/lib/pipeline/notification-service";
import { notifyManualLeadAssignment } from "@/lib/notifications/assignment";
import { moveLeadCalendarEvents } from "@/lib/calendar/reassign";
import { db } from "@/lib/db";
import { agentTasks, leads as leadsTable, overrideLogs } from "@/lib/db/schema";
import { eq, and, sql } from "drizzle-orm";
import type { DecisionOutcomeEntry } from "@/lib/db/schema";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const lead = await getLeadWithMessages(id);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session);
    if (accessDeny) return accessDeny;

    const entitlements = getEntitlements(session.effectiveRole ?? session.role);
    const gatedLead = stripProFieldsFromLead(lead as Record<string, unknown>, entitlements);

    return NextResponse.json({ success: true, data: gatedLead });
  } catch (err) {
    console.error("[leads/:id GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session);
    if (accessDeny) return accessDeny;

    const body = await request.json().catch(() => ({}));
    const entitlements = getEntitlements(session.effectiveRole ?? session.role);
    const effectiveRole = session.effectiveRole ?? session.role;

    if (effectiveRole === "agent" && body.assignedAgentId !== undefined) {
      return NextResponse.json(
        { success: false, error: "Agents cannot reassign leads" },
        { status: 403 }
      );
    }

    const allowedFields = [
      "name", "email", "phone", "status", "needsActionReason",
      ...(effectiveRole !== "agent" ? ["assignedAgentId"] : []),
      ...(entitlements.canSeeAiScore ? ["aiScore" as const] : []),
      ...(entitlements.canSeeAiSummary ? ["aiSummary" as const] : []),
      "propertyInterest", "budget",
      "timeline", "tags", "metadata", "source", "sourceDetail", "lastViewedAt",
    ] as const;

    const updateData: Record<string, unknown> = {};
    for (const field of allowedFields) {
      if (body[field] !== undefined) {
        updateData[field] = body[field];
      }
    }

    if (updateData.lastViewedAt) {
      updateData.lastViewedAt = new Date(updateData.lastViewedAt as string);
    }

    if (updateData.status && updateData.status !== "needs_action") {
      updateData.needsActionReason = null;
    }

    const VALID_OUTCOME_TYPES = ["converted", "lost", "no_show", "wrong_number", "rescheduled", "referred_out"] as const;
    type OutcomeType = typeof VALID_OUTCOME_TYPES[number];

    const TASK_TYPE_ALLOWED_OUTCOMES: Record<string, OutcomeType[]> = {
      consultation: ["converted", "no_show", "rescheduled", "lost", "referred_out"],
      callback: ["converted", "no_show", "rescheduled", "lost", "wrong_number", "referred_out"],
    };

    let outcomeType: OutcomeType | null = null;
    let validatedTaskId: string | null = null;
    if (body.outcomeType !== undefined) {
      const raw = typeof body.outcomeType === "string" ? body.outcomeType : null;
      if (!raw || !VALID_OUTCOME_TYPES.includes(raw as OutcomeType)) {
        return NextResponse.json(
          { success: false, error: `Invalid outcomeType. Must be one of: ${VALID_OUTCOME_TYPES.join(", ")}` },
          { status: 400 }
        );
      }
      const validatedOutcome = raw as OutcomeType;

      // Support explicit task targeting via agentTaskId; fall back to most-recent active task
      const explicitTaskId = typeof body.agentTaskId === "string" ? body.agentTaskId : null;
      const activeTask = await db.query.agentTasks.findFirst({
        where: and(
          eq(agentTasks.leadId, id),
          sql`${agentTasks.status} in ('pending', 'overdue')`,
          ...(explicitTaskId ? [eq(agentTasks.id, explicitTaskId)] : [])
        ),
        columns: { id: true, taskType: true },
        // Most recent overdue task first; among same-age tasks, prefer by id desc for determinism
        orderBy: (t, { desc: d }) => [d(t.createdAt)],
      });

      if (!activeTask) {
        return NextResponse.json(
          { success: false, error: explicitTaskId
            ? `Task '${explicitTaskId}' not found or not linked to this lead.`
            : "No active linked task found. Outcome reporting requires a pending or overdue agent task."
          },
          { status: 409 }
        );
      }

      if (activeTask.taskType) {
        const allowed = TASK_TYPE_ALLOWED_OUTCOMES[activeTask.taskType];
        if (allowed !== undefined && !allowed.includes(validatedOutcome)) {
          return NextResponse.json(
            { success: false, error: `Outcome '${validatedOutcome}' is not valid for task type '${activeTask.taskType}'` },
            { status: 400 }
          );
        }
        // Unknown task types: all outcomes are allowed (fully-allow by design)
      }

      outcomeType = validatedOutcome;
      validatedTaskId = activeTask.id;
      const resolvedNote = typeof body.outcomeNote === "string" ? body.outcomeNote.trim().slice(0, 1000) : null;
      updateData.outcomeType = outcomeType;
      if (resolvedNote !== null) updateData.outcomeNote = resolvedNote;
    }

    if (outcomeType && !updateData.status) {
      if (outcomeType === "converted") {
        // Task #198 — a "converted" outcome is a terminal Won, so map it
        // to the `converted` status (which canonicalizes to COMPLETED)
        // instead of the historical `committed` value, which left the
        // lead in a committed/active branch and re-exposed Reschedule.
        updateData.status = "converted";
        updateData.needsActionReason = null;
      } else if (outcomeType === "lost" || outcomeType === "wrong_number" || outcomeType === "referred_out") {
        updateData.status = "dead";
        updateData.needsActionReason = null;
      }
    }

    // Task #198 — when a lead is being closed (Won / Lost / opted out)
    // sync canonical-state inputs server-side so downstream surfaces
    // can't drift back into a committed/agent-working state and re-expose
    // Reschedule. Runs after the outcomeType→status mapping so closes
    // triggered via outcome reporting are covered too.
    const CLOSING_STATUSES = new Set([
      "dead",
      "converted",
      "closed",
      "lost",
      "do_not_contact",
    ]);
    if (
      typeof updateData.status === "string" &&
      CLOSING_STATUSES.has(updateData.status as string)
    ) {
      updateData.conversationState = "closed";
      updateData.ownershipState = "closed";
      const existingMeta =
        (updateData.metadata as Record<string, unknown> | undefined) ??
        ((lead.metadata ?? {}) as Record<string, unknown>);
      if (existingMeta && "committedAt" in existingMeta) {
        const { committedAt: _dropped, ...restMeta } = existingMeta;
        updateData.metadata = restMeta;
      }
    }

    if (outcomeType === "converted") {
      try {
        const { attributeRescueClosed } = await import("@/lib/rescue/attribution");
        await attributeRescueClosed({ id: lead.id });
      } catch (err) {
        console.warn("[leads outcome] rescue closed attribution failed:", err instanceof Error ? err.message : err);
      }
    }

    if (typeof body.reassignmentNote === "string") {
      const existingMeta = (lead.metadata ?? {}) as Record<string, unknown>;
      const note = body.reassignmentNote.trim();
      if (note) {
        updateData.metadata = { ...existingMeta, reassignmentNote: note.slice(0, 500) };
      } else {
        const { reassignmentNote: _removed, ...restMeta } = existingMeta;
        updateData.metadata = restMeta;
      }
    } else if (
      body.assignedAgentId !== undefined &&
      body.assignedAgentId !== lead.assignedAgentId &&
      body.reassignmentNote === undefined
    ) {
      // Agent actually changing and no new note provided: clear stale context from previous assignment
      const existingMeta = (updateData.metadata ?? lead.metadata ?? {}) as Record<string, unknown>;
      const { reassignmentNote: _cleared, ...cleanMeta } = existingMeta;
      updateData.metadata = cleanMeta;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ success: false, error: "No valid fields to update" }, { status: 400 });
    }

    const previousStatus = lead.status;

    let updated: Awaited<ReturnType<typeof updateLead>>;

    if (outcomeType) {
      const taskStatusMap: Record<OutcomeType, "completed" | "no_show" | "rescheduled"> = {
        converted: "completed",
        lost: "completed",
        referred_out: "completed",
        wrong_number: "completed",
        no_show: "no_show",
        rescheduled: "rescheduled",
      };
      const newTaskStatus = taskStatusMap[outcomeType];
      const resolvedOutcomeNote = typeof updateData.outcomeNote === "string" ? updateData.outcomeNote : null;

      updated = await db.transaction(async (tx) => {
        const [updatedRow] = await tx
          .update(leadsTable)
          .set({ ...updateData, updatedAt: new Date() } as typeof leadsTable.$inferInsert)
          .where(eq(leadsTable.id, id))
          .returning();

        // Close exactly the validated task (by ID) to avoid touching unrelated concurrent tasks
        if (validatedTaskId) {
          await tx
            .update(agentTasks)
            .set({
              status: newTaskStatus,
              outcomeType,
              outcomeNote: resolvedOutcomeNote,
              completionNotes: resolvedOutcomeNote,
              completedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(agentTasks.id, validatedTaskId));
        }

        return updatedRow ?? null;
      });
    } else {
      updated = await updateLead(id, updateData as Parameters<typeof updateLead>[1]);
    }

    if (!updated) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    if (outcomeType) {
      const pairingOutcomes = ["converted", "lost", "no_show"] as const;
      if (pairingOutcomes.includes(outcomeType as typeof pairingOutcomes[number])) {
        const mostRecent = (lead.nbaHistory ?? []).find(
          (e) => e.action === "route_now" || e.action === "secure_commitment"
        );
        if (mostRecent) {
          const outcomeEntry: DecisionOutcomeEntry = {
            nbaAction: mostRecent.action,
            nbaReason: mostRecent.reason,
            nbaComputedAt: mostRecent.computedAt,
            outcomeType,
            elapsedMs: Date.now() - new Date(mostRecent.computedAt).getTime(),
            recordedAt: new Date().toISOString(),
          };
          db.update(leadsTable).set({
            decisionOutcomes: sql`COALESCE(${leadsTable.decisionOutcomes}, '[]'::jsonb) || ${JSON.stringify(outcomeEntry)}::jsonb`,
            updatedAt: new Date(),
          }).where(eq(leadsTable.id, id)).catch(() => {});
        }
      }

      const nbaRecommendedNext = lead.nbaAction;
      const outcomeContradictsNba =
        (nbaRecommendedNext === "route_now" && outcomeType === "no_show") ||
        (nbaRecommendedNext === "secure_commitment" && outcomeType === "lost") ||
        outcomeType === "wrong_number" ||
        outcomeType === "referred_out";
      if (outcomeContradictsNba) {
        db.insert(overrideLogs).values({
          leadId: id,
          brokerageId: lead.brokerageId,
          userId: session.dbUserId ?? null,
          overriddenNbaAction: lead.nbaAction ?? null,
          overriddenNbaReason: lead.nbaReason ?? null,
          humanAction: "outcome_reported",
          humanActionDetail: `Outcome: ${outcomeType} contradicted NBA=${nbaRecommendedNext ?? "none"}${updateData.outcomeNote ? `. Note: ${updateData.outcomeNote}` : ""}`,
          playbookId: lead.playbookId ?? null,
          leadSource: lead.source ?? null,
        }).catch(() => {});
      }
    }

    if (body.assignedAgentId !== undefined && body.assignedAgentId !== lead.assignedAgentId && body.assignedAgentId !== null) {
      db.insert(overrideLogs).values({
        leadId: id,
        brokerageId: lead.brokerageId,
        userId: session.dbUserId ?? null,
        overriddenNbaAction: lead.nbaAction ?? null,
        overriddenNbaReason: lead.nbaReason ?? null,
        humanAction: "agent_reassignment",
        humanActionDetail: `Broker manually assigned agent ${body.assignedAgentId} (was: ${lead.assignedAgentId ?? "unassigned"})`,
        playbookId: lead.playbookId ?? null,
        leadSource: lead.source ?? null,
      }).catch(() => {});
    }

    const willFireQualification =
      updateData.status === "qualified" && previousStatus !== "qualified";
    if (willFireQualification) {
      sendQualificationNotifications(id).catch((err) => {
        console.error("[leads/:id PATCH] sendQualificationNotifications failed:", err);
      });
    }

    if (
      body.assignedAgentId !== undefined &&
      body.assignedAgentId !== lead.assignedAgentId &&
      body.assignedAgentId !== null &&
      !willFireQualification
    ) {
      notifyManualLeadAssignment({
        leadId: id,
        newAgentId: body.assignedAgentId as string,
        previousAgentId: lead.assignedAgentId ?? null,
        actorUserId: session.dbUserId ?? null,
      }).catch((err) => {
        console.error("[leads/:id PATCH] notifyManualLeadAssignment failed:", err);
      });
    }

    // The lead changed hands: open tasks follow the new agent and any booked
    // calendar event moves to the new agent's calendar (one live event per
    // booking, always on the current owner's calendar). Fire-and-forget —
    // reassignment must not fail because Google Calendar is unreachable.
    if (body.assignedAgentId !== undefined && body.assignedAgentId !== lead.assignedAgentId) {
      moveLeadCalendarEvents({
        leadId: id,
        newAgentId: (body.assignedAgentId as string | null) ?? null,
      }).catch((err) => {
        console.error("[leads/:id PATCH] moveLeadCalendarEvents failed:", err);
      });
    }

    if (updateData.status && updateData.status !== previousStatus && lead.externalLeadId && lead.source) {
      const provider = lead.source === "followupboss" ? "followupboss" : lead.source;
      import("@/lib/integrations/crm-sync").then(({ pushStatusToCrm }) => {
        pushStatusToCrm(lead.brokerageId, provider, lead.externalLeadId!, updateData.status as string).catch((err) =>
          console.warn("[leads/:id PATCH] CRM status sync failed (non-blocking):", err)
        );
      }).catch(() => {});
    }

    const gatedUpdated = stripProFieldsFromLead(updated as Record<string, unknown>, entitlements);

    return NextResponse.json({ success: true, data: gatedUpdated });
  } catch (err) {
    console.error("[leads/:id PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const { id } = await params;

    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session!);
    if (accessDeny) return accessDeny;

    const deleted = await deleteLead(id);
    if (!deleted) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: { deleted: true } });
  } catch (err) {
    console.error("[leads/:id DELETE]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
