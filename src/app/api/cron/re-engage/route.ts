import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages, leads, messages, playbooks } from "@/lib/db/schema";
import { eq, and, lte, ne, asc, desc, isNotNull } from "drizzle-orm";
import { sendSms } from "@/lib/twilio";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { insertMessage } from "@/lib/db/queries";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const GLOBAL_RUN_CAP = 500;

interface GhostRecoveryStep {
  step: number;
  delay: { hours?: number; days?: number };
  buildMessage: (fields: { name?: string; area?: string; budget?: string }) => string;
}

const GHOST_RECOVERY_CADENCE: GhostRecoveryStep[] = [
  {
    step: 1,
    delay: { hours: 3 },
    buildMessage: () =>
      "Quick bump — are you looking to buy or sell? Reply 1 Buy / 2 Sell (takes 2 seconds).",
  },
  {
    step: 2,
    delay: { days: 1 },
    buildMessage: ({ area, budget }) => {
      if (area && budget)
        return `Want me to send 3 matches in ${area} under ${budget}? Or are you just gathering info? Reply 1 Send / 2 Just info`;
      if (area)
        return `Want me to send a few options in ${area}? Reply 1 Yes / 2 Not yet`;
      return "Want me to send a few listings that might fit? Reply 1 Yes / 2 Not yet";
    },
  },
  {
    step: 3,
    delay: { days: 3 },
    buildMessage: () =>
      "Totally fine if timing changed — 1) 0-3 mo 2) 3-12 mo 3) Just browsing. Reply 1/2/3",
  },
  {
    step: 4,
    delay: { days: 7 },
    buildMessage: () =>
      "Last check-in — want me to close your request, or keep you posted? Reply 1 Close / 2 Keep me posted",
  },
];

function getStepCutoff(step: GhostRecoveryStep): Date {
  const now = Date.now();
  const hours = (step.delay.hours ?? 0) + (step.delay.days ?? 0) * 24;
  return new Date(now - hours * 60 * 60 * 1000);
}

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const result = await withCronHeartbeat("re-engage", () => processReEngagement());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error("[re-engage] Error:", err);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

async function processReEngagement() {
  const activeBrokerages = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.reEngagementEnabled, true));

  let sent = 0;
  let skipped = 0;
  let completed = 0;
  let totalProcessed = 0;
  let capReached = false;

  for (const brokerage of activeBrokerages) {
    if (capReached) break;
    if (!brokerage.twilioFromNumber) continue;

    const shortestDelayCutoff = new Date(Date.now() - 3 * 60 * 60 * 1000);

    const staleLeads = await db
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.brokerageId, brokerage.id),
          lte(leads.lastContactAt, shortestDelayCutoff),
          ne(leads.status, "converted"),
          ne(leads.status, "dead"),
          eq(leads.optedOut, false),
          isNotNull(leads.consentedAt)
        )
      )
      .orderBy(asc(leads.lastContactAt))
      .limit(50);

    for (const lead of staleLeads) {
      if (totalProcessed >= GLOBAL_RUN_CAP) {
        capReached = true;
        console.warn(`[re-engage] Global per-run cap of ${GLOBAL_RUN_CAP} reached — stopping`);
        break;
      }
      totalProcessed++;
      const meta = (lead.metadata ?? {}) as Record<string, unknown>;
      const currentStep = typeof meta.ghostRecoveryStep === "number" ? meta.ghostRecoveryStep : 0;

      let maxSteps = GHOST_RECOVERY_CADENCE.length;
      if (lead.playbookId) {
        const [pb] = await db
          .select({ maxFollowUps: playbooks.maxFollowUps })
          .from(playbooks)
          .where(eq(playbooks.id, lead.playbookId))
          .limit(1);
        if (pb?.maxFollowUps != null) {
          maxSteps = Math.min(pb.maxFollowUps, GHOST_RECOVERY_CADENCE.length);
        }
      }

      if (currentStep >= maxSteps) {
        completed++;
        continue;
      }

      const hasAgent = ((meta.has_agent as string) ?? "").toLowerCase();
      if (/yes|already\s*have|working\s*with/i.test(hasAgent)) {
        skipped++;
        continue;
      }

      const intentRaw = ((meta.intent as string) ?? "").toLowerCase();
      if (/not\s*interested|no\s*thanks|cold|dead/i.test(intentRaw)) {
        skipped++;
        continue;
      }

      if (lead.aiScore !== null && lead.aiScore < 10 && currentStep >= 2) {
        skipped++;
        continue;
      }

      const stepDef = GHOST_RECOVERY_CADENCE[currentStep];
      const stepCutoff = getStepCutoff(stepDef);

      const lastOutbound = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.leadId, lead.id),
            eq(messages.direction, "outbound")
          )
        )
        .orderBy(desc(messages.createdAt))
        .limit(1);

      const lastOutboundTime = lastOutbound[0]?.createdAt ?? lead.lastContactAt;
      if (!lastOutboundTime || lastOutboundTime > stepCutoff) {
        skipped++;
        continue;
      }

      const lastInbound = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.leadId, lead.id),
            eq(messages.direction, "inbound")
          )
        )
        .orderBy(desc(messages.createdAt))
        .limit(1);

      if (lastInbound[0] && lastOutbound[0] && lastInbound[0].createdAt > lastOutbound[0].createdAt) {
        skipped++;
        continue;
      }

      const messageBody = stepDef.buildMessage({
        name: lead.name ?? undefined,
        area: lead.propertyInterest ?? undefined,
        budget: lead.budget ?? undefined,
      });

      try {
        const gate = await canSendOutbound({
          leadId: lead.id,
          brokerageId: brokerage.id,
          sendingNumber: brokerage.twilioFromNumber ?? null,
        });
        if (!gate.allowed) {
          console.warn(`[re-engage] gate_drop reason=${gate.reason} brokerageId=${brokerage.id} leadId=${lead.id}`);
          skipped++;
          continue;
        }

        const smsResult = await sendSms({
          from: brokerage.twilioFromNumber,
          to: lead.phone,
          body: messageBody,
          messagingServiceSid: brokerage.twilioMessagingServiceSid,
          leadId: lead.id,
        });

        await insertMessage({
          leadId: lead.id,
          brokerageId: brokerage.id,
          direction: "outbound",
          body: messageBody,
          fromNumber: brokerage.twilioFromNumber,
          toNumber: lead.phone,
          twilioSid: smsResult.sid,
          isAiGenerated: true,
        });

        const nextStep = currentStep + 1;
        await db
          .update(leads)
          .set({
            lastContactAt: new Date(),
            status: lead.status === "new" ? "contacted" : lead.status,
            metadata: {
              ...meta,
              ghostRecoveryStep: nextStep,
              ghostRecoveryLastSentAt: new Date().toISOString(),
            },
            updatedAt: new Date(),
          })
          .where(eq(leads.id, lead.id));

        sent++;
        console.info(`[re-engage] Sent step ${nextStep}/4 to lead ${lead.id}`);
      } catch (err) {
        console.error(`[re-engage] Failed step ${currentStep + 1} for lead ${lead.id}:`, err);
      }
    }
  }

  return { sent, skipped, completed, processed: totalProcessed, capReached, brokerages: activeBrokerages.length };
}
