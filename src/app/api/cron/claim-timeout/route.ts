import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages, leads, users } from "@/lib/db/schema";
import { eq, and, isNotNull, sql } from "drizzle-orm";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { createInAppNotification } from "@/lib/notifications/in-app";
import { sendNotificationSms } from "@/lib/notifications/sms-delivery-log";
import { routeLead } from "@/lib/pipeline/routing";
import { recordLeadEvent } from "@/lib/events/lead-events";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const result = await withCronHeartbeat("claim-timeout", () => processClaimTimeouts());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error("[cron/claim-timeout] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

async function processClaimTimeouts() {
  const activeBrokerages = await db
    .select()
    .from(brokerages)
    .where(and(isNotNull(brokerages.twilioFromNumber)));

  let rerouted = 0;
  let checked = 0;

  for (const brokerage of activeBrokerages) {
    const timeoutMinutes = brokerage.claimTimeoutMinutes ?? 10;
    const thresholdMs = timeoutMinutes * 60 * 1000;

    const aiOwnedLeads = await db
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.brokerageId, brokerage.id),
          eq(leads.ownershipState, "ai_owned")
        )
      );

    for (const lead of aiOwnedLeads) {
      const meta = (lead.metadata as Record<string, unknown>) ?? {};
      const claimSentAt = meta.claimSentAt as string | undefined;
      const claimedBy = meta.claimedBy as string | undefined;
      const claimTimedOut = meta.claimTimedOut as boolean | undefined;

      if (!claimSentAt || claimedBy || claimTimedOut) continue;

      checked++;

      const sentTime = new Date(claimSentAt).getTime();
      const elapsed = Date.now() - sentTime;

      if (elapsed < thresholdMs) continue;

      const [lockResult] = await db
        .update(leads)
        .set({
          metadata: {
            ...meta,
            claimTimedOut: true,
            claimTimedOutAt: new Date().toISOString(),
          },
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(leads.id, lead.id),
            eq(leads.ownershipState, "ai_owned"),
            sql`${leads.assignedAgentId} IS NULL`
          )
        )
        .returning({ id: leads.id });

      if (!lockResult) {
        console.info(`[claim-timeout] Lead ${lead.id} already claimed, skipping timeout`);
        continue;
      }

      let routedToAgent: string | null = null;
      try {
        const routing = await routeLead(brokerage.id, lead.id);
        routedToAgent = routing.agentId;
      } catch (err) {
        console.warn(`[claim-timeout] Auto-reroute failed for lead ${lead.id}:`, err);
      }

      if (!routedToAgent) {
        await db
          .update(leads)
          .set({
            status: "needs_action",
            needsActionReason: "claim_timeout",
            updatedAt: new Date(),
          })
          .where(eq(leads.id, lead.id));
      } else {
        await db
          .update(leads)
          .set({
            needsActionReason: null,
            updatedAt: new Date(),
          })
          .where(eq(leads.id, lead.id));
        await recordLeadEvent({
          leadId: lead.id,
          brokerageId: brokerage.id,
          type: "routed",
          actor: "system",
          metadata: { source: "claim_timeout_reroute", agentId: routedToAgent },
        });
      }

      await recordLeadEvent({
        leadId: lead.id,
        brokerageId: brokerage.id,
        type: "owner.escalated",
        actor: "system",
        metadata: {
          source: "claim_timeout",
          reason: "claim_timeout",
          rerouted: !!routedToAgent,
          timeoutMinutes,
        },
      });

      rerouted++;

      const members = await db
        .select()
        .from(users)
        .where(eq(users.brokerageId, brokerage.id));

      const owner = members.find((m) => m.role === "owner");
      const reroutedAgentName = routedToAgent
        ? members.find((m) => m.id === routedToAgent)?.name ?? "an agent"
        : null;

      const statusMsg = routedToAgent
        ? `Automatically assigned to ${reroutedAgentName}.`
        : `No agents available — requires manual review.`;

      if (owner?.phone && (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)) {
        sendNotificationSms({
          purpose: "claim_timeout_owner",
          to: owner.phone,
          body: `⏰ Lead ${lead.name ?? lead.phone} was not claimed within ${timeoutMinutes} min. ${statusMsg}`,
          from: brokerage.twilioFromNumber ?? undefined,
          messagingServiceSid: brokerage.twilioMessagingServiceSid,
          brokerageId: brokerage.id,
          leadId: lead.id,
          recipientUserId: owner.id,
        }).catch((err) =>
          console.error(`[claim-timeout] Failed to notify owner for lead ${lead.id}:`, err)
        );
      }

      if (owner) {
        createInAppNotification({
          userId: owner.id,
          brokerageId: brokerage.id,
          type: "lead_rerouted",
          title: `Claim timeout: ${lead.name ?? lead.phone}`,
          body: `No agent claimed within ${timeoutMinutes} min. ${statusMsg}`,
          leadId: lead.id,
        }).catch(() => {});
      }

      const sentToAgents = meta.claimSentToAgents as string[] | undefined;
      if (sentToAgents && (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)) {
        for (const agentId of sentToAgents) {
          const agent = members.find((m) => m.id === agentId);
          if (agent?.phone) {
            sendNotificationSms({
              purpose: "claim_timeout_agent",
              to: agent.phone,
              body: `Lead ${lead.name ?? lead.phone} claim window expired. ${statusMsg}`,
              from: brokerage.twilioFromNumber ?? undefined,
              messagingServiceSid: brokerage.twilioMessagingServiceSid,
              brokerageId: brokerage.id,
              leadId: lead.id,
              recipientUserId: agent.id,
            }).catch(() => {});
          }
        }
      }
    }
  }

  console.info(`[cron/claim-timeout] Checked ${checked} pending claims, rerouted ${rerouted}`);
  return { checked, rerouted };
}
