import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { agentTasks, leads } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { getUserByClerkId } from "@/lib/db/queries";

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
    const completionNotes = typeof body.notes === "string" ? body.notes.slice(0, 1000) : null;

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
    const isOwnerOrBroker = user.role === "owner" || user.role === "broker" || user.role === "broker_pro";
    if (!isAssignedAgent && !isOwnerOrBroker) {
      return NextResponse.json({ error: "Only the assigned agent or broker/owner can complete this task" }, { status: 403 });
    }

    if (task.status === "completed") {
      return NextResponse.json({ error: "Task already completed" }, { status: 400 });
    }

    if (task.status === "canceled") {
      return NextResponse.json({ error: "Task was canceled" }, { status: 400 });
    }

    const [updated] = await db
      .update(agentTasks)
      .set({
        status: "completed",
        completionNotes,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(agentTasks.id, taskId))
      .returning();

    await db
      .update(leads)
      .set({
        conversationState: "commitment_completed",
        updatedAt: new Date(),
      })
      .where(eq(leads.id, task.leadId));

    return NextResponse.json(
      { success: true, task: updated, _deprecated: "Use PATCH /api/v2/leads/:id with outcomeType for structured outcome reporting." },
      { headers: { "X-Deprecated": "Use PATCH /api/v2/leads/:id with outcomeType" } }
    );
  } catch (err) {
    console.error("[agent-tasks/complete] Error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
