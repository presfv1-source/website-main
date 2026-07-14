import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { agentTasks, users } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";
import { getUserByClerkId } from "@/lib/db/queries";
import { requireAgentLeadAccess } from "@/lib/guards";
import { getLeadById } from "@/lib/db/queries";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ leadId: string }> }
) {
  try {
    const session = await getSession();
    if (!session?.userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { leadId } = await params;

    const lead = await getLeadById(leadId);
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session);
    if (accessDeny) return accessDeny;

    const tasks = await db
      .select({
        id: agentTasks.id,
        leadId: agentTasks.leadId,
        agentId: agentTasks.agentId,
        taskType: agentTasks.taskType,
        commitmentDetail: agentTasks.commitmentDetail,
        deadline: agentTasks.deadline,
        status: agentTasks.status,
        escalated: agentTasks.escalated,
        escalatedAt: agentTasks.escalatedAt,
        completionNotes: agentTasks.completionNotes,
        completedAt: agentTasks.completedAt,
        createdAt: agentTasks.createdAt,
        updatedAt: agentTasks.updatedAt,
        agentName: users.name,
      })
      .from(agentTasks)
      .leftJoin(users, eq(agentTasks.agentId, users.id))
      .where(eq(agentTasks.leadId, leadId))
      .orderBy(desc(agentTasks.createdAt));

    return NextResponse.json({ success: true, data: tasks });
  } catch (err) {
    console.error("[agent-tasks/lead/:leadId GET]", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
