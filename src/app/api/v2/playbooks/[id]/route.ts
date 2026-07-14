import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import {
  getPlaybookById,
  updatePlaybook,
  deletePlaybook,
  resolveBrokerage,
} from "@/lib/db/queries";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const { id } = await params;
    const row = await getPlaybookById(id);
    if (!row) {
      return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    }

    const brokerage = await resolveBrokerage(session!.userId);
    if (row.brokerageId !== brokerage.id) {
      return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: row });
  } catch (err) {
    console.error("[playbooks/:id GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const { id } = await params;
    const existing = await getPlaybookById(id);
    if (!existing) {
      return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    }

    const brokerage = await resolveBrokerage(session!.userId);
    if (existing.brokerageId !== brokerage.id) {
      return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ success: false, error: "Invalid body" }, { status: 400 });
    }

    const validTones = ["concierge", "direct", "conversational"];
    const validUrgencies = ["low", "medium", "high"];
    const validCtaStyles = ["soft", "direct", "assumptive"];

    if (body.tone !== undefined && !validTones.includes(body.tone)) {
      return NextResponse.json({ success: false, error: `tone must be one of: ${validTones.join(", ")}` }, { status: 400 });
    }
    if (body.urgency !== undefined && !validUrgencies.includes(body.urgency)) {
      return NextResponse.json({ success: false, error: `urgency must be one of: ${validUrgencies.join(", ")}` }, { status: 400 });
    }
    if (body.ctaStyle !== undefined && !validCtaStyles.includes(body.ctaStyle)) {
      return NextResponse.json({ success: false, error: `ctaStyle must be one of: ${validCtaStyles.join(", ")}` }, { status: 400 });
    }
    if (body.handoffThreshold !== undefined) {
      const ht = Number(body.handoffThreshold);
      if (isNaN(ht) || ht < 0 || ht > 100) {
        return NextResponse.json({ success: false, error: "handoffThreshold must be 0-100" }, { status: 400 });
      }
    }
    if (body.maxFollowUps !== undefined) {
      const mf = Number(body.maxFollowUps);
      if (isNaN(mf) || mf < 0 || mf > 20) {
        return NextResponse.json({ success: false, error: "maxFollowUps must be 0-20" }, { status: 400 });
      }
    }

    const updateData: Record<string, unknown> = {};
    if (body.sourceMatch !== undefined) updateData.sourceMatch = body.sourceMatch;
    if (body.leadTypeMatch !== undefined) updateData.leadTypeMatch = body.leadTypeMatch;
    if (body.displayName !== undefined) updateData.displayName = body.displayName;
    if (body.tone !== undefined) updateData.tone = body.tone;
    if (body.urgency !== undefined) updateData.urgency = body.urgency;
    if (body.maxFollowUps !== undefined) updateData.maxFollowUps = Number(body.maxFollowUps);
    if (body.qualificationFocus !== undefined) updateData.qualificationFocus = body.qualificationFocus;
    if (body.ctaStyle !== undefined) updateData.ctaStyle = body.ctaStyle;
    if (body.handoffThreshold !== undefined) updateData.handoffThreshold = Number(body.handoffThreshold);
    if (body.isActive !== undefined) updateData.isActive = body.isActive;

    const row = await updatePlaybook(id, updateData as any);
    return NextResponse.json({ success: true, data: row });
  } catch (err) {
    console.error("[playbooks/:id PATCH]", err);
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
    const existing = await getPlaybookById(id);
    if (!existing) {
      return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    }

    const brokerage = await resolveBrokerage(session!.userId);
    if (existing.brokerageId !== brokerage.id) {
      return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    }

    await deletePlaybook(id);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[playbooks/:id DELETE]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
