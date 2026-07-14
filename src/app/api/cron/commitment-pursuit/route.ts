/**
 * Commitment-pursuit cron — Gap 2 from the Hands-Off Workflow Audit.
 *
 * Schedule: GET /api/cron/commitment-pursuit every 15 minutes with
 *   `Authorization: Bearer $CRON_SECRET`
 *
 * Purpose: when a lead has been offered callback slots (initial qualify OR
 * post-reschedule) and goes silent, run an SMS pursuit cadence anchored to
 * `metadata.proposedSlotsAt`. After 5 escalating touches the lead is moved
 * to `status='needs_action'` and the brokerage owner is notified — we never
 * just go silent for days.
 *
 * Cadence (from proposedSlotsAt, hard cap 5 outbound pursuit messages):
 *   +30m  step 1 — soft check
 *   +2h   step 2 — refresh & re-offer fresh slots
 *   +24h  step 3 — different angle (assigned agent name, human tone)
 *   +48h  step 4 — escalation SMS ("I'll have {agent} reach out personally")
 *   +72h  step 5 — FINAL: status=needs_action + owner notify, NO 6th SMS
 *
 * Counter keys (new — never mixed with `ghostRecoveryStep`):
 *   metadata.commitmentPursuitStep        : number 0..5
 *   metadata.commitmentPursuitLastSentAt  : ISO string
 *
 * A new slot offer (which refreshes `proposedSlotsAt`) resets the counter
 * to 0 — both `offerFreshSlotsAroundHint` and the keyword reschedule path
 * in `confirmation-sms.ts` drop the counters when they write new slots,
 * and an inbound newer than the latest outbound here also resets to 0.
 */

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { brokerages, leads, messages, users } from "@/lib/db/schema";
import { eq, and, or, desc, isNotNull, inArray } from "drizzle-orm";
import { sendSms } from "@/lib/twilio";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { insertMessage } from "@/lib/db/queries";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { runPostQualificationDownstream } from "@/lib/pipeline/downstream";
import { recordLeadEvent } from "@/lib/events/lead-events";
import { createInAppNotificationForBrokerage } from "@/lib/notifications/in-app";
import { refreshProposedSlotsForLead } from "@/lib/commitment/confirmation-sms";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const GLOBAL_RUN_CAP = 200;

// Threshold-from-proposedSlotsAt for each step. Index 0 = step 1, ... index 4 = step 5.
const STEP_THRESHOLDS_MS: readonly number[] = [
  30 * 60 * 1000,
  2 * 60 * 60 * 1000,
  24 * 60 * 60 * 1000,
  48 * 60 * 60 * 1000,
  72 * 60 * 60 * 1000,
];

