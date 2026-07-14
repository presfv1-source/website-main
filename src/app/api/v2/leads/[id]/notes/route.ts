import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getLeadNotes, createLeadNote, getLeadById, getUserByClerkId } from "@/lib/db/queries";
import { requireAuth, requireAgentLeadAccess } from "@/lib/guards";

export async function GET(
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

    const notes = await getLeadNotes(id);

    return NextResponse.json({ success: true, data: notes });
  } catch (err) {
    console.error("[notes GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || !body.content || typeof body.content !== "string" || !body.content.trim()) {
      return NextResponse.json({ success: false, error: "content is required" }, { status: 400 });
    }

    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session);
    if (accessDeny) return accessDeny;

    const dbUser = await getUserByClerkId(session.userId);
    if (!dbUser) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }

    const note = await createLeadNote({
      leadId: id,
      brokerageId: lead.brokerageId,
      userId: dbUser.id,
      content: body.content.trim(),
    });

    if (lead.externalLeadId && lead.source) {
      const provider = lead.source === "followupboss" ? "followupboss" : lead.source;
      import("@/lib/integrations/crm-sync").then(({ pushNoteTocrm }) => {
        pushNoteTocrm(lead.brokerageId, provider, lead.externalLeadId!, body.content.trim()).catch((err) =>
          console.warn("[notes POST] CRM note sync failed (non-blocking):", err)
        );
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      data: { ...note, userName: session.name ?? dbUser.name ?? dbUser.email },
    }, { status: 201 });
  } catch (err) {
    console.error("[notes POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
