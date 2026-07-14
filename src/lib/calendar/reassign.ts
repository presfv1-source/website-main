/**
 * Calendar projection moves — keeps the one-live-event invariant when a
 * booked lead changes agents.
 *
 * The booking's source of truth is the `agent_tasks` row. The Google event is
 * only a projection of it onto the assigned agent's individual calendar, so
 * when the assignment changes the projection must MOVE: delete from the old
 * agent's calendar, create on the new agent's (when they have a calendar
 * linked). Two live events for one booking must never exist.
 *
 * Everything here is best-effort and must never throw into the caller —
 * reassignment/escalation must succeed even when Google is down. Failures
 * emit `calendar.error` lead events; successful moves emit `calendar.moved`.
 */

import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { agentTasks, leads, users } from "@/lib/db/schema";
import { getCalendarAvailability } from "./availability";
import { recordLeadEvent } from "@/lib/events/lead-events";

const EVENT_DURATION_MS = 15 * 60 * 1000;

function isRealEventId(id: string | null | undefined): id is string {
  return !!id && !id.startsWith("pending:");
}

export interface MoveTaskCalendarEventInput {
  taskId: string;
  leadId: string;
  brokerageId: string;
  calendarEventId: string | null;
  fromAgentId: string | null;
  toAgentId: string | null;
  deadline: Date;
  commitmentDetail?: string | null;
}

/**
 * Move a single booked task's calendar event from one agent's calendar to
 * another's. No-op when there is no real event to move or the agent didn't
 * actually change. Never throws.
 */
export async function moveTaskCalendarEvent(input: MoveTaskCalendarEventInput): Promise<void> {
  try {
    if (!isRealEventId(input.calendarEventId)) return;
    if (input.fromAgentId === input.toAgentId) return;

    const calendar = getCalendarAvailability();

    // 1. Remove the projection from the old agent's calendar. A failed delete
    //    is logged but does not block creating the new projection — the task
    //    row (not the calendar) is the source of truth, and leaving a stale
    //    event is strictly worse than the transient double we immediately
    //    overwrite below by updating calendarEventId.
    let deleted = true;
    if (input.fromAgentId) {
      const res = await calendar.deleteEvent?.({
        agentId: input.fromAgentId,
        eventId: input.calendarEventId,
      });
      deleted = res?.success ?? true;
    }

    // 2. Create the projection on the new agent's calendar when they have a
    //    calendar linked. When they don't, the booking simply has no
    //    projection until they connect one — same behavior as a fresh booking
    //    for an unlinked agent.
    let newEventId: string | null = null;
    if (input.toAgentId) {
      const connected = await calendar.isConnected(input.brokerageId, input.toAgentId);
      if (connected) {
        const [lead] = await db
          .select({ name: leads.name, phone: leads.phone, aiSummary: leads.aiSummary })
          .from(leads)
          .where(eq(leads.id, input.leadId))
          .limit(1);
        const created = await calendar.createEvent({
          agentId: input.toAgentId,
          title: `Consultation: ${lead?.name ?? "Lead"} — ${lead?.phone ?? ""}`,
          description: `${input.commitmentDetail ?? "Scheduled callback"}\n\nPhone: ${lead?.phone ?? "unknown"}\nNotes: ${lead?.aiSummary ?? "No notes"}\n\nView in LeadHandler: ${process.env.NEXT_PUBLIC_APP_URL || "https://leadhandler.ai"}/app/lead-link?id=${encodeURIComponent(input.leadId)}`,
          startTime: input.deadline,
          endTime: new Date(input.deadline.getTime() + EVENT_DURATION_MS),
        });
        if (created.success && created.eventId) {
          newEventId = created.eventId;
        }
      }
    }

    // 3. Stamp the task with the projection's new home (or null when the new
    //    agent has no calendar). Guard on the old event id so a concurrent
    //    mover doesn't get clobbered.
    await db
      .update(agentTasks)
      .set({ calendarEventId: newEventId, updatedAt: new Date() })
      .where(and(eq(agentTasks.id, input.taskId), eq(agentTasks.calendarEventId, input.calendarEventId)));

    await recordLeadEvent({
      leadId: input.leadId,
      brokerageId: input.brokerageId,
      type: deleted ? "calendar.moved" : "calendar.error",
      actor: "system",
      metadata: {
        taskId: input.taskId,
        fromAgentId: input.fromAgentId,
        toAgentId: input.toAgentId,
        oldEventId: input.calendarEventId,
        newEventId,
        oldEventDeleted: deleted,
      },
    });
  } catch (err) {
    console.warn(
      `[calendar-reassign] moveTaskCalendarEvent failed for task=${input.taskId}:`,
      err instanceof Error ? err.message : err
    );
  }
}

