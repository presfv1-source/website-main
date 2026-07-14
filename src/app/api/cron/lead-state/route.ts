import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages, leads, messages, agentTasks } from "@/lib/db/schema";
import { eq, and, ne, or, desc, gt, sql } from "drizzle-orm";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { computeNba } from "@/lib/nba/engine";
import { appendNbaHistory, buildNbaHistoryEntry } from "@/lib/nba/history";
import type { Lead } from "@/lib/types";

export const dynamic = "force-dynamic";

const BATCH_SIZE = 100;

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const start = Date.now();
    const result = await withCronHeartbeat("lead-state", () => processLeadStateUpdates());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    const elapsed = Date.now() - start;
    console.info(`[cron/lead-state] Completed in ${elapsed}ms — processed=${result.processed ?? 0}, stale=${result.stale ?? 0}`);
    return NextResponse.json({ success: true, elapsedMs: elapsed, ...result });
  } catch (err) {
    console.error("[cron/lead-state] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

async function processLeadStateUpdates() {
  const activeBrokerages = await db
    .select({
      id: brokerages.id,
      escalationMinutes: brokerages.escalationMinutes,
    })
    .from(brokerages)
    .where(
      and(
        ne(brokerages.subscriptionStatus, "inactive"),
        ne(brokerages.subscriptionStatus, "canceled")
      )
    );

  let processed = 0;
  let updated = 0;
  let routeNow = 0;
  let stale = 0;

  for (const brokerage of activeBrokerages) {
    let lastId: string | null = null;
    let hasMore = true;

    while (hasMore) {
      const page = await db
        .select()
        .from(leads)
        .where(
          and(
            eq(leads.brokerageId, brokerage.id),
            or(
              eq(leads.ownershipState, "ai_owned"),
              eq(leads.ownershipState, "human_owned")
            ),
            ne(leads.status, "converted"),
            ne(leads.status, "dead"),
            ne(leads.status, "do_not_contact"),
            eq(leads.optedOut, false),
            lastId ? gt(leads.id, lastId) : undefined
          )
        )
        .orderBy(leads.id)
        .limit(BATCH_SIZE);

      if (page.length === 0) {
        hasMore = false;
        break;
      }

      for (const lead of page) {
        processed++;

        const leadMessages = await db
          .select()
          .from(messages)
          .where(eq(messages.leadId, lead.id))
          .orderBy(desc(messages.createdAt))
          .limit(50);

        const inboundMessages = leadMessages.filter(m => m.direction === "inbound");
        const lastInbound = inboundMessages[0];
        const lastInboundMinutesAgo = lastInbound?.createdAt
          ? Math.round((Date.now() - lastInbound.createdAt.getTime()) / 60000)
          : null;

        const agentMessages = leadMessages.filter(
          m => m.direction === "outbound" && !m.isAiGenerated && m.sentByUserId
        );
        const lastAgentMsg = agentMessages[0];
        const lastAgentActivityMinutesAgo = lastAgentMsg?.createdAt
          ? Math.round((Date.now() - lastAgentMsg.createdAt.getTime()) / 60000)
          : null;

        const meta = (lead.metadata ?? {}) as Record<string, unknown>;

        const leadForScore: Lead & {
          metadata: Record<string, unknown>;
          propertyInterest?: string;
          conversationState?: string;
          ownershipChangedAt?: Date | null;
          consentedAt?: Date | null;
          consentStatus?: string | null;
        } = {
          id: lead.id,
          name: lead.name ?? "Unknown",
          phone: lead.phone,
          email: lead.email ?? "",
          status: lead.status as Lead["status"],
          source: lead.source ?? "sms",
          intent: typeof meta.intent === "string" ? meta.intent : undefined,
          area: lead.propertyInterest ?? undefined,
          budget: lead.budget ?? undefined,
          timeline: lead.timeline ?? undefined,
          metadata: meta,
          propertyInterest: lead.propertyInterest ?? undefined,
          ownershipState: lead.ownershipState ?? "ai_owned",
          conversationState: lead.conversationState ?? "ai_conversing",
          ownershipChangedAt: lead.ownershipChangedAt ?? null,
          consentedAt: lead.consentedAt ?? null,
          consentStatus: lead.consentStatus ?? null,
        };

        const pendingTaskRows = await db
          .select({ id: agentTasks.id })
          .from(agentTasks)
          .where(
            and(
              eq(agentTasks.leadId, lead.id),
              sql`${agentTasks.status} in ('pending', 'overdue')`
            )
          )
          .limit(1);
        const hasPendingTask = pendingTaskRows.length > 0;

        const nbaResult = computeNba({
          lead: leadForScore,
          messageCount: leadMessages.length,
          inboundCount: inboundMessages.length,
          lastInboundMinutesAgo,
          lastAgentActivityMinutesAgo,
          handoffThreshold: 60,
          escalationMinutes: brokerage.escalationMinutes ?? 30,
          hasPendingTask,
        });

        await db
          .update(leads)
          .set({
            nbaAction: nbaResult.action,
            nbaReason: nbaResult.reason,
            nbaComputedAt: new Date(),
            missingFields: nbaResult.missingFields,
            blockers: nbaResult.blockers,
            riskLevel: nbaResult.riskLevel,
            riskLevelReason: nbaResult.riskLevelReason,
            qualificationPct: nbaResult.qualificationPct,
            updatedAt: new Date(),
          })
          .where(eq(leads.id, lead.id));

        appendNbaHistory(lead.id, buildNbaHistoryEntry(nbaResult.action, nbaResult.reason, nbaResult.riskLevel, nbaResult.qualificationPct)).catch(() => {});

        updated++;

        if (nbaResult.action === "route_now") {
          routeNow++;
          console.info(`[cron/lead-state] Lead ${lead.id} (${lead.name}) → route_now: ${nbaResult.reason}`);
        } else if (nbaResult.action === "mark_stale") {
          stale++;
          console.info(`[cron/lead-state] Lead ${lead.id} (${lead.name}) → mark_stale: ${nbaResult.reason}`);
        }
      }

      lastId = page[page.length - 1].id;
      hasMore = page.length === BATCH_SIZE;
    }
  }

  return {
    processed,
    updated,
    routeNow,
    stale,
    brokerages: activeBrokerages.length,
  };
}
