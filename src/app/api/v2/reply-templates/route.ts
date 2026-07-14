import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  resolveBrokerage,
  getReplyTemplates,
  seedDefaultReplyTemplates,
  createReplyTemplate,
  updateReplyTemplate,
  deleteReplyTemplate,
} from "@/lib/db/queries";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const brokerage = await resolveBrokerage(session.userId);
  let templates = await getReplyTemplates(brokerage.id);

  if (templates.length === 0) {
    templates = await seedDefaultReplyTemplates(brokerage.id);
  }

  return NextResponse.json({ success: true, data: templates });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const { label, body: templateBody } = body;

  if (!label || !templateBody) {
    return NextResponse.json({ error: "label and body are required" }, { status: 400 });
  }

  const brokerage = await resolveBrokerage(session.userId);
  const existing = await getReplyTemplates(brokerage.id);

  const template = await createReplyTemplate({
    brokerageId: brokerage.id,
    label,
    body: templateBody,
    sortOrder: existing.length,
  });

  return NextResponse.json({ success: true, data: template });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const { id, label, body: templateBody } = body;

  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const brokerage = await resolveBrokerage(session.userId);
  const templates = await getReplyTemplates(brokerage.id);
  const owns = templates.some((t) => t.id === id);
  if (!owns) {
    return NextResponse.json({ error: "Template not found" }, { status: 404 });
  }

  const updates: { label?: string; body?: string } = {};
  if (typeof label === "string") updates.label = label;
  if (typeof templateBody === "string") updates.body = templateBody;

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No fields to update" }, { status: 400 });
  }

  const updated = await updateReplyTemplate(id, updates);
  return NextResponse.json({ success: true, data: updated });
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await req.json();
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const brokerage = await resolveBrokerage(session.userId);
  const templates = await getReplyTemplates(brokerage.id);
  const owns = templates.some((t) => t.id === id);
  if (!owns) {
    return NextResponse.json({ error: "Template not found" }, { status: 404 });
  }

  const deleted = await deleteReplyTemplate(id);
  return NextResponse.json({ success: true, data: deleted });
}
