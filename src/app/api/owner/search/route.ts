import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db/index";
import { leads, messages, brokerages } from "@/lib/db/schema";
import { like, eq, desc } from "drizzle-orm";

export async function GET(request: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const phone = request.nextUrl.searchParams.get("phone")?.trim();
  if (!phone) {
    return NextResponse.json(
      { success: false, error: { code: "MISSING_PARAM", message: "Phone number required" } },
      { status: 400 }
    );
  }

  const normalizedPhone = phone.replace(/\D/g, "");
  const searchPattern = `%${normalizedPhone}%`;

  const matchingLeads = await db
    .select({
      id: leads.id,
      phone: leads.phone,
      name: leads.name,
      email: leads.email,
      status: leads.status,
      source: leads.source,
      optedOut: leads.optedOut,
      brokerageId: leads.brokerageId,
      brokerageName: brokerages.name,
      aiScore: leads.aiScore,
      aiSummary: leads.aiSummary,
      budget: leads.budget,
      timeline: leads.timeline,
      propertyInterest: leads.propertyInterest,
      createdAt: leads.createdAt,
      updatedAt: leads.updatedAt,
    })
    .from(leads)
    .innerJoin(brokerages, eq(leads.brokerageId, brokerages.id))
    .where(like(leads.phone, searchPattern))
    .orderBy(desc(leads.createdAt))
    .limit(20);

  const leadsWithMessages = await Promise.all(
    matchingLeads.map(async (lead) => {
      const leadMessages = await db
        .select({
          id: messages.id,
          direction: messages.direction,
          body: messages.body,
          fromNumber: messages.fromNumber,
          toNumber: messages.toNumber,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(eq(messages.leadId, lead.id))
        .orderBy(desc(messages.createdAt))
        .limit(30);

      return { ...lead, messages: leadMessages };
    })
  );

  return NextResponse.json({ success: true, data: leadsWithMessages });
}
