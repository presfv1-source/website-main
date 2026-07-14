import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages, leads, messages, users, agentTasks, ownershipAuditLog, getEffectivePolicy } from "@/lib/db/schema";
import { eq, and, isNull, sql, asc } from "drizzle-orm";
import { sendSms } from "@/lib/sms";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { notifyEscalation } from "@/lib/pipeline/notify";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";

export const dynamic = "force-dynamic";

const BATCH_SIZE = 100;
const ESCALATION_THROTTLE_MS = 60 * 60 * 1000;

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const result = await withCronHeartbeat("continuity", () => processContinuity());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error("[cron/continuity] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

async function processContinuity() {
  const ninetyMinutesFromNow = new Date(Date.now() + 90 * 60 * 1000);
  const fourHoursAgo = new Date(Date.now() - 4 * 60 * 60 * 1000);

  let totalProcessed = 0;
  let escalated = 0;
  let reEngaged = 0;
  let cursor: string | null = null;
  let hasMore = true;

  const brokerageCache = new Map<string, typeof brokerages.$inferSelect>();
  const agentCache = new Map<string, string | undefined>();

  while (hasMore) {
    type LeadRow = { lead: typeof leads.$inferSelect };

    const whereClause = and(
      sql`${leads.nbaAction} in ('await_agent_response', 'escalate')`,
      isNull(leads.agentFirstReplyAt),
      eq(leads.optedOut, false),
      sql`${leads.nbaComputedAt} >= ${fourHoursAgo}`,
      cursor ? sql`${leads.id} > ${cursor}` : undefined,
    );

    const batch: LeadRow[] = await db
      .select({ lead: leads })
      .from(leads)
      .where(whereClause)
      .orderBy(asc(leads.id))
      .limit(BATCH_SIZE);

    if (batch.length === 0) {
      hasMore = false;
      break;
    }

    const lastRow: LeadRow = batch[batch.length - 1];
    cursor = lastRow.lead.id;
    hasMore = batch.length === BATCH_SIZE;

    for (const { lead } of batch) {
      totalProcessed++;
      const __continuityGate = await canSendOutbound({
        leadId: lead.id,
        brokerageId: lead.brokerageId,
      });
      if (!__continuityGate.allowed) {
        console.warn(`[cron/continuity] gate_drop reason=${__continuityGate.reason} brokerageId=${lead.brokerageId} leadId=${lead.id}`);
        continue;
      }

      let brokerage = brokerageCache.get(lead.brokerageId);
      if (!brokerage) {
        const [b] = await db.select().from(brokerages).where(eq(brokerages.id, lead.brokerageId)).limit(1);
        if (!b) continue;
        brokerage = b;
        brokerageCache.set(lead.brokerageId, b);
      }

      const policy = getEffectivePolicy(brokerage);

      const minutesSinceAssignment = lead.ownershipChangedAt
        ? Math.round((Date.now() - new Date(lead.ownershipChangedAt).getTime()) / 60000)
        : 0;

      if (minutesSinceAssignment < policy.callbackSlaMins) {
        continue;
      }

      let agentName = agentCache.get(lead.assignedAgentId ?? "");
      if (lead.assignedAgentId && !agentCache.has(lead.assignedAgentId)) {
        const [agent] = await db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, lead.assignedAgentId))
          .limit(1);
        agentName = agent?.name ?? undefined;
        agentCache.set(lead.assignedAgentId, agentName);
      }

      const pendingTask = await db
        .select()
        .from(agentTasks)
        .where(
          and(
            eq(agentTasks.leadId, lead.id),
            sql`${agentTasks.status} in ('pending', 'overdue')`,
          )
        )
        .orderBy(asc(agentTasks.deadline))
        .limit(1);

      const task = pendingTask[0] ?? null;
      const taskDeadline = task?.deadline ? new Date(task.deadline) : null;

      const isDeadlineSoon = taskDeadline && taskDeadline <= ninetyMinutesFromNow && taskDeadline > new Date();
      const isDeadlinePassed = taskDeadline && taskDeadline <= new Date();

      const meta = (lead.metadata ?? {}) as Record<string, unknown>;

      if (isDeadlinePassed) {
        if (!policy.aiReEngageAfterHandoffAllowed) {
          console.info(`[cron/continuity] Skipping re-engagement for lead ${lead.id} — aiReEngageAfterHandoffAllowed=false`);
          continue;
        }
        if (!brokerage.twilioFromNumber) continue;

        const continuityKey = "continuitySentAt";
        if (meta[continuityKey]) {
          const sentAt = new Date(meta[continuityKey] as string).getTime();
          if (Date.now() - sentAt < 24 * 60 * 60 * 1000) continue;
        }

        const leadName = lead.name?.split(" ")[0] ?? "there";
        const reCheckBody = `Hi ${leadName}! Just making sure you got connected with someone from our team. If not, reply here and we'll get you set up right away!`;

        let smsSent = false;
        let reCheckSid: string | undefined;
        try {
          const smsResult = await sendSms({
            to: lead.phone,
            body: reCheckBody,
            from: brokerage.twilioFromNumber,
            messagingServiceSid: brokerage.twilioMessagingServiceSid,
            leadId: lead.id,
          });
          smsSent = true;
          reCheckSid = smsResult?.sid;
        } catch (err) {
          console.error(`[cron/continuity] Failed to send re-check SMS to lead ${lead.id}:`, err);
        }

        if (!smsSent) {
          if (brokerage.escalationTarget) {
            await notifyEscalation({
              escalationTarget: brokerage.escalationTarget,
              leadName: lead.name ?? "Unknown",
              leadPhone: lead.phone,
              waitingMinutes: minutesSinceAssignment,
              assignedAgentName: agentName,
              brokeragePhone: brokerage.twilioFromNumber,
              messagingServiceSid: brokerage.twilioMessagingServiceSid,
            }).catch((e) => console.warn(`[cron/continuity] Escalation fallback failed for ${lead.id}:`, e));
          }
          continue;
        }

        await db.insert(messages).values({
          leadId: lead.id,
          brokerageId: lead.brokerageId,
          direction: "outbound",
          body: reCheckBody,
          fromNumber: brokerage.twilioFromNumber,
          toNumber: lead.phone,
          twilioSid: reCheckSid,
          isAiGenerated: true,
        });

        await db
          .update(leads)
          .set({
            ownershipState: "team_queue",
            conversationState: "ai_conversing",
            conversationStateReason: `continuity_re_engaged: nbaAction=${lead.nbaAction}, agent silent ${minutesSinceAssignment}min, task deadline passed`,
            ownershipChangedAt: new Date(),
            metadata: { ...meta, [continuityKey]: new Date().toISOString() },
            updatedAt: new Date(),
          })
          .where(and(eq(leads.id, lead.id), isNull(leads.agentFirstReplyAt)));

        await db.insert(ownershipAuditLog).values({
          leadId: lead.id,
          fromState: lead.ownershipState ?? "human_owned",
          toState: "team_queue",
          notes: `continuity_no_agent_contact: nbaAction=${lead.nbaAction}, agent assigned ${minutesSinceAssignment}min ago, task deadline passed`,
        });

        console.info(`[cron/continuity] Re-engaged lead ${lead.id} (${lead.name}) — nbaAction=${lead.nbaAction}, ${minutesSinceAssignment}min agent silence`);
        reEngaged++;
      } else if (isDeadlineSoon && brokerage.escalationTarget && brokerage.twilioFromNumber) {
        const escalationThrottleKey = "continuityEscalatedAt";
        if (meta[escalationThrottleKey]) {
          const lastEscalated = new Date(meta[escalationThrottleKey] as string).getTime();
          if (Date.now() - lastEscalated < ESCALATION_THROTTLE_MS) continue;
        }

        const commitmentDetail = task?.commitmentDetail ?? null;
        const deadlineLabel = taskDeadline
          ? `${Math.round((taskDeadline.getTime() - Date.now()) / 60000)}min`
          : null;

        const escalationLines = [
          `⚠️ Continuity Alert: Agent hasn't contacted lead`,
          `Lead: ${lead.name ?? "Unknown"} | ${lead.phone}`,
          `NBA State: ${lead.nbaAction}`,
          agentName ? `Assigned to: ${agentName}` : null,
          `Silent for: ${minutesSinceAssignment}min`,
          commitmentDetail ? `Commitment: ${commitmentDetail}` : null,
          deadlineLabel ? `Deadline in: ${deadlineLabel}` : null,
          `Please contact the lead or reassign now.`,
        ].filter(Boolean).join("\n");

        await sendSms({
          to: brokerage.escalationTarget,
          body: escalationLines,
          from: brokerage.twilioFromNumber,
          messagingServiceSid: brokerage.twilioMessagingServiceSid,
        }).catch((err) => console.warn(`[cron/continuity] Escalation SMS failed for ${lead.id}:`, err));

        await db
          .update(leads)
          .set({
            metadata: { ...meta, [escalationThrottleKey]: new Date().toISOString() },
            updatedAt: new Date(),
          })
          .where(eq(leads.id, lead.id));

        console.info(`[cron/continuity] Escalated lead ${lead.id} (${lead.name}) — nbaAction=${lead.nbaAction}, ${minutesSinceAssignment}min silence, deadline within 90min`);
        escalated++;
      }
    }
  }

  return {
    processed: totalProcessed,
    escalated,
    reEngaged,
    message: totalProcessed === 0 ? "No leads requiring continuity action found" : undefined,
  };
}
