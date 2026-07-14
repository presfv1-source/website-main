import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth";
import { requireAuth, requireBrokerOwner } from "@/lib/guards";
import { getLeadById } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { eq, asc } from "drizzle-orm";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSessionToken(request);
    const deny = requireBrokerOwner(session);
    if (deny) return deny;

    const { id } = await params;
    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Lead not found" } },
        { status: 404 }
      );
    }

    if (lead.brokerageId !== session!.brokerageId) {
      return NextResponse.json(
        { success: false, error: { code: "FORBIDDEN", message: "Access denied" } },
        { status: 403 }
      );
    }

    const allMessages = await db
      .select({
        id: messages.id,
        direction: messages.direction,
        body: messages.body,
        fromNumber: messages.fromNumber,
        toNumber: messages.toNumber,
        isAiGenerated: messages.isAiGenerated,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(eq(messages.leadId, id))
      .orderBy(asc(messages.createdAt));

    const { searchParams } = new URL(request.url);
    const format = searchParams.get("format") ?? "json";

    if (format === "csv") {
      const header = "Timestamp,Direction,From,To,AI Generated,Message";
      const rows = allMessages.map((m) => {
        const ts = m.createdAt ? new Date(m.createdAt).toISOString() : "";
        const body = `"${(m.body ?? "").replace(/"/g, '""')}"`;
        return `${ts},${m.direction},${m.fromNumber ?? ""},${m.toNumber ?? ""},${m.isAiGenerated ? "yes" : "no"},${body}`;
      });
      const csv = [header, ...rows].join("\n");
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="lead-${id}-messages.csv"`,
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        leadId: id,
        leadPhone: lead.phone,
        leadName: lead.name,
        consentedAt: lead.consentedAt,
        consentSource: lead.consentSource,
        optedOutAt: lead.optedOutAt,
        exportedAt: new Date().toISOString(),
        messageCount: allMessages.length,
        messages: allMessages.map((m) => ({
          timestamp: m.createdAt ? new Date(m.createdAt).toISOString() : null,
          direction: m.direction,
          from: m.fromNumber,
          to: m.toNumber,
          aiGenerated: m.isAiGenerated,
          body: m.body,
        })),
      },
    });
  } catch (err) {
    console.error("[leads/export]", err);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL", message: "Export failed" } },
      { status: 500 }
    );
  }
}
