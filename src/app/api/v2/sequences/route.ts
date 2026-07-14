import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import {
  getSequences,
  createSequence,
  updateSequence,
  deleteSequence,
  getSequenceById,
  resolveBrokerage,
} from "@/lib/db/queries";

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireRole(session, 'broker_pro');
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    const sequences = await getSequences(brokerage.id);

    return NextResponse.json({ success: true, data: sequences });
  } catch (err) {
    console.error("[sequences GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, 'broker_pro');
    if (deny) return deny;

    const body = await request.json().catch(() => null);
    if (!body || !body.name || !Array.isArray(body.steps)) {
      return NextResponse.json(
        { success: false, error: "name and steps[] are required" },
        { status: 400 }
      );
    }

    const brokerage = await resolveBrokerage(session!.userId);
    const sequence = await createSequence({
      brokerageId: brokerage.id,
      name: body.name,
      steps: body.steps,
    });

    return NextResponse.json({ success: true, data: sequence }, { status: 201 });
  } catch (err) {
    console.error("[sequences POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, 'broker_pro');
    if (deny) return deny;

    const body = await request.json().catch(() => null);
    if (!body || !body.id) {
      return NextResponse.json({ success: false, error: "id is required" }, { status: 400 });
    }

    const existing = await getSequenceById(body.id);
    if (!existing) {
      return NextResponse.json({ success: false, error: "Sequence not found" }, { status: 404 });
    }

    const brokerage = await resolveBrokerage(session!.userId);
    if (existing.brokerageId !== brokerage.id) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const updated = await updateSequence(body.id, {
      name: body.name,
      steps: body.steps,
      isActive: body.isActive,
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[sequences PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, 'broker_pro');
    if (deny) return deny;

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "id is required" }, { status: 400 });
    }

    const existing = await getSequenceById(id);
    if (!existing) {
      return NextResponse.json({ success: false, error: "Sequence not found" }, { status: 404 });
    }

    const brokerage = await resolveBrokerage(session!.userId);
    if (existing.brokerageId !== brokerage.id) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    await deleteSequence(id);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[sequences DELETE]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