export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const result = await withCronHeartbeat("commitment-pursuit", () => processCommitmentPursuit());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error("[cron/commitment-pursuit] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

async function processCommitmentPursuit() {
  const now = Date.now();
  let scanned = 0;
  let pursued = 0;
  let skipped = 0;
  let escalated = 0;
  let reset = 0;
  let errors = 0;
  let capReached = false;

  const activeBrokerages = await db.select().from(brokerages);

  for (const brokerage of activeBrokerages) {
    if (capReached) break;
    // We need either a from-number or a messaging service to send anything.
    if (!brokerage.twilioFromNumber && !brokerage.twilioMessagingServiceSid) continue;

    const candidates = await db
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.brokerageId, brokerage.id),
          or(
            eq(leads.conversationState, "awaiting_commitment"),
            eq(leads.conversationState, "reschedule_requested"),
            eq(leads.conversationState, "commitment_pending"),
          ),
          eq(leads.optedOut, false),
          isNotNull(leads.consentedAt),
        )
      );

    for (const lead of candidates) {
      if (scanned >= GLOBAL_RUN_CAP) {
        capReached = true;
        console.warn(`[cron/commitment-pursuit] Global per-run cap of ${GLOBAL_RUN_CAP} reached — stopping`);
        break;
      }
      scanned++;

      const meta = (lead.metadata ?? {}) as Record<string, unknown>;
      const proposedAtRaw = meta.proposedSlotsAt;
      if (typeof proposedAtRaw !== "string") continue;
      const proposedAt = new Date(proposedAtRaw).getTime();
      if (!Number.isFinite(proposedAt)) continue;
      const elapsed = now - proposedAt;
      if (elapsed < STEP_THRESHOLDS_MS[0]) continue;

      const currentStep =
        typeof meta.commitmentPursuitStep === "number" ? meta.commitmentPursuitStep : 0;
      if (currentStep >= 5) continue;

      // Inbound newer than last outbound → lead replied; reset pursuit and skip.
      const lastOutbound = await db
        .select()
        .from(messages)
        .where(and(eq(messages.leadId, lead.id), eq(messages.direction, "outbound")))
        .orderBy(desc(messages.createdAt))
        .limit(1);
      const lastInbound = await db
        .select()
        .from(messages)
        .where(and(eq(messages.leadId, lead.id), eq(messages.direction, "inbound")))
        .orderBy(desc(messages.createdAt))
        .limit(1);
      if (
        lastInbound[0] &&
        lastOutbound[0] &&
        lastInbound[0].createdAt > lastOutbound[0].createdAt
      ) {
        if (currentStep !== 0) {
          await db
            .update(leads)
            .set({
              metadata: { ...meta, commitmentPursuitStep: 0 },
              updatedAt: new Date(),
            })
            .where(eq(leads.id, lead.id));
          reset++;
        }
        skipped++;
        continue;
      }

      // Figure out the highest step whose threshold has been met that we have
      // not yet sent. We only advance one step per cron run to keep cadence
      // honest (no batched catch-ups firing 3 SMS back-to-back if cron lagged).
      let nextStep = currentStep;
      for (let i = currentStep; i < STEP_THRESHOLDS_MS.length; i++) {
        if (elapsed >= STEP_THRESHOLDS_MS[i]) {
          nextStep = i + 1;
          break;
        }
      }
      if (nextStep <= currentStep) {
        skipped++;
        continue;
      }

      // Compliance gate for any outbound SMS (steps 1–4). Step 5 sends no
      // SMS but we still gate to avoid spurious escalation on suppressed leads.
      const gate = await canSendOutbound({
        leadId: lead.id,
        brokerageId: brokerage.id,
        sendingNumber: brokerage.twilioFromNumber ?? null,
      });
      if (!gate.allowed) {
        console.warn(
          `[cron/commitment-pursuit] gate_drop reason=${gate.reason} brokerageId=${brokerage.id} leadId=${lead.id} step=${nextStep}`
        );
        skipped++;
        continue;
      }

      let agentName = "a specialist";
      if (lead.assignedAgentId) {
        const [a] = await db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, lead.assignedAgentId))
          .limit(1);
        if (a?.name) agentName = a.name;
      }

      try {
        if (nextStep === 5) {
          // FINAL — no 6th SMS. Status flip + owner in-app notify + event.
          const escalatedAt = new Date();
          const finalMeta = {
            ...meta,
            commitmentPursuitStep: 5,
            commitmentPursuitLastSentAt: escalatedAt.toISOString(),
          };
          // Conditional update — only escalate if the lead is STILL in a
          // pursuit-eligible state. Prevents a race where the lead commits
          // (or is otherwise resolved) between our select and this write,
          // which would otherwise stomp a committed lead back to needs_action.
          const escalateResult = await db
            .update(leads)
            .set({
              status: "needs_action",
              conversationStateReason:
                "Commitment pursuit exhausted — lead silent 3+ days after slot offer",
              needsActionReason: "no_lead_response",
              metadata: finalMeta,
              updatedAt: escalatedAt,
            })
            .where(
              and(
                eq(leads.id, lead.id),
                inArray(leads.conversationState, [
                  "awaiting_commitment",
                  "reschedule_requested",
                ]),
              )
            )
            .returning({ id: leads.id });
          if (escalateResult.length === 0) {
            console.info(
              `[cron/commitment-pursuit] Skipping escalation for lead ${lead.id} — state changed during cron`
            );
            skipped++;
            continue;
          }

          await recordLeadEvent({
            leadId: lead.id,
            brokerageId: brokerage.id,
            type: "owner.escalated",
            actor: "system",
            metadata: {
              reason: "commitment_pursuit_exhausted",
              proposedAt: new Date(proposedAt).toISOString(),
              elapsedHours: Math.round(elapsed / 3600000),
            },
          });

          await createInAppNotificationForBrokerage({
            brokerageId: brokerage.id,
            type: "escalation",
            title: "Lead silent after slot offer",
            body: `${lead.name ?? "A lead"} hasn't responded in 3+ days after we offered callback times. Needs personal outreach.`,
            leadId: lead.id,
            roles: ["owner"],
          });

          await runPostQualificationDownstream({
            leadId: lead.id,
            brokerageId: brokerage.id,
            channel: "sms",
            committed: false,
            escalated: true,
            humanReason: "Lead silent across commitment-pursuit cadence",
            aiSummary: lead.aiSummary ?? undefined,
            downstreamToken: `commitment-pursuit:${lead.id}:${proposedAt}`,
          }).catch((err) =>
            console.warn("[cron/commitment-pursuit] Downstream failed:", err)
          );

          escalated++;
          console.info(
            `[cron/commitment-pursuit] Escalated lead ${lead.id} (${Math.round(elapsed / 3600000)}h stale)`
          );
          continue;
        }

        // Steps 1–4 — build body, send SMS, persist counter.
        let body: string;
        if (nextStep === 1) {
          body =
            "Just making sure those times reached you — were any of them going to work? Reply 1, 2, or send a time that fits.";
        } else if (nextStep === 2) {
          // Reuse the shared slot-refresh helper. It already writes
          // proposedSlots / proposedSlotsTimezone / proposedSlotsAt for us.
          body = await refreshProposedSlotsForLead({
            leadId: lead.id,
            brokerageId: brokerage.id,
            preface: "Here are a few other windows that could work:",
          });
        } else if (nextStep === 3) {
          body = `Hey — totally fine if life got busy. ${agentName} would still love to connect when you have a few minutes. What's a better time for a quick call?`;
        } else {
          // step 4
          body = `I'll have ${agentName} reach out personally to find a time that fits. Anything you'd like them to know first?`;
        }

        const smsResult = await sendSms({
          to: lead.phone,
          body,
          from: brokerage.twilioFromNumber!,
          messagingServiceSid: brokerage.twilioMessagingServiceSid ?? undefined,
          leadId: lead.id,
        });

        await insertMessage({
          leadId: lead.id,
          brokerageId: brokerage.id,
          direction: "outbound",
          body,
          fromNumber: brokerage.twilioFromNumber ?? undefined,
          toNumber: lead.phone,
          twilioSid: smsResult.sid,
          isAiGenerated: true,
        });

        // Re-read meta because step 2 mutated it via refreshProposedSlotsForLead.
        const [fresh] = await db
          .select({ metadata: leads.metadata })
          .from(leads)
          .where(eq(leads.id, lead.id))
          .limit(1);
        const freshMeta = ((fresh?.metadata ?? meta) as Record<string, unknown>);

        const sentAt = new Date();
        await db
          .update(leads)
          .set({
            lastContactAt: sentAt,
            metadata: {
              ...freshMeta,
              commitmentPursuitStep: nextStep,
              commitmentPursuitLastSentAt: sentAt.toISOString(),
            },
            updatedAt: sentAt,
          })
          .where(eq(leads.id, lead.id));

        pursued++;
        console.info(
          `[cron/commitment-pursuit] Sent step ${nextStep}/5 to lead ${lead.id}`
        );
      } catch (err) {
        errors++;
        console.error(
          `[cron/commitment-pursuit] step ${nextStep} failed for lead ${lead.id}:`,
          err
        );
      }
    }
  }

  return { scanned, pursued, sent: pursued, skipped, escalated, reset, errors, capReached };
}
