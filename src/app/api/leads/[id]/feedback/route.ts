import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { leads, users, ownershipAuditLog, overrideLogs } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import { getSessionToken } from "@/lib/auth";
import { requireAuth, requireAgentLeadAccess } from "@/lib/guards";
import { getLeadById } from "@/lib/db/queries";

const VALUE_MAP: Record<string, string> = {
  positive: "good",
  negative: "bad",
  good: "good",
  bad: "bad",
};

async function handleFeedback(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSessionToken(req);
    const deny = requireAuth(session);
    if (deny) return deny;

    const { id } = await params;
    const body = await req.json();
    const raw = body?.feedback;

    const mapped = typeof raw === "string" ? VALUE_MAP[raw] : undefined;
    if (!mapped) {
      return NextResponse.json(
        { error: "feedback must be 'positive', 'negative', 'good', or 'bad'" },
        { status: 400 }
      );
    }

    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session!);
    if (accessDeny) return accessDeny;

    const [updated] = await db
      .update(leads)
      .set({
        agentFeedback: mapped,
        agentFeedbackAt: new Date(),
        feedbackAgentId: session!.dbUserId ?? null,
        updatedAt: new Date(),
      })
      .where(eq(leads.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    if (mapped === "bad" && lead.assignedAgentId) {
      await db
        .update(users)
        .set({
          routingWeight: sql`greatest(1, ${users.routingWeight} - 1)`,
          updatedAt: new Date(),
        })
        .where(eq(users.id, lead.assignedAgentId));

      await db.insert(ownershipAuditLog).values({
        leadId: id,
        changedBy: session!.dbUserId ?? null,
        fromState: lead.ownershipState ?? "human_owned",
        toState: lead.ownershipState ?? "human_owned",
        notes: `negative_agent_feedback: routingWeight decremented for agent ${lead.assignedAgentId}`,
      });

      await db.insert(overrideLogs).values({
        leadId: id,
        brokerageId: lead.brokerageId,
        userId: session!.dbUserId ?? null,
        overriddenNbaAction: lead.nbaAction ?? null,
        overriddenNbaReason: lead.nbaReason ?? null,
        humanAction: "bad_feedback",
        humanActionDetail: `Agent ${lead.assignedAgentId} received negative feedback. routingWeight decremented.`,
        playbookId: lead.playbookId ?? null,
        leadSource: lead.source ?? null,
      }).catch((e) => console.warn("[feedback] override_logs insert failed:", e));
    }

    return NextResponse.json({ success: true, feedback: updated.agentFeedback });
  } catch (err) {
    console.error("[feedback] Error:", err);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  return handleFeedback(req, ctx);
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  return handleFeedback(req, ctx);
}
