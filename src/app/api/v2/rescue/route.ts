import { NextRequest, NextResponse } from "next/server";
import { getSession, type Session } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";
import { resolveBrokerage, getLeadById } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { leads, messages, brokerages, rescueCampaignRuns } from "@/lib/db/schema";
import type { InferSelectModel } from "drizzle-orm";

type LeadRow = InferSelectModel<typeof leads>;
type BrokerageRow = InferSelectModel<typeof brokerages>;
import { eq, and, lte, ne, sql, desc, or, isNull, inArray } from "drizzle-orm";
import { hasAtLeastRole } from "@/lib/roles";
import { projectedLeadValue } from "@/lib/rescue/value";
import { computeRescueFunnel, type FunnelLead } from "@/lib/rescue/funnel";
import { getPlaybook, type PlaybookId } from "@/lib/rescue/playbooks";
import { runAiFollowUp } from "@/lib/leads/ai-follow-up";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const ONE_EIGHTY_DAYS_MS = 180 * 24 * 60 * 60 * 1000;

const MAX_BULK_BATCH = 25;
const SMS_COST_CENTS = 1; // ~$0.0079/segment Twilio US, rounded to 1¢

interface LastCampaignMeta {
  playbook?: string;
  sentAt?: string;
  runId?: string;
}

function extractLastCampaign(metadata: unknown): { playbook?: string; sentAt?: string; runId?: string } | null {
  if (!metadata || typeof metadata !== "object") return null;
  const m = metadata as Record<string, unknown>;
  const lc = m.lastRescueCampaign;
  if (!lc || typeof lc !== "object") return null;
  const c = lc as LastCampaignMeta;
  return { playbook: c.playbook, sentAt: c.sentAt, runId: c.runId };
}

function requireRescueAccess(session: Session | null): Response | null {
  if (!session) {
    return Response.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 }
    );
  }
  if (isSuperAdmin(session)) return null;
  const effective = session.effectiveRole ?? session.role;
  if (!hasAtLeastRole(effective, "broker")) {
    return Response.json(
      { success: false, error: { code: "FORBIDDEN", message: "Owner or Broker Pro access required" } },
      { status: 403 }
    );
  }
  return null;
}

function getAgeBucket(lastContactAt: Date | null, createdAt: Date): string {
  const ref = lastContactAt ?? createdAt;
  const age = Date.now() - ref.getTime();
  if (age >= ONE_EIGHTY_DAYS_MS) return "180+";
  if (age >= NINETY_DAYS_MS) return "90-day";
  if (age >= SIXTY_DAYS_MS) return "60-day";
  if (age >= THIRTY_DAYS_MS) return "30-day";
  return "7-day";
}

