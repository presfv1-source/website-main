import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages, leads, users, getEffectivePolicy } from "@/lib/db/schema";
import { eq, and, isNotNull, sql } from "drizzle-orm";
import { notifyEscalation } from "@/lib/pipeline/notify";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { recordLeadEvent } from "@/lib/events/lead-events";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const start = Date.now();
    const result = await withCronHeartbeat("escalation", () => processEscalations());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    const elapsed = Date.now() - start;
    console.info(`[cron/escalation] Completed in ${elapsed}ms — escalated=${result.escalated ?? 0}`);
    return NextResponse.json({ success: true, elapsedMs: elapsed, ...result });
  } catch (err) {
    console.error("[cron/escalation] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

async function processEscalations() {
  const brokerageRows = await db
    .select()
    .from(brokerages)
    .where(
      and(
        isNotNull(brokerages.escalationTarget),
        isNotNull(brokerages.escalationMinutes),
        isNotNull(brokerages.twilioFromNumber)
      )
    );

  const eligibleBrokerages = brokerageRows.filter(
    (b) =>
      b.escalationTarget &&
      b.escalationMinutes &&
      b.escalationMinutes > 0 &&
      b.twilioFromNumber &&
      b.notifyEscalationAlerts !== false
  );

  if (eligibleBrokerages.length === 0) {
    return { processed: 0, escalated: 0, message: "No brokerages with escalation configured" };
  }

  let totalProcessed = 0;
  let totalEscalated = 0;

  for (const brokerage of eligibleBrokerages) {
    const nbaFreshnessCutoff = new Date(Date.now() - 8 * 60 * 60 * 1000);

    const escalateLeads = await db
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.brokerageId, brokerage.id),
          sql`${leads.nbaAction} = 'escalate'`,
          sql`${leads.nbaComputedAt} >= ${nbaFreshnessCutoff}`,
          eq(leads.optedOut, false),
        )
      )
      .limit(500);

    const brokeragePolicy = getEffectivePolicy(brokerage);

    for (const lead of escalateLeads) {
      totalProcessed++;

      if (lead.riskLevel === "critical" && !brokeragePolicy.criticalRiskAlertEnabled) {
        console.info(`[cron/escalation] Skipping critical-risk escalation for lead ${lead.id} — criticalRiskAlertEnabled=false`);
        continue;
      }

      // Dedupe per NBA cycle: skip if already escalated and NBA hasn't been
      // recomputed since (prevents owner spam from per-minute cron runs).
      const alreadyEscalated = (lead.metadata as Record<string, unknown>)?.escalatedAt;
      if (alreadyEscalated) {
        try {
          const escalatedTime = new Date(alreadyEscalated as string).getTime();
          const nbaTime = lead.nbaComputedAt ? lead.nbaComputedAt.getTime() : 0;
          if (!isNaN(escalatedTime) && nbaTime <= escalatedTime) continue;
        } catch {
          // invalid timestamp — proceed with escalation
        }
      }

      let agentName: string | undefined;
      if (lead.assignedAgentId) {
        const [agent] = await db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, lead.assignedAgentId))
          .limit(1);
        agentName = agent?.name ?? undefined;
      }

      const ownershipChangedAt = lead.ownershipChangedAt ?? lead.updatedAt;
      const waitingMinutes = Math.round(
        (Date.now() - ownershipChangedAt.getTime()) / 60000
      );

      await notifyEscalation({
        escalationTarget: brokerage.escalationTarget!,
        leadName: lead.name ?? "Unknown",
        leadPhone: lead.phone,
        waitingMinutes,
        assignedAgentName: agentName,
        brokeragePhone: brokerage.twilioFromNumber!,
        messagingServiceSid: brokerage.twilioMessagingServiceSid,
        brokerageId: brokerage.id,
        leadId: lead.id,
        assignedAgentId: lead.assignedAgentId ?? null,
      });

      const existingMetadata = (lead.metadata as Record<string, unknown>) ?? {};
      const reason = lead.assignedAgentId
        ? "no_agent_response"
        : lead.riskLevel === "critical"
        ? "human_review_required"
        : "no_agent_response";
      await db
        .update(leads)
        .set({
          metadata: { ...existingMetadata, escalatedAt: new Date().toISOString() },
          needsActionReason: reason,
          updatedAt: new Date(),
        })
        .where(eq(leads.id, lead.id));

      await recordLeadEvent({
        leadId: lead.id,
        brokerageId: brokerage.id,
        type: "owner.escalated",
        actor: "system",
        metadata: {
          source: "nba_escalate",
          reason,
          assignedAgentId: lead.assignedAgentId,
          waitingMinutes,
          riskLevel: lead.riskLevel,
        },
      });

      totalEscalated++;
      console.info(
        `[cron/escalation] Escalated lead ${lead.id} (${lead.name}) — nbaAction=escalate, waiting ${waitingMinutes}min, assigned to ${agentName ?? "unknown"}`
      );
    }
  }

  return { processed: totalProcessed, escalated: totalEscalated };
}
