import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getLeadsForBrokerage, searchLeads, getLeadById, resolveBrokerage, NO_MATCH_AGENT_ID } from "@/lib/db/queries";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import { getEntitlements, stripProFieldsFromLeads } from "@/lib/entitlements";
import { requireRole, isSuperAdmin } from "@/lib/guards";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const brokerage = await resolveBrokerage(session.userId);
    const brokerageId = brokerage.id;
    const effectiveRole = session.effectiveRole ?? session.role;
    const entitlements = getEntitlements(effectiveRole);

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || undefined;
    const search = searchParams.get("search") || undefined;
    const viewAll = searchParams.get("view") === "all";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));
    const offset = (page - 1) * limit;

    const isAdmin = isSuperAdmin(session);

    // Fail closed: an agent with no resolvable id filters to nothing rather
    // than falling through to the whole brokerage.
    const agentFilter = effectiveRole === "agent"
      ? (session.dbUserId ?? session.agentId ?? NO_MATCH_AGENT_ID)
      : undefined;

    let data;
    if (viewAll && isAdmin) {
      const { db } = await import("@/lib/db/index");
      const { leads: leadsTable } = await import("@/lib/db/schema");
      const { desc, eq: eqOp, sql } = await import("drizzle-orm");
      const conditions: any[] = [];
      if (status) conditions.push(eqOp(leadsTable.status, status as any));
      data = await db
        .select({
          id: leadsTable.id,
          brokerageId: leadsTable.brokerageId,
          phone: leadsTable.phone,
          name: leadsTable.name,
          email: leadsTable.email,
          source: leadsTable.source,
          status: leadsTable.status,
          assignedAgentId: leadsTable.assignedAgentId,
          aiScore: leadsTable.aiScore,
          aiSummary: leadsTable.aiSummary,
          propertyInterest: leadsTable.propertyInterest,
          createdAt: leadsTable.createdAt,
          updatedAt: leadsTable.updatedAt,
          brokerageName: sql<string>`(SELECT b.name FROM brokerages b WHERE b.id = ${leadsTable.brokerageId})`,
        })
        .from(leadsTable)
        .where(conditions.length ? conditions[0] : undefined)
        .orderBy(desc(leadsTable.createdAt))
        .limit(limit)
        .offset(offset);
    } else if (search) {
      data = await searchLeads(brokerageId, search);
      if (agentFilter) {
        data = data.filter((l: any) => l.assignedAgentId === agentFilter);
      }
    } else {
      data = await getLeadsForBrokerage(brokerageId, { status, limit, offset, agentId: agentFilter });
    }

    const gatedData = stripProFieldsFromLeads(data as Record<string, unknown>[], entitlements);

    return NextResponse.json({ success: true, data: gatedData, meta: { page, limit, viewAll: viewAll && isAdmin } });
  } catch (err) {
    console.error("[leads GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const body = await request.json().catch(() => null);
    if (!body || !body.phone) {
      return NextResponse.json({ success: false, error: "phone is required" }, { status: 400 });
    }

    const brokerage = await resolveBrokerage(session!.userId);
    const brokerageId = brokerage.id;

    const ingestResult = await ingestLeadFromImport({
      brokerageId,
      phone: body.phone,
      name: body.name,
      source: body.source ?? "manual",
      sourceDetail: body.sourceDetail,
      consentStatus: "unknown",
      phoneDedupScope: "global",
      triggerAi: false,
    });

    const lead = await getLeadById(ingestResult.leadId);

    return NextResponse.json({ success: true, data: lead }, { status: 201 });
  } catch (err) {
    console.error("[leads POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
