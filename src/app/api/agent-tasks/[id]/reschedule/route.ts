import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { agentTasks, leads } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getUserByClerkId } from "@/lib/db/queries";
import { recordLeadEvent } from "@/lib/events/lead-events";

/**
 * Task #201 — Real reschedule flow.
 *
 * Updates the active commitment task's deadline to a broker-chosen time
 * instead of routing through the generic AI follow-up endpoint. The task
 * stays `pending` so the lead's canonical state remains
 * COMMITTED_ASSIGNED (or COMMITTED_UNASSIGNED if unassigned), and the
 * escalation cron will re-pick the row from its new deadline.
 *
 * Emits a `commitment.rescheduled` lead event with the old and new
 * deadlines so the timeline UI can render the change cleanly.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session?.userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await getUserByClerkId(session.userId);
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const { id: taskId } = await params;
    const body = await req.json().catch(() => ({}));

    const deadlineRaw = body.deadline;
    if (typeof deadlineRaw !== "string" || !deadlineRaw.trim()) {
      return NextResponse.json({ error: "deadline is required" }, { status: 400 });
    }
    const newDeadline = new Date(deadlineRaw);
    if (Number.isNaN(newDeadline.getTime())) {
      return NextResponse.json({ error: "Invalid deadline" }, { status: 400 });
    }
    // Allow a small grace (1 minute) so submitting immediately doesn't
    // race the clock, but block clearly-past times.
    if (newDeadline.getTime() < Date.now() - 60_000) {
      return NextResponse.json({ error: "Deadline must be in the future" }, { status: 400 });
    }

    const notes = typeof body.notes === "string" ? body.notes.slice(0, 1000) : null;

    const [task] = await db
      .select()
      .from(agentTasks)
      .where(eq(agentTasks.id, taskId))
      .limit(1);

    if (!task) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    if (task.brokerageId !== user.brokerageId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const isAssignedAgent = task.agentId === user.id;
    const isOwnerOrBroker =
      user.role === "owner" || user.role === "broker" || user.role === "broker_pro";
    if (!isAssignedAgent && !isOwnerOrBroker) {
      return NextResponse.json(
        { error: "Only the assigned agent or broker/owner can reschedule this task" },
        { status: 403 }
      );
    }

    if (task.status !== "pending" && task.status !== "overdue") {
      return NextResponse.json(
        { error: `Task is ${task.status} and cannot be rescheduled` },
        { status: 400 }
      );
    }

    const oldDeadline = task.deadline;

    // Keep status='pending' so the canonical state stays COMMITTED_*.
    // Reset escalation flags so the escalation cron re-evaluates from
    // the new deadline; clear escalationAt for the same reason.
    const [updated] = await db
      .update(agentTasks)
      .set({
        deadline: newDeadline,
        status: "pending",
        escalationAt: null,
        escalated: false,
        escalatedAt: null,
        secondEscalation: false,
        secondEscalatedAt: null,
        ownerEscalationNotifiedAt: null,
        completionNotes: notes ?? task.completionNotes,
        updatedAt: new Date(),
      })
      .where(eq(agentTasks.id, taskId))
      .returning();

    // Bump the lead row so list views re-sort by recency. The
    // conversationState is intentionally untouched — the lead is still
    // in a committed-pending state, just with a new deadline.
    await db
      .update(leads)
      .set({ updatedAt: new Date() })
      .where(eq(leads.id, task.leadId));

    const actor: "agent" | "broker" | "owner" =
      user.role === "owner"
        ? "owner"
        : user.role === "broker" || user.role === "broker_pro"
          ? "broker"
          : "agent";

    await recordLeadEvent({
      leadId: task.leadId,
      brokerageId: task.brokerageId,
      type: "commitment.rescheduled",
      actor,
      metadata: {
        taskId: task.id,
        oldDeadline: oldDeadline instanceof Date ? oldDeadline.toISOString() : oldDeadline,
        newDeadline: newDeadline.toISOString(),
        notes: notes ?? undefined,
        rescheduledBy: user.id,
      },
    });

    return NextResponse.json({ success: true, task: updated });
  } catch (err) {
    console.error("[agent-tasks/reschedule] Error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
