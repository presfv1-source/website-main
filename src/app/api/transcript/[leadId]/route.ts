import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getUserByClerkId } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { leads, messages } from "@/lib/db/schema";
import { eq, asc } from "drizzle-orm";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ leadId: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ data: null }, { status: 401 });
    }

    const user = await getUserByClerkId(session.userId);
    if (!user) {
      return NextResponse.json({ data: null }, { status: 401 });
    }

    const { leadId } = await params;

    const [lead] = await db
      .select()
      .from(leads)
      .where(eq(leads.id, leadId))
      .limit(1);

    if (!lead) {
      return NextResponse.json({ data: null }, { status: 404 });
    }

    if (lead.brokerageId !== user.brokerageId) {
      return NextResponse.json({ data: null }, { status: 404 });
    }

    const leadMessages = await db
      .select({
        id: messages.id,
        direction: messages.direction,
        body: messages.body,
        createdAt: messages.createdAt,
        isAiGenerated: messages.isAiGenerated,
      })
      .from(messages)
      .where(eq(messages.leadId, leadId))
      .orderBy(asc(messages.createdAt));

    const bullets = (lead.qualificationSummary as string[]) ?? [];

    return NextResponse.json({
      data: {
        leadName: lead.name ?? "Unknown",
        leadPhone: lead.phone,
        score: lead.aiScore ?? 0,
        status: lead.status,
        source: lead.source ?? "unknown",
        messages: leadMessages.map((m) => ({
          id: m.id,
          direction: m.direction,
          body: m.body,
          createdAt: m.createdAt?.toISOString() ?? new Date().toISOString(),
          isAiGenerated: m.isAiGenerated ?? false,
        })),
        bullets,
      },
    });
  } catch (err) {
    console.error("[transcript]", err);
    return NextResponse.json({ data: null }, { status: 500 });
  }
}