/**
 * Manual reassignment path: a lead's assigned agent changed, so every open
 * (pending/overdue) task on the lead follows the new agent and each booked
 * calendar event moves to the new agent's calendar. Never throws.
 */
export async function moveLeadCalendarEvents(opts: {
  leadId: string;
  newAgentId: string | null;
}): Promise<void> {
  try {
    const openTasks = await db
      .select({
        id: agentTasks.id,
        brokerageId: agentTasks.brokerageId,
        agentId: agentTasks.agentId,
        calendarEventId: agentTasks.calendarEventId,
        deadline: agentTasks.deadline,
        commitmentDetail: agentTasks.commitmentDetail,
      })
      .from(agentTasks)
      .where(
        and(
          eq(agentTasks.leadId, opts.leadId),
          inArray(agentTasks.status, ["pending", "overdue"] as const)
        )
      );

    if (openTasks.length === 0) return;

    // Sanity: when moving TO an agent, make sure the target user actually
    // exists before repointing tasks at them.
    if (opts.newAgentId) {
      const [target] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, opts.newAgentId))
        .limit(1);
      if (!target) {
        console.warn(`[calendar-reassign] target agent ${opts.newAgentId} not found; skipping task moves`);
        return;
      }
    }

    for (const task of openTasks) {
      const previousAgentId = task.agentId;

      // The open task follows the lead's new owner so escalation timers and
      // the agent workspace stay truthful.
      await db
        .update(agentTasks)
        .set({ agentId: opts.newAgentId, updatedAt: new Date() })
        .where(eq(agentTasks.id, task.id));

      await moveTaskCalendarEvent({
        taskId: task.id,
        leadId: opts.leadId,
        brokerageId: task.brokerageId,
        calendarEventId: task.calendarEventId,
        fromAgentId: previousAgentId,
        toAgentId: opts.newAgentId,
        deadline: task.deadline,
        commitmentDetail: task.commitmentDetail,
      });
    }
  } catch (err) {
    console.warn(
      `[calendar-reassign] moveLeadCalendarEvents failed for lead=${opts.leadId}:`,
      err instanceof Error ? err.message : err
    );
  }
}

/**
 * Claim path: a lead that was committed while UNASSIGNED (no agent → no
 * calendar hold was ever created) is now claimed by an agent. For each open
 * task we repoint it to the claimer and make sure a calendar hold exists on
 * their calendar:
 *   - a real event already on another agent's calendar is MOVED, and
 *   - a task that never got an event (the common unassigned-commit case) gets
 *     one CREATED now, so the callback finally lands on a Google calendar.
 * Best-effort; never throws so the claim itself always succeeds.
 */
