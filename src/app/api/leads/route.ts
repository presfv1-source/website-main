import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDemoLeads, getDemoMessages } from "@/lib/demo/data";
import { getDemoEnabled, getSessionToken } from "@/lib/auth";
import { requireAuth, requireRole, requireActiveSubscription, isSuperAdmin } from "@/lib/guards";
import { resolveBrokerage, getLeadsForBrokerage, searchLeads, getLeadById, NO_MATCH_AGENT_ID } from "@/lib/db/queries";
import { getEntitlements } from "@/lib/entitlements";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";

const postSchema = z.object({
  name: z.string().min(1),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().optional(),
  source: z.string().optional(),
  assignedTo: z.string().optional(),
  status: z.enum(["new", "contacted", "qualified", "assigned", "converted", "dead"]).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionToken(request);
    const deny = requireAuth(session);
    if (deny) return deny;
    const subDeny = requireActiveSubscription(session);
    if (subDeny) return subDeny;
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") ?? undefined;
    const source = searchParams.get("source") ?? undefined;
    const agentIdParam = searchParams.get("agentId") ?? undefined;
    const searchQuery = searchParams.get("search") ?? undefined;

    const demo = await getDemoEnabled(session!);
    if (demo) {
      let leads = getDemoLeads();
      if (status && status !== "all") leads = leads.filter((l) => l.status === status);
      if (source && source !== "all") leads = leads.filter((l) => (l.source ?? "").toLowerCase() === source.toLowerCase());
      if (agentIdParam && agentIdParam !== "all") leads = leads.filter((l) => l.assignedTo === agentIdParam);
      if (searchQuery?.trim()) {
        const q = searchQuery.trim().toLowerCase();
        leads = leads.filter(
          (l) =>
            (l.name ?? "").toLowerCase().includes(q) ||
            (l.phone ?? "").includes(q) ||
            (l.email ?? "").toLowerCase().includes(q)
        );
      }
      leads = leads.map((l) => ({
        ...l,
        unreadCount: getDemoMessages(l.id).filter((m) => m.direction === "inbound" && m.read === false).length,
      }));
      return NextResponse.json({ success: true, data: leads });
    }

    const brokerage = await resolveBrokerage(session!.userId);
    const statusFilter = status && status !== "all" ? status : undefined;
    const effectiveRole = session!.effectiveRole ?? session!.role;

    // Fail closed: an agent with no resolvable id filters to nothing rather
    // than falling through to the whole brokerage.
    const agentFilter = effectiveRole === "agent"
      ? (session!.dbUserId ?? session!.agentId ?? NO_MATCH_AGENT_ID)
      : undefined;

    let dbLeads;
    if (searchQuery?.trim()) {
      dbLeads = await searchLeads(brokerage.id, searchQuery.trim());
      if (agentFilter) {
        dbLeads = dbLeads.filter((l: any) => l.assignedAgentId === agentFilter);
      }
    } else {
      dbLeads = await getLeadsForBrokerage(brokerage.id, {
        status: statusFilter,
        limit: 200,
        agentId: agentFilter,
      });
    }

    const entitlements = getEntitlements(effectiveRole);

    let leads = dbLeads.map((l: any) => ({
      id: l.id,
      name: l.name ?? "Unknown",
      phone: l.phone,
      email: l.email ?? "",
      status: l.status ?? "new",
      source: l.source ?? "sms",
      assignedTo: l.assignedAgentId ?? undefined,
      assignedAgentId: l.assignedAgentId,
      brokerageId: l.brokerageId,
      ...(entitlements.canSeeAiScore && { qualificationScore: l.aiScore ?? undefined }),
      ...(entitlements.canSeeAiSummary && { aiSummary: l.aiSummary ?? undefined }),
      budget: l.budget ?? undefined,
      timeline: l.timeline ?? undefined,
      createdAt: l.createdAt?.toISOString(),
      updatedAt: l.updatedAt?.toISOString(),
    }));

    if (source && source !== "all") {
      leads = leads.filter((l: any) => l.source.toLowerCase() === source.toLowerCase());
    }
    if (agentIdParam && agentIdParam !== "all") {
      leads = leads.filter((l: any) => l.assignedTo === agentIdParam);
    }

    return NextResponse.json({ success: true, data: leads });
  } catch (err) {
    console.error("[leads GET]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to fetch leads" } },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionToken(request);
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const body = await request.json().catch(() => ({}));
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: { code: "VALIDATION_ERROR", message: parsed.error.message } },
        { status: 400 }
      );
    }

    const demo = await getDemoEnabled(session!);
    if (demo) {
      return NextResponse.json({ success: true, data: { id: `demo-${Date.now()}`, ...parsed.data } });
    }

    const brokerage = await resolveBrokerage(session!.userId);

    const phone = parsed.data.phone ?? "";
    if (!phone) {
      return NextResponse.json(
        { success: false, error: { code: "VALIDATION_ERROR", message: "Phone number is required" } },
        { status: 400 }
      );
    }

    const result = await ingestLeadFromImport({
      brokerageId: brokerage.id,
      phone,
      name: parsed.data.name,
      email: parsed.data.email || undefined,
      source: parsed.data.source ?? "manual",
      consentStatus: "unknown",
      phoneDedupScope: "global",
      triggerAi: false,
      assignedAgentHint: parsed.data.assignedTo,
    });

    const lead = await getLeadById(result.leadId);
    return NextResponse.json({ success: true, data: lead }, { status: 201 });
  } catch (err) {
    console.error("[leads POST]", err);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to create lead" } },
      { status: 500 }
    );
  }
}
