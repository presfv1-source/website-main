import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages, leads, getEffectivePolicy } from "@/lib/db/schema";
import { eq, and, inArray } from "drizzle-orm";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { sendSms } from "@/lib/twilio";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { insertMessage } from "@/lib/db/queries";
import { runPostQualificationDownstream } from "@/lib/pipeline/downstream";
import { recordLeadEvent } from "@/lib/events/lead-events";

export const dynamic = "force-dynamic";

const PURSUIT_RECENT_SEND_WINDOW_MS = 2 * 60 * 60 * 1000; // 2h

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const result = await withCronHeartbeat("commitment-timeout", () => processCommitmentTimeouts());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error("[cron/commitment-timeout] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

// Coordination with commitment-pursuit cron (Task #186):
// commitment-pursuit owns the first ~72h of nudges (steps 1–5) for leads in
// `awaiting_commitment` / `reschedule_requested`. This timeout cron is now a
// fallback — it only escalates leads when pursuit has either finished its
// cadence (step >= 5) or is not tracking the lead at all (no step metadata).
// It also covers `reschedule_requested` so a lead that asked to reschedule
// and then went silent cannot sit invisible forever. To prevent duplicate
// outbound SMS, the fallback message is suppressed when pursuit sent any
// nudge within the last 2 hours; the state escalation still runs.
async function processCommitmentTimeouts() {
  const now = Date.now();
  const activeBrokerages = await db.select().from(brokerages);

  let escalated = 0;
  let checked = 0;

  for (const brokerage of activeBrokerages) {
    const policy = getEffectivePolicy(brokerage);
    const thresholdMs = policy.commitmentAttemptWindowMins * 60 * 1000;
    const stale = await db
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.brokerageId, brokerage.id),
          inArray(leads.conversationState, ["awaiting_commitment", "reschedule_requested"]),
        )
      );

    for (const lead of stale) {
      checked++;
      const meta = (lead.metadata ?? {}) as Record<string, unknown>;
      const proposedAt = typeof meta.proposedSlotsAt === "string" ? new Date(meta.proposedSlotsAt).getTime() : null;
      if (!proposedAt) continue;
      if (now - proposedAt < thresholdMs) continue;

      // Defer to pursuit while it still owns the window: pursuit runs steps
      // 1–5 anchored to proposedSlotsAt. Only escalate when pursuit has
      // exhausted its cadence (>=5) or is not tracking the lead at all.
      const pursuitStepRaw = meta.commitmentPursuitStep;
      const pursuitStep = typeof pursuitStepRaw === "number" ? pursuitStepRaw : null;
      if (pursuitStep !== null && pursuitStep < 5) continue;

      const pursuitLastSentRaw = meta.commitmentPursuitLastSentAt;
      const pursuitLastSentAt =
        typeof pursuitLastSentRaw === "string" ? new Date(pursuitLastSentRaw).getTime() : null;
      const pursuitRecentlySent =
        pursuitLastSentAt !== null &&
        Number.isFinite(pursuitLastSentAt) &&
        now - pursuitLastSentAt < PURSUIT_RECENT_SEND_WINDOW_MS;

      const cleanedMeta = { ...meta };
      delete cleanedMeta.proposedSlots;
      delete cleanedMeta.proposedSlotsTimezone;
      delete cleanedMeta.proposedSlotsAt;
      delete cleanedMeta.commitmentPursuitStep;
      delete cleanedMeta.commitmentPursuitLastSentAt;

      // Conditional update — only escalate if lead is STILL in a stuck
      // commitment state (race-safety against a concurrent commit).
      const escalatedAt = new Date();
      const updated = await db.update(leads).set({
        status: "needs_action",
        conversationState: "handed_off",
        conversationStateReason: `No reply to slot offer after ${policy.commitmentAttemptWindowMins}min — escalated`,
        ownershipState: "human_owned",
        ownershipChangedAt: escalatedAt,
        needsActionReason: "no_agent_response",
        metadata: cleanedMeta,
        updatedAt: escalatedAt,
      }).where(and(
        eq(leads.id, lead.id),
        inArray(leads.conversationState, ["awaiting_commitment", "reschedule_requested"]),
      )).returning({ id: leads.id });

      if (updated.length === 0) {
        console.info(`[cron/commitment-timeout] Skipping lead ${lead.id} — state changed during cron`);
        continue;
      }

      await recordLeadEvent({
        leadId: lead.id,
        brokerageId: brokerage.id,
        type: "commitment.canceled",
        actor: "system",
        metadata: {
          reason: "no_response",
          windowMinutes: policy.commitmentAttemptWindowMins,
          proposedAt: new Date(proposedAt).toISOString(),
          fromState: lead.conversationState,
          pursuitStep,
          pursuitRecentlySent,
        },
      });

      if (brokerage.twilioFromNumber && lead.phone && !pursuitRecentlySent) {
        const gate = await canSendOutbound({
          leadId: lead.id,
          brokerageId: brokerage.id,
          sendingNumber: brokerage.twilioFromNumber,
        });
        if (!gate.allowed) {
          console.warn(`[cron/commitment-timeout] gate_drop reason=${gate.reason} brokerageId=${brokerage.id} leadId=${lead.id}`);
        } else {
        const fallback = `No worries if those didn't work — a teammate will reach out shortly to find a time that fits.`;
        try {
          // T107: cron rescue path now passes `messagingServiceSid` along
          // with `from` so the timeout-fallback SMS rides the same A2P
          // routing as the main lead-confirmation send. The from-number
          // requirement (T106) is preserved by the surrounding
          // `brokerage.twilioFromNumber` guard above.
          await sendSms({
            to: lead.phone,
            body: fallback,
            from: brokerage.twilioFromNumber,
            messagingServiceSid: brokerage.twilioMessagingServiceSid,
            leadId: lead.id,
          });
          await insertMessage({
            leadId: lead.id,
            brokerageId: brokerage.id,
            direction: "outbound",
            body: fallback,
            fromNumber: brokerage.twilioFromNumber,
            toNumber: lead.phone,
          });
        } catch (err) {
          console.warn(`[cron/commitment-timeout] Fallback SMS failed for lead ${lead.id}:`, err);
        }
        }
      } else if (pursuitRecentlySent) {
        console.info(
          `[cron/commitment-timeout] Suppressing fallback SMS for lead ${lead.id} — pursuit sent ${Math.round((now - (pursuitLastSentAt ?? now)) / 60000)}min ago`
        );
      }

      await runPostQualificationDownstream({
        leadId: lead.id,
        brokerageId: brokerage.id,
        channel: "sms",
        committed: false,
        escalated: true,
        humanReason: "Lead did not respond to slot offer in time",
        aiSummary: lead.aiSummary ?? undefined,
        downstreamToken: `commitment-timeout:${lead.id}:${proposedAt}`,
      }).catch((err) => console.warn("[cron/commitment-timeout] Downstream failed:", err));

      escalated++;
      console.info(`[cron/commitment-timeout] Escalated lead ${lead.id} (${Math.round((now - proposedAt) / 60000)}min stale)`);
    }
  }

  return { checked, escalated };
}
