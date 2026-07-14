import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { leads, ownerAuditLog } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const { id } = await params;
  const body = await request.json();

  const updates: Record<string, unknown> = {};
  const auditActions: string[] = [];

  if (body.optedOut === true) {
    updates.optedOut = true;
    auditActions.push("mark_opted_out");
  }
  if (body.status === "dead") {
    updates.status = "dead";
    auditActions.push("set_stage_closed");
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { success: false, error: { code: "NO_CHANGES", message: "No valid fields to update" } },
      { status: 400 }
    );
  }

  updates.updatedAt = new Date();

  const [lead] = await db.select().from(leads).where(eq(leads.id, id)).limit(1);
  if (!lead) {
    return NextResponse.json(
      { success: false, error: { code: "NOT_FOUND", message: "Lead not found" } },
      { status: 404 }
    );
  }

  await db.update(leads).set(updates).where(eq(leads.id, id));

  for (const action of auditActions) {
    await db.insert(ownerAuditLog).values({
      actorUserId: session!.userId,
      action,
      brokerageId: lead.brokerageId,
      metadata: { leadId: id, changes: updates },
    });
  }

  return NextResponse.json({ success: true });
}