export async function ensureLeadCalendarForAgent(opts: {
  leadId: string;
  agentId: string;
}): Promise<void> {
  try {
    const openTasks = await db
      .select({
        id: agentTasks.id,
        brokerageId: agentTasks.brokerageId,
        agentId: agentTasks.agentId,
        calendarEventId: agentTasks.calendarEventId,
        deadline: agentTasks.deadline,
        commitmentDetail: agentTasks.commitmentDetail,
      })
      .from(agentTasks)
      .where(
        and(
          eq(agentTasks.leadId, opts.leadId),
          inArray(agentTasks.status, ["pending", "overdue"] as const)
        )
      );
    if (openTasks.length === 0) return;

    const calendar = getCalendarAvailability();
    const connected = await calendar.isConnected(openTasks[0].brokerageId, opts.agentId);

    for (const task of openTasks) {
      const previousAgentId = task.agentId;

      // Repoint the open task to the claiming agent so escalation timers and
      // the agent workspace reflect the new owner.
      if (previousAgentId !== opts.agentId) {
        await db
          .update(agentTasks)
          .set({ agentId: opts.agentId, updatedAt: new Date() })
          .where(eq(agentTasks.id, task.id));
      }

      // A real event already exists (booked under a prior agent) → move it.
      if (isRealEventId(task.calendarEventId)) {
        if (previousAgentId !== opts.agentId) {
          await moveTaskCalendarEvent({
            taskId: task.id,
            leadId: opts.leadId,
            brokerageId: task.brokerageId,
            calendarEventId: task.calendarEventId,
            fromAgentId: previousAgentId,
            toAgentId: opts.agentId,
            deadline: task.deadline,
            commitmentDetail: task.commitmentDetail,
          });
        }
        continue;
      }

      // No real event yet (unassigned-at-commit lead) → create one now that
      // the lead is claimed, when the claimer has a calendar connected.
      if (!connected || !task.deadline) continue;
      const sentinel = `pending:${task.id}`;
      const claim = await db
        .update(agentTasks)
        .set({ calendarEventId: sentinel, updatedAt: new Date() })
        .where(and(eq(agentTasks.id, task.id), isNull(agentTasks.calendarEventId)))
        .returning({ id: agentTasks.id });
      if (claim.length === 0) continue;

      try {
        const [lead] = await db
          .select({ name: leads.name, phone: leads.phone, aiSummary: leads.aiSummary })
          .from(leads)
          .where(eq(leads.id, opts.leadId))
          .limit(1);
        const created = await calendar.createEvent({
          agentId: opts.agentId,
          title: `Consultation: ${lead?.name ?? "Lead"} — ${lead?.phone ?? ""}`,
          description: `${task.commitmentDetail ?? "Scheduled callback"}\n\nPhone: ${lead?.phone ?? "unknown"}\nNotes: ${lead?.aiSummary ?? "No notes"}\n\nView in LeadHandler: ${process.env.NEXT_PUBLIC_APP_URL || "https://leadhandler.ai"}/app/lead-link?id=${encodeURIComponent(opts.leadId)}`,
          startTime: task.deadline,
          endTime: new Date(task.deadline.getTime() + EVENT_DURATION_MS),
        });
        if (created.success && created.eventId) {
          await db
            .update(agentTasks)
            .set({ calendarEventId: created.eventId, updatedAt: new Date() })
            .where(eq(agentTasks.id, task.id));
          console.info(`[calendar-reassign] Created calendar hold on claim for task=${task.id} agent=${opts.agentId}: ${created.eventId}`);
        } else {
          await db
            .update(agentTasks)
            .set({ calendarEventId: null, updatedAt: new Date() })
            .where(and(eq(agentTasks.id, task.id), eq(agentTasks.calendarEventId, sentinel)));
          await recordLeadEvent({
            leadId: opts.leadId,
            brokerageId: task.brokerageId,
            type: "calendar.error",
            actor: "system",
            metadata: {
              taskId: task.id,
              reason: `claim_create_event_failed:${created.success ? "no_event_id" : (created.reason ?? "unknown")}`.slice(0, 240),
            },
          });
        }
      } catch (err) {
        await db
          .update(agentTasks)
          .set({ calendarEventId: null, updatedAt: new Date() })
          .where(and(eq(agentTasks.id, task.id), eq(agentTasks.calendarEventId, sentinel)));
        console.warn(
          `[calendar-reassign] ensureLeadCalendarForAgent create failed for task=${task.id}:`,
          err instanceof Error ? err.message : err
        );
      }
    }
  } catch (err) {
    console.warn(
      `[calendar-reassign] ensureLeadCalendarForAgent failed for lead=${opts.leadId}:`,
      err instanceof Error ? err.message : err
    );
  }
}
