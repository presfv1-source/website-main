import { NextRequest, NextResponse } from "next/server";
import { getDemoLeadById, getDemoLeads } from "@/lib/demo/data";
import { getDemoEnabled, getSessionToken } from "@/lib/auth";
import { requireAuth, requireRole, requireAgentLeadAccess } from "@/lib/guards";
import { updateLead, deleteLead, getLeadById } from "@/lib/db/queries";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSessionToken(request);
    const deny = requireAuth(session);
    if (deny) return deny;
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const status = body.status as string | undefined;
    const assignedTo = body.assignedTo as string | undefined;

    const demo = await getDemoEnabled(session!);
    if (demo) {
      const leads = getDemoLeads();
      const lead = leads.find((l) => l.id === id) ?? getDemoLeadById(id);
      if (!lead) {
        return NextResponse.json(
          { success: false, error: { code: "NOT_FOUND", message: "Lead not found" } },
          { status: 404 }
        );
      }
      return NextResponse.json({
        success: true,
        data: {
          ...lead,
          ...(status && { status }),
          ...(assignedTo !== undefined && { assignedTo }),
        },
      });
    }

    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Lead not found" } },
        { status: 404 }
      );
    }

    const accessDeny = requireAgentLeadAccess(lead, session!);
    if (accessDeny) return accessDeny;

    const effectiveRole = session!.effectiveRole ?? session!.role;
    if (effectiveRole === "agent" && assignedTo !== undefined) {
      return NextResponse.json(
        { success: false, error: { code: "FORBIDDEN", message: "Agents cannot reassign leads" } },
        { status: 403 }
      );
    }

    const action = body.action as string | undefined;

    if (action === "hand_back_to_ai") {
      const roleDeny = requireRole(session, "broker");
      if (roleDeny) return roleDeny;

      const updated = await updateLead(id, {
        conversationState: "ai_conversing",
        status: "contacted",
      });
      if (!updated) {
        return NextResponse.json(
          { success: false, error: { code: "NOT_FOUND", message: "Lead not found" } },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, data: updated });
    }

    const updateData: Record<string, unknown> = {};
    if (status && ["new", "contacted", "qualified", "assigned", "needs_action", "converted", "dead", "appointment", "closed", "lost"].includes(status)) {
      updateData.status = status;
      if (status === "appointment") {
        updateData.appointmentBookedAt = new Date();
      } else if (status === "closed") {
        updateData.closedWonAt = new Date();
      }
    }
    if (assignedTo !== undefined) updateData.assignedAgentId = assignedTo || null;

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { success: false, error: { code: "VALIDATION_ERROR", message: "No valid fields to update" } },
        { status: 400 }
      );
    }

    const updated = await updateLead(id, updateData as Parameters<typeof updateLead>[1]);
    if (!updated) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Lead not found" } },
        { status: 404 }
      );
    }

    if (updateData.appointmentBookedAt) {
      const { notifyAppointmentBooked } = await import("@/lib/notifications/appointment-booked");
      notifyAppointmentBooked({ leadId: id }).catch((err) =>
        console.error("[leads PATCH] notifyAppointmentBooked failed:", err)
      );
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[leads PATCH]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to update lead" } },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSessionToken();
    const deny = requireRole(session, "broker");
    if (deny) return deny;
    const { id } = await params;

    const demo = await getDemoEnabled(session!);
    if (demo) {
      return NextResponse.json({ success: true, data: { deleted: true } });
    }

    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Lead not found" } },
        { status: 404 }
      );
    }

    const accessDeny = requireAgentLeadAccess(lead, session!);
    if (accessDeny) return accessDeny;

    await deleteLead(id);
    return NextResponse.json({ success: true, data: { deleted: true } });
  } catch (err) {
    console.error("[leads DELETE]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to delete lead" } },
      { status: 500 }
    );
  }
}