function getDaysStale(lastContactAt: Date | null, createdAt: Date): number {
  const ref = lastContactAt ?? createdAt;
  return Math.floor((Date.now() - ref.getTime()) / (24 * 60 * 60 * 1000));
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRescueAccess(session);
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    const brokerageId = brokerage.id;

    const { searchParams } = new URL(request.url);
    const bucket = searchParams.get("bucket") || undefined;
    const source = searchParams.get("source") || undefined;
    const status = searchParams.get("status") || undefined;
    const agentId = searchParams.get("agentId") || undefined;
    const rescueStatus = searchParams.get("rescueStatus") || undefined;
    const statsOnlyParam = searchParams.get("statsOnly");
    const statsOnly = statsOnlyParam === "true" || statsOnlyParam === "1";

    const sevenDaysAgo = new Date(Date.now() - SEVEN_DAYS_MS);

    const conditions = [
      eq(leads.brokerageId, brokerageId),
      // Production-only: exclude test/simulator leads. Demo-mode leads
      // (metadata.isDemo='true') stay visible so demo accounts still see rescue data.
      sql`(${leads.isTest} = false OR ${leads.metadata}->>'isDemo' = 'true')`,
      or(
        lte(leads.lastContactAt, sevenDaysAgo),
        and(isNull(leads.lastContactAt), lte(leads.createdAt, sevenDaysAgo))
      ),
      ne(leads.status, "converted"),
      ne(leads.status, "dead"),
    ];

    const staleLeads = await db
      .select()
      .from(leads)
      .where(and(...conditions))
      .orderBy(desc(leads.lastContactAt))
      .limit(500);

    let filtered = staleLeads.map((lead) => {
      const daysStale = getDaysStale(lead.lastContactAt, lead.createdAt);
      const ageBucket = getAgeBucket(lead.lastContactAt, lead.createdAt);
      const projectedValue = projectedLeadValue(lead.budget);
      return { ...lead, daysStale, ageBucket, projectedValue };
    });

    if (bucket) {
      filtered = filtered.filter((l) => l.ageBucket === bucket);
    }
    if (source) {
      filtered = filtered.filter((l) => l.source === source);
    }
    if (status) {
      filtered = filtered.filter((l) => l.status === status);
    }
    if (agentId) {
      filtered = filtered.filter((l) => l.assignedAgentId === agentId);
    }
    if (rescueStatus) {
      filtered = filtered.filter((l) => (l.rescueStatus ?? "not_rescued") === rescueStatus);
    }

    const minValueParam = searchParams.get("minValue");
    const minValue = minValueParam ? parseInt(minValueParam, 10) : null;
    if (minValue && Number.isFinite(minValue) && minValue > 0) {
      filtered = filtered.filter((l) => (l.projectedValue ?? 0) >= minValue);
    }

    const outcomeParam = searchParams.get("outcome");
    if (outcomeParam) {
      if (outcomeParam === "none") {
        filtered = filtered.filter((l) => !l.rescueOutcome);
      } else {
        filtered = filtered.filter((l) => (l.rescueOutcome ?? null) === outcomeParam);
      }
    }

    const sortParam = searchParams.get("sort") ?? "value";
    if (sortParam === "value") {
      filtered.sort((a, b) => (b.projectedValue ?? 0) - (a.projectedValue ?? 0));
    } else if (sortParam === "stale") {
      filtered.sort((a, b) => b.daysStale - a.daysStale);
    }

    const buckets = {
      "7-day": { count: 0, leads: [] as typeof filtered },
      "30-day": { count: 0, leads: [] as typeof filtered },
      "60-day": { count: 0, leads: [] as typeof filtered },
      "90-day": { count: 0, leads: [] as typeof filtered },
      "180+": { count: 0, leads: [] as typeof filtered },
    };

    for (const lead of filtered) {
      const b = lead.ageBucket as keyof typeof buckets;
      if (buckets[b]) {
        buckets[b].count++;
        buckets[b].leads.push(lead);
      }
    }

    const rescueStats = await db
      .select({
        totalRescued: sql<number>`count(*) filter (where ${leads.rescueStatus} in ('rescue_sent', 'reactivated', 'no_response'))::int`,
        reactivated: sql<number>`count(*) filter (where ${leads.rescueStatus} = 'reactivated')::int`,
        rescueSent: sql<number>`count(*) filter (where ${leads.rescueStatus} = 'rescue_sent')::int`,
        noResponse: sql<number>`count(*) filter (where ${leads.rescueStatus} = 'no_response')::int`,
      })
      .from(leads)
      .where(eq(leads.brokerageId, brokerageId));

    const stats = rescueStats[0] ?? { totalRescued: 0, reactivated: 0, rescueSent: 0, noResponse: 0 };
    const reactivationRate = stats.totalRescued > 0
      ? Math.round((stats.reactivated / stats.totalRescued) * 100)
      : 0;

    const funnelLeads = await db
      .select({
        id: leads.id,
        rescueStatus: leads.rescueStatus,
        rescueSentAt: leads.rescueSentAt,
        status: leads.status,
        budget: leads.budget,
      })
      .from(leads)
      .where(eq(leads.brokerageId, brokerageId));

    const reEngagedIds = funnelLeads
      .filter((l) => l.rescueSentAt && ["rescue_sent", "reactivated", "no_response"].includes(l.rescueStatus ?? ""))
      .map((l) => l.id);

    let repliedLeadIds = new Set<string>();
    if (reEngagedIds.length > 0) {
      const repliedRows = await db
        .selectDistinct({ leadId: messages.leadId })
        .from(messages)
        .innerJoin(leads, eq(messages.leadId, leads.id))
        .where(
          and(
            inArray(messages.leadId, reEngagedIds),
            eq(messages.direction, "inbound"),
            sql`${messages.createdAt} > ${leads.rescueSentAt}`,
          ),
        );
      repliedLeadIds = new Set(repliedRows.map((r) => r.leadId));
    }

    const staleFunnelLeads: FunnelLead[] = filtered.map((l) => ({
      id: l.id,
      rescueStatus: l.rescueStatus ?? null,
      rescueSentAt: l.rescueSentAt ?? null,
      status: l.status,
      budget: l.budget,
    }));
    const funnel = computeRescueFunnel(funnelLeads as FunnelLead[], staleFunnelLeads, repliedLeadIds);

    if (statsOnly) {
      return NextResponse.json({
        success: true,
        data: {
          stats: { ...stats, reactivationRate },
          totalStale: filtered.length,
          bucketCounts: {
            "7-day": buckets["7-day"].count,
            "30-day": buckets["30-day"].count,
            "90-day": buckets["90-day"].count,
            "60-day": buckets["60-day"].count,
            "180+": buckets["180+"].count,
          },
          funnel,
        },
      });
    }

    const responseLeads = filtered.map((l) => ({
      id: l.id,
      name: l.name,
      phone: l.phone,
      email: l.email,
      source: l.source,
      status: l.status,
      assignedAgentId: l.assignedAgentId,
      aiScore: l.aiScore,
      lastContactAt: l.lastContactAt?.toISOString() ?? null,
      createdAt: l.createdAt.toISOString(),
      daysStale: l.daysStale,
      ageBucket: l.ageBucket,
      optedOut: l.optedOut,
      consentedAt: l.consentedAt?.toISOString() ?? null,
      rescueStatus: l.rescueStatus ?? "not_rescued",
      rescueSentAt: l.rescueSentAt?.toISOString() ?? null,
      reactivatedAt: l.reactivatedAt?.toISOString() ?? null,
      rescueOutcome: l.rescueOutcome ?? null,
      consentStatus: l.consentStatus,
      budget: l.budget,
      projectedValue: l.projectedValue,
      lastCampaign: extractLastCampaign(l.metadata),
    }));

    return NextResponse.json({
      success: true,
      data: {
        leads: responseLeads,
        bucketCounts: {
          "7-day": buckets["7-day"].count,
          "30-day": buckets["30-day"].count,
          "90-day": buckets["90-day"].count,
            "60-day": buckets["60-day"].count,
            "180+": buckets["180+"].count,
        },
        totalStale: filtered.length,
        stats: { ...stats, reactivationRate },
        funnel,
      },
    });
  } catch (err) {
    console.error("[rescue GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRescueAccess(session);
    if (deny) return deny;

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }

    const brokerage = await resolveBrokerage(session!.userId);

    if (body.action === "bulk_reengage") {
      return handleBulkReengage(body, brokerage, session!);
    }

    const { leadId, playbook } = body;
    if (!leadId) {
      return NextResponse.json({ success: false, error: "leadId is required" }, { status: 400 });
    }

    const lead = await getLeadById(leadId);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    if (lead.brokerageId !== brokerage.id && !isSuperAdmin(session)) {
      return NextResponse.json({ success: false, error: "Access denied" }, { status: 403 });
    }

    const playbookConfig = getPlaybook(playbook);
    const result = await reengageLead(lead, brokerage, playbookConfig?.id ?? null, null);
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    console.error("[rescue POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

async function reengageLead(
  lead: LeadRow,
  brokerage: BrokerageRow,
  playbookId: PlaybookId | null = null,
  campaignRunId: string | null = null,
) {
  const playbookConfig = playbookId ? getPlaybook(playbookId) : null;
  const result = await runAiFollowUp(lead, brokerage, {
    intent: "re_engage",
    extraPromptHint: playbookConfig?.promptHint,
    fallback: playbookConfig?.fallback,
    markRescueSent: true,
    rescueSource: playbookId ?? "manual",
    campaignRunId,
  });

  // Adapt to the legacy rescue response shape so existing UI keeps working.
  return {
    sent: result.sent,
    leadId: result.leadId,
    error: result.sent ? undefined : result.reason,
    reasonCode: result.reasonCode,
    message: result.messagePreview,
    playbook: playbookId,
    projectedValue: result.projectedValue,
  };
}

interface ReengageResult {
  leadId: string;
  sent: boolean;
  error?: string;
  message?: string;
  playbook?: PlaybookId | null;
  projectedValue?: number;
}

interface BulkReengageBody {
  leadIds?: unknown;
  playbook?: unknown;
}

async function handleBulkReengage(body: BulkReengageBody, brokerage: BrokerageRow, session: Session) {
  const { leadIds, playbook } = body;
  if (!Array.isArray(leadIds) || leadIds.length === 0) {
    return NextResponse.json({ success: false, error: "leadIds array is required" }, { status: 400 });
  }

  const playbookConfig = getPlaybook(typeof playbook === "string" ? playbook : null);
  const playbookId: PlaybookId | null = playbookConfig?.id ?? null;

  const truncated = leadIds.length > MAX_BULK_BATCH;
  const processIds = truncated ? leadIds.slice(0, MAX_BULK_BATCH) : leadIds;

  // Pre-create the campaign run so leads can be tagged with its id.
  const triggeredBy = session?.userId ?? "system";
  const runRows = await db
    .insert(rescueCampaignRuns)
    .values({
      brokerageId: brokerage.id,
      playbook: playbookId,
      triggeredBy,
      recipientCount: 0,
      sendCostCents: 0,
    })
    .returning({ id: rescueCampaignRuns.id });
  const runId = runRows[0].id;

  const results: ReengageResult[] = [];

  for (const leadId of processIds) {
    try {
      const lead = await getLeadById(leadId);
      if (!lead) {
        results.push({ leadId, sent: false, error: "Lead not found" });
        continue;
      }

      if (lead.brokerageId !== brokerage.id && !isSuperAdmin(session)) {
        results.push({ leadId, sent: false, error: "Access denied" });
        continue;
      }

      const result = await reengageLead(lead, brokerage, playbookId, runId);
      results.push(result);
    } catch (err) {
      console.error(`[rescue bulk] Error for lead ${leadId}:`, err);
      results.push({ leadId, sent: false, error: "Failed to send" });
    }
  }

  const sent = results.filter((r) => r.sent).length;
  const failed = results.filter((r) => !r.sent).length;
  const sendCostCents = sent * SMS_COST_CENTS;
  const projectedPipelineDollars = results
    .filter((r) => r.sent)
    .reduce((sum, r) => sum + (r.projectedValue ?? 0), 0);

  await db
    .update(rescueCampaignRuns)
    .set({
      recipientCount: sent,
      sendCostCents,
      projectedPipelineDollars,
      updatedAt: new Date(),
    })
    .where(eq(rescueCampaignRuns.id, runId));

  return NextResponse.json({
    success: true,
    data: {
      sent,
      failed,
      total: processIds.length,
      truncated,
      results,
      campaign: {
        runId,
        playbook: playbookId,
        sentCount: sent,
        sendCostCents,
        projectedPipelineDollars,
      },
    },
  });
}
