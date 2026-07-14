import { db } from "@/lib/db";
import { agentTasks, leads, users, brokerages } from "@/lib/db/schema";
import { eq, and, isNull } from "drizzle-orm";
import { updateLead } from "@/lib/db/queries";
import { sendSms } from "@/lib/twilio";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";
import { renderEmailShell, detailBox, calloutBox } from "@/lib/email/shell";
import { formatPhone } from "@/lib/sms/formatters";
import { createInAppNotification } from "@/lib/notifications/in-app";
import { calculateDeadline, formatSlotForSms, getNextAvailableSlots, parseBusinessHours, getNextBusinessDayMorning } from "./business-hours";
import { buildHandoffPacket, handoffPacketToEmailSection, handoffPacketToSmsSection } from "@/lib/handoff/packet";
import { sendAgentSms } from "@/lib/notifications/agent-sms-send";
import { logSkippedNotification } from "@/lib/notifications/log-skip";
import { buildAgentCommitmentLockedSms } from "@/lib/notifications/agent-sms-templates";
import { createClaimToken } from "@/lib/notifications/claim";
import { computeLeadScore } from "@/lib/pipeline/scoring";
import { humanizeCommitmentDetail, humanizeIntent } from "@/lib/humanize-status";
import { isCommitmentFlowEnabledForBrokerage } from "@/lib/commitment/policy";
import { generateIcsEvent, buildConsultationEvent } from "@/lib/calendar/ics";
import { getCalendarAvailability } from "@/lib/calendar/availability";
import {
  ensureCommittedLeadAccountability,
  type CommitmentSource,
} from "./ensure-accountability";
import type { Lead } from "@/lib/types";
import { getAppUrl } from "@/lib/app-url";

interface ConfirmationInput {
  leadId: string;
  brokerageId: string;
  agentId: string | null;
  commitmentDetail: string;
  /** Where the commit originated. Falls back to "system" for backward compat. */
  commitmentSource?: CommitmentSource;
  commitmentType?: string;
  /**
   * Optional channel of the inbound that produced this commit. Plumbed
   * through to `ensureCommittedLeadAccountability` ONLY when callers
   * explicitly set it — we do not auto-derive from `commitmentSource`.
   *
   * Actor policy (single source of truth):
   *   - When `channel` is omitted, `ensureCommittedLeadAccountability`
   *     applies its existing fallback (`actor: "lead"` for non-manual
   *     sources, `actor: "agent"` for manual). This preserves the explicit
   *     voice/SMS parity invariant in `e2e-retell-commitment.test.ts`:
   *     voice and SMS commits routed through this spine record the SAME
   *     `actor` on `commitment.accepted`; the differentiator is
   *     `metadata.commitmentSource`, not the actor.
   *   - Callers that need a different actor (e.g., a future voice path
   *     that explicitly wants `actor: "ai"`) opt in by passing
   *     `channel: "voice"` here, accepting that doing so breaks the parity
   *     invariant. Such callers should add their own coverage.
   */
  channel?: "sms" | "voice" | "email" | "manual";
}

/**
 * Orchestrates the post-commit side-effects (lead SMS confirmation, agent
 * handoff SMS/email/calendar). The persistent state — task creation, lead
 * status, routing, owner escalation, and timeline events — is handled by
 * `ensureCommittedLeadAccountability`, which this function delegates to first.
 */
export async function runPostCommitmentFlow(input: ConfirmationInput): Promise<void> {
  const { leadId, brokerageId, agentId, commitmentDetail } = input;
  const commitmentSource = input.commitmentSource ?? "system";

  try {
    const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
    if (!lead) {
      console.warn(`[commitment] Lead ${leadId} not found`);
      return;
    }

    const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
    if (!brokerage) {
      console.warn(`[commitment] Brokerage ${brokerageId} not found`);
      return;
    }

    if (!isCommitmentFlowEnabledForBrokerage(brokerage)) {
      console.info(`[commitment] Commitment flow disabled for brokerage ${brokerageId} (mode=${brokerage.routingMode ?? "round-robin"})`);
      return;
    }

    // Pull commitmentSlotIso from lead meta if present so we can pass it as
    // an authoritative deadline hint into the accountability spine. Without
    // this, ensureCommittedLeadAccountability falls back to parsing the
    // human-readable commitment string in the server tz, which silently
    // mis-renders the lead's confirmation SMS.
    const preLead = (await db.select().from(leads).where(eq(leads.id, leadId)).limit(1))[0];
    const preLeadMeta = (preLead?.metadata ?? {}) as Record<string, unknown>;
    const slotIsoHint = typeof preLeadMeta.commitmentSlotIso === "string" ? preLeadMeta.commitmentSlotIso : null;

    // Single source of truth for state + task + routing + owner-escalation.
    const enforcement = await ensureCommittedLeadAccountability({
      leadId,
      brokerageId,
      agentId,
      commitmentDetail,
      commitmentSource,
      commitmentType: input.commitmentType,
      deadlineHint: slotIsoHint,
      // Forward channel ONLY when callers explicitly pass it. We do not
      // auto-derive it from `commitmentSource` because the channel-parity
      // contract (see e2e-retell-commitment.test.ts) requires voice and
      // SMS commits routed through this spine to record the same `actor`
      // on the `commitment.accepted` lead event — the differentiator is
      // `metadata.commitmentSource`, not the actor. Auto-deriving would
      // silently change actor=lead → actor=ai for voice paths and break
      // that invariant.
      channel: input.channel,
    });

    if (!enforcement.ok) {
      console.warn(`[commitment] Enforcement failed for lead ${leadId}: ${enforcement.warnings.join(",")}`);
      return;
    }

    const resolvedAgentId = enforcement.assignedAgentId;
    // Prefer the slot ISO stored on the lead by the upstream commit handler.
    // `calculateDeadline` does best-effort string parsing in the SERVER tz
    // (not the brokerage tz), which historically produced confirmations like
    // "Friday May 15, 5:00 AM" for a slot the lead had actually picked as
    // "Thursday May 14, 1:15 PM". The slot ISO is the durable source of truth.
    const preMeta = (lead.metadata ?? {}) as Record<string, unknown>;
    const slotIsoFromMeta = typeof preMeta.commitmentSlotIso === "string" ? preMeta.commitmentSlotIso : null;
    const deadline = enforcement.deadline
      ? new Date(enforcement.deadline)
      : slotIsoFromMeta
        ? new Date(slotIsoFromMeta)
        : calculateDeadline(commitmentDetail, brokerage.businessHours, brokerage.timezone ?? "America/New_York");

    let agent: typeof users.$inferSelect | null = null;
    if (resolvedAgentId) {
      const [a] = await db.select().from(users).where(eq(users.id, resolvedAgentId)).limit(1);
      agent = a ?? null;
    }

    const timezone = agent?.timezone ?? brokerage.timezone ?? "America/New_York";
    const formattedTime = formatSlotForSms(deadline, timezone);
    const commitmentLabel = humanizeCommitmentDetail(commitmentDetail) || commitmentDetail;

    // Book a calendar event for every commitment when the agent has a
    // connected calendar — including unverified callback-window commits.
    // `verified` still distinguishes a free/busy-clean slot (used elsewhere
    // for copy) but no longer gates event creation (see the calendar gate
    // below): a committed lead with no calendar hold was the reported bug.
    const meta = (lead.metadata ?? {}) as Record<string, unknown>;
    const verified = meta.commitmentVerified === true;

    // Idempotency anchor: the active commitment task carries durable stamps
    // for each side effect we own (agent handoff, calendar event). We re-read
    // the row fresh after enforcement so any
    // stamps written by a prior run (e.g., voice path then SMS handler
    // converging on the same lead) are honored — preventing duplicate
    // notifications and calendar events.
    const taskRow = enforcement.taskId
      ? (await db.select().from(agentTasks).where(eq(agentTasks.id, enforcement.taskId)).limit(1))[0] ?? null
      : null;

    // NO separate lead-facing confirmation SMS (Task #236). The booking
    // message the lead receives is the AI's / handler's own reply (it states
    // the callback time and who will call, and promises nothing further).
    // Sending a second "you're confirmed" SMS here duplicated the timeline and
    // over-promised, so the lead confirmation send was removed. Agent handoff,
    // calendar event, and all accountability bookkeeping below are unchanged.

    if (agent) {
      if (taskRow) {
        const claim = await db
          .update(agentTasks)
          .set({ agentHandoffNotifiedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(agentTasks.id, taskRow.id), isNull(agentTasks.agentHandoffNotifiedAt)))
          .returning({ id: agentTasks.id });
        if (claim.length === 0) {
          console.info(`[commitment] Skipping agent handoff — claim lost for task ${taskRow.id} (already notified or concurrent caller)`);
        } else {
          try {
            const handoff = await sendAgentHandoffNotification({
              agent,
              lead,
              brokerage,
              commitmentDetail,
              formattedTime,
              deadline,
              timezone,
            });

            const ownerMembers = await db.select().from(users).where(eq(users.brokerageId, brokerageId));
            const ownerIds = ownerMembers.filter((m) => m.role === "owner").map((m) => m.id);

            if (handoff.smsError || handoff.emailError) {
              const { recordLeadEvent } = await import("@/lib/events/lead-events");
              await recordLeadEvent({
                leadId: lead.id,
                brokerageId,
                type: "agent_handoff.failed",
                actor: "system",
                metadata: {
                  taskId: taskRow.id,
                  agentId: agent.id,
                  partial: true,
                  smsSent: handoff.smsSent,
                  emailSent: handoff.emailSent,
                  smsError: handoff.smsError ?? null,
                  emailError: handoff.emailError ?? null,
                },
              });
            }

            if (!handoff.smsSent && !handoff.emailSent) {
              await updateLead(lead.id, { needsActionReason: "no_agent_response" });
              for (const ownerId of ownerIds) {
                await createInAppNotification({
                  userId: ownerId,
                  brokerageId,
                  type: "escalation",
                  title: `Agent handoff failed for ${lead.name ?? "committed lead"}`,
                  body: `No delivery channel reached ${agent.name ?? "assigned agent"} (missing or failed SMS/email).`,
                  leadId: lead.id,
                });
              }
            }
          } catch (err) {
            // T103: surface handoff failures into the timeline as a distinct
            // event type so ops can find committed leads whose agent never
            // got the post-commit packet. The atomic stamp above (already
            // set) intentionally suppresses retries — we treat handoff as
            // best-effort once and rely on the agent's in-app inbox + email
            // + the commitment-timeout cron's owner-escalation as the
            // backstops. The timeline event is the visible breadcrumb.
            console.error(`[commitment] Failed to send agent handoff (stamp already set, will not retry):`, err);
            try {
              const { recordLeadEvent } = await import("@/lib/events/lead-events");
              await recordLeadEvent({
                leadId: lead.id,
                brokerageId,
                type: "agent_handoff.failed",
                actor: "system",
                metadata: {
                  taskId: taskRow.id,
                  agentId: agent.id,
                  reason: (err instanceof Error ? err.message : String(err)).slice(0, 240),
                },
              });
            } catch (e) {
              console.warn(`[commitment] emit agent_handoff.failed failed:`, e instanceof Error ? e.message : e);
            }
          }
        }
      }

      // Calendar event creation goes through the CalendarAvailability
      // abstraction so the rest of the system can stay honest about whether
      // the slot was *verified* against the agent's calendar or not.
      // Every commitment with a connected calendar gets a hold — including
      // unverified callback-window commits. The reported bug was that
      // committed leads had no calendar event because real-world commits are
      // almost always callback-windows (unverified), so gating on `verified`
      // meant an event was essentially never created. The event title/desc
      // still carry the commitment detail so the agent sees whether it was a
      // confirmed consult or a callback window.
      //
      // Calendar uses a sentinel-claim instead of stamping the event id at
      // claim time (we don't know it yet). We set `calendarEventId =
      // "pending:<taskId>"` as the claim, perform the create, then UPDATE
      // again with the real event id on success. Concurrent callers see a
      // non-null `calendarEventId` and skip — even though it's a sentinel,
      // it correctly signals "someone else owns this booking." On failure
      // we clear the sentinel so a follow-up (e.g., the commitment-timeout
      // cron picking up a re-attempt) can retry. Failure paths emit
      // `calendar.error` for parity with the SMS surface.
      if (agent.calendarConnected && taskRow) {
        const taskIdForStamp = taskRow.id;
        const sentinel = `pending:${taskIdForStamp}`;
        const claim = await db
          .update(agentTasks)
          .set({ calendarEventId: sentinel, updatedAt: new Date() })
          .where(and(eq(agentTasks.id, taskIdForStamp), isNull(agentTasks.calendarEventId)))
          .returning({ id: agentTasks.id });
        if (claim.length === 0) {
          console.info(`[commitment] Skipping calendar event — claim lost for task ${taskIdForStamp} (already booked or concurrent caller)`);
        } else {
          const calendar = getCalendarAvailability();
          const emitErr = async (reason: string) => {
            try {
              const { recordLeadEvent } = await import("@/lib/events/lead-events");
              await recordLeadEvent({
                leadId: lead.id,
                brokerageId,
                type: "calendar.error",
                actor: "system",
                metadata: { reason: reason.slice(0, 240), at: deadline.toISOString() },
              });
            } catch (e) {
              console.warn(`[commitment] emit calendar.error failed:`, e instanceof Error ? e.message : e);
            }
          };
          const clearSentinel = async () => {
            await db
              .update(agentTasks)
              .set({ calendarEventId: null, updatedAt: new Date() })
              .where(and(eq(agentTasks.id, taskIdForStamp), eq(agentTasks.calendarEventId, sentinel)));
          };
          try {
            const calendarEvent = buildConsultationEvent({
              leadName: lead.name ?? "Lead",
              leadPhone: lead.phone,
              commitmentDetail,
              deadline,
              agentName: agent.name ?? undefined,
              agentEmail: agent.email,
              brokerageName: brokerage.name ?? undefined,
              leadId: lead.id,
              notes: lead.aiSummary ?? undefined,
            });
            const result = await calendar.createEvent({
              agentId: agent.id,
              title: calendarEvent.title,
              description: calendarEvent.description,
              startTime: calendarEvent.startTime,
              endTime: calendarEvent.endTime,
            });
            if (result.success && result.eventId) {
              console.info(`[commitment] Calendar event created for agent ${agent.id}: ${result.eventId}`);
              await db
                .update(agentTasks)
                .set({ calendarEventId: result.eventId, updatedAt: new Date() })
                .where(eq(agentTasks.id, taskIdForStamp));
            } else {
              await clearSentinel();
              await emitErr(`postcommit_create_event_failed:${result.success ? "no_event_id" : (result.reason ?? "unknown")}`);
            }
          } catch (err) {
            await clearSentinel();
            await emitErr(`postcommit_create_event_threw:${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    }

    // Note: the COMMITTED_UNASSIGNED owner escalation (SMS+inbox) is handled by
    // ensureCommittedLeadAccountability so it stays consistent with claim mode
    // and downstream entrypoints. Only the "FYI for the owner of an assigned
    // committed lead" notification belongs here.
    if (agent) {
      const ownerMembers = await db.select().from(users).where(eq(users.brokerageId, brokerageId));
      const owner = ownerMembers.find((m) => m.role === "owner");
      if (owner && owner.id !== agent.id) {
        await createInAppNotification({
          userId: owner.id,
          brokerageId,
          type: "qualified_lead",
          title: `Committed Lead: ${lead.name ?? "Unknown"}`,
          body: `${commitmentLabel} - Deadline: ${formattedTime}`,
          leadId,
        });
      }
    }

    {
      const { writeAppointment, writeStatusTransition, writeTranscript } = await import("@/lib/integrations/crm-writeback");
      const startIso = deadline.toISOString();
      const endIso = new Date(deadline.getTime() + 15 * 60 * 1000).toISOString();
      void Promise.all([
        writeStatusTransition(leadId, "committed"),
        writeTranscript(leadId, "commitment"),
        writeAppointment(leadId, startIso, endIso, commitmentDetail),
      ]).catch((err) =>
        console.warn("[commitment] CRM writeback failed:", err instanceof Error ? err.message : err),
      );
    }

    console.info(`[commitment] Post-commitment flow complete for lead ${leadId} (state=${enforcement.state}, agent=${resolvedAgentId ?? "none"})`);
  } catch (err) {
    console.error(`[commitment] Post-commitment flow failed for lead ${leadId}:`, err);
  }
}

export async function sendAgentHandoffNotification(opts: {
  agent: typeof users.$inferSelect;
  lead: typeof leads.$inferSelect;
  brokerage: typeof brokerages.$inferSelect;
  commitmentDetail: string;
  formattedTime: string;
  deadline: Date;
  timezone: string;
}): Promise<{
  smsSent: boolean;
  emailSent: boolean;
  missingPhone: boolean;
  missingEmail: boolean;
  smsError?: string;
  emailError?: string;
}> {
  const { agent, lead, brokerage, commitmentDetail, formattedTime, deadline } = opts;
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  const appUrl = getAppUrl();
  const transcriptUrl = `${appUrl}/app/lead-link?id=${encodeURIComponent(lead.id)}`;

  const packetLead: Lead & {
    metadata?: Record<string, unknown>;
    ownershipChangedAt?: string | null;
    conversationState?: string;
    nbaAction?: string | null;
    nbaReason?: string | null;
    nbaComputedAt?: string | null;
    missingFields?: string[] | null;
    riskLevel?: string | null;
    qualificationPct?: number | null;
  } = {
    id: lead.id,
    name: lead.name ?? "",
    phone: lead.phone,
    email: lead.email ?? "",
    status: lead.status as Lead["status"],
    source: lead.source ?? "",
    assignedAgentId: lead.assignedAgentId ?? null,
    assignedToName: agent.name ?? undefined,
    brokerageId: lead.brokerageId,
    aiSummary: lead.aiSummary ?? null,
    intent: (meta.voiceIntent as string | null) ?? (meta.intent as string | null) ?? null,
    area: lead.propertyInterest ?? null,
    timeline: lead.timeline ?? null,
    budget: lead.budget ?? null,
    ownershipState: lead.ownershipState as Lead["ownershipState"],
    metadata: meta,
    nbaAction: lead.nbaAction ?? null,
    nbaReason: lead.nbaReason ?? null,
    nbaComputedAt: lead.nbaComputedAt?.toISOString() ?? null,
    missingFields: (lead.missingFields as string[] | null) ?? [],
    riskLevel: lead.riskLevel ?? null,
    qualificationPct: lead.qualificationPct ?? null,
    createdAt: lead.createdAt.toISOString(),
    updatedAt: lead.updatedAt.toISOString(),
    agentFeedback: lead.agentFeedback as "good" | "bad" | null ?? null,
  };

  const packetScore = computeLeadScore(packetLead);
  const packetTask = {
    taskType: "callback",
    commitmentDetail,
    deadline: deadline.toISOString(),
    agentId: agent.id,
    agentName: agent.name,
  };

  const handoffPacket = buildHandoffPacket(packetLead, packetScore, [], packetTask);

  const notes = lead.aiSummary ?? "No notes available";

  // `handoffPacketToSmsSection` is kept available for legacy email/text
  // bodies — agent SMS no longer includes the long handoff packet (Task #176).
  void handoffPacketToSmsSection;

  let claimUrl: string | null = null;
  try {
    const token = await createClaimToken(lead.id, agent.id);
    claimUrl = `${appUrl}/c/${token}`;
  } catch (err) {
    console.warn("[commitment] Failed to create committed-lead claim token:", err instanceof Error ? err.message : err);
  }

  const committedAtIso = typeof meta.commitmentSlotIso === "string" ? meta.commitmentSlotIso : deadline;

  const smsBody = buildAgentCommitmentLockedSms({
    lead: {
      id: lead.id,
      name: lead.name,
      phone: lead.phone,
      source: lead.source,
      budget: lead.budget,
      timeline: lead.timeline,
      area: lead.propertyInterest,
      metadata: meta,
    },
    committedAtIso,
    timezone: opts.timezone,
    confirmDeadlineIso: deadline,
    claimUrl,
  });

  let smsSent = false;
  let smsError: string | undefined;
  const missingPhone = !agent.phone;

  if (agent.phone && (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)) {
    // Idempotent send: dedupes within 60s and stamps `lastAgentSmsTemplate`
    // so any pre-commit `agentLeadRouted` queued in the same flow gets
    // suppressed if the commitment locks first (Task #176).
    try {
      const smsResult = await sendAgentSms({
        template: "agentCommitmentLocked",
        leadId: lead.id,
        brokerageId: brokerage.id,
        agentId: agent.id,
        agentPhone: agent.phone,
        body: smsBody,
        from: brokerage.twilioFromNumber,
        messagingServiceSid: brokerage.twilioMessagingServiceSid,
      });
      smsSent = smsResult.sent;
      if (!smsResult.sent) {
        // A non-throwing skip (dedupe window, superseded by a commit send, or
        // a downstream send failure). `send_failed` already wrote a `failed`
        // row via sendNotificationSms, so only record a *skip* row for the
        // claim-lost reasons that produce no log at all — previously these
        // vanished silently and support couldn't answer "why no agent text?".
        if (smsResult.reason && smsResult.reason !== "send_failed") {
          await logSkippedNotification({
            leadId: lead.id,
            brokerageId: brokerage.id,
            recipientUserId: agent.id,
            recipientPhone: agent.phone,
            channel: "sms",
            purpose: "agent_qualified_lead",
            skipReason: smsResult.reason,
            body: smsBody,
          });
        } else if (smsResult.reason === "send_failed") {
          smsError = "Agent SMS send failed";
        }
      }
    } catch (err) {
      smsError = err instanceof Error ? err.message : String(err);
      console.error(`[commitment] Failed to send agent SMS:`, err);
    }
  } else if (missingPhone) {
    // Agent has no phone on file: no SMS can be sent. Record the skip so it's
    // visible in notification_logs instead of disappearing silently.
    await logSkippedNotification({
      leadId: lead.id,
      brokerageId: brokerage.id,
      recipientUserId: agent.id,
      recipientPhone: null,
      channel: "sms",
      purpose: "agent_qualified_lead",
      skipReason: "agent_missing_phone",
      body: smsBody,
    });
  } else {
    smsError = "No brokerage sending channel configured";
    await logSkippedNotification({
      leadId: lead.id,
      brokerageId: brokerage.id,
      recipientUserId: agent.id,
      recipientPhone: agent.phone,
      channel: "sms",
      purpose: "agent_qualified_lead",
      skipReason: "no_sending_channel",
      body: smsBody,
    });
  }

  await createInAppNotification({
    userId: agent.id,
    brokerageId: brokerage.id,
    type: "lead_assigned",
    title: `Committed Lead: ${lead.name ?? "Unknown"}`,
    body: `${humanizeCommitmentDetail(commitmentDetail) || commitmentDetail} - Deadline: ${formattedTime}`,
    leadId: lead.id,
    metadata: { deadline: deadline.toISOString(), commitmentDetail },
  });

  const handoffEmailSection = handoffPacketToEmailSection(handoffPacket);

  const emailHtml = buildHandoffEmailHtml({
    leadName: lead.name ?? "Unknown",
    leadPhone: lead.phone,
    leadId: lead.id,
    intent: humanizeIntent(
      (meta.voiceIntent as string | undefined) ??
        (meta.intent as string | undefined) ??
        (handoffPacket.confirmedFacts ?? []).find((fact) => fact.field === "intent")?.value ??
        packetScore.intentType,
    ),
    budget: lead.budget ?? "Not specified",
    area: lead.propertyInterest ?? "Not specified",
    timeline: lead.timeline ?? "Not specified",
    notes: notes.slice(0, 500),
    commitmentDetail,
    formattedTime,
    deadline,
    transcriptUrl,
    handoffSection: handoffEmailSection,
    brokerageName: brokerage.name,
  });

  const calEvent = buildConsultationEvent({
    leadName: lead.name ?? "Unknown",
    leadPhone: lead.phone,
    commitmentDetail,
    deadline,
    agentName: agent.name ?? undefined,
    agentEmail: agent.email,
    brokerageName: brokerage.name ?? undefined,
    leadId: lead.id,
    notes: lead.aiSummary ?? undefined,
  });
  const icsContent = generateIcsEvent(calEvent);
  const icsBase64 = Buffer.from(icsContent).toString("base64");

  let emailSent = false;
  let emailError: string | undefined;
  const missingEmail = !agent.email;
  if (agent.email) {
    try {
      const emailResult = await sendEmail({
        to: agent.email,
        subject: `Committed Lead — ${lead.name ?? "Unknown"} — Action Required`,
        html: emailHtml,
        text: smsBody,
        replyTo: EMAIL_SUPPORT,
        attachments: [
          {
            filename: "consultation.ics",
            content: icsBase64,
          },
        ],
      });
      emailSent = Boolean(emailResult?.id);
      if (!emailSent) {
        emailError = "Email provider returned no message id";
      }
    } catch (err) {
      emailError = err instanceof Error ? err.message : String(err);
      console.error(`[commitment] Failed to send agent email:`, err);
    }
  } else {
    emailError = "Agent missing email";
    // Log the email skip so a committed lead whose agent has no email on file
    // is auditable in notification_logs rather than silently dropped.
    await logSkippedNotification({
      leadId: lead.id,
      brokerageId: brokerage.id,
      recipientUserId: agent.id,
      channel: "email",
      purpose: "agent_qualified_lead",
      skipReason: "agent_missing_email",
      subject: `Committed Lead — ${lead.name ?? "Unknown"} — Action Required`,
    });
  }

  return {
    smsSent,
    emailSent,
    missingPhone,
    missingEmail,
    ...(smsError ? { smsError } : {}),
    ...(emailError ? { emailError } : {}),
  };
}

interface NonCommittalInput {
  leadId: string;
  brokerageId: string;
  agentId: string;
  fallbackType: "just_text_me" | "think_about_it" | "silence_timeout" | "general";
  aiSummary?: string;
}

function computeFallbackDeadlineAndDetail(
  fallbackType: NonCommittalInput["fallbackType"],
  businessHoursStr: string | null | undefined,
  timezone: string,
): { deadline: Date; commitmentDetail: string; taskType: string; conversationState: string } {
  const now = new Date();

  switch (fallbackType) {
    case "just_text_me": {
      const deadline = new Date(now.getTime() + 60 * 60 * 1000);
      return {
        deadline,
        commitmentDetail: "Lead requested text follow-up instead of call — send text within 1 hour",
        taskType: "text_followup",
        conversationState: "committed",
      };
    }
    case "think_about_it": {
      const deadline = getNextBusinessDayMorning(now, businessHoursStr, timezone);
      return {
        deadline,
        commitmentDetail: "Lead said they'd think about it — follow up next business day morning",
        taskType: "callback",
        conversationState: "commitment_pending",
      };
    }
    case "silence_timeout": {
      const deadline = getNextBusinessDayMorning(now, businessHoursStr, timezone);
      return {
        deadline,
        commitmentDetail: "Call ended early or timed out — outreach next business day 10am",
        taskType: "callback",
        conversationState: "committed",
      };
    }
    case "general":
    default: {
      const deadline = getNextBusinessDayMorning(now, businessHoursStr, timezone);
      return {
        deadline,
        commitmentDetail: "Qualified lead — no firm commitment on call — follow up next business day",
        taskType: "callback",
        conversationState: "commitment_pending",
      };
    }
  }
}

export async function runNonCommittalFallbackFlow(input: NonCommittalInput): Promise<void> {
  const { leadId, brokerageId, agentId, fallbackType } = input;

  try {
    const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
    if (!lead) return;

    const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
    if (!brokerage) return;

    if (!isCommitmentFlowEnabledForBrokerage(brokerage)) return;

    const [agent] = await db.select().from(users).where(eq(users.id, agentId)).limit(1);
    if (!agent) return;

    const timezone = brokerage.timezone ?? "America/New_York";
    const { deadline, commitmentDetail, taskType, conversationState } =
      computeFallbackDeadlineAndDetail(fallbackType, brokerage.businessHours, timezone);
    const formattedTime = formatSlotForSms(deadline, timezone);

    const existingTask = await db.select({ id: agentTasks.id }).from(agentTasks)
      .where(and(eq(agentTasks.leadId, leadId), eq(agentTasks.status, "pending")))
      .limit(1);

    if (existingTask.length > 0) {
      console.info(`[commitment] Fallback task already exists for lead ${leadId}, skipping task creation`);
      return;
    }

    await db.insert(agentTasks).values({
      brokerageId,
      leadId,
      agentId,
      taskType,
      commitmentDetail,
      deadline,
    });

    await db.update(leads).set({
      conversationState,
      updatedAt: new Date(),
      metadata: {
        ...(lead.metadata as Record<string, unknown> ?? {}),
        commitmentDetail,
        committedAt: new Date().toISOString(),
        fallbackType,
      },
    }).where(eq(leads.id, leadId));

    const fallbackGate = brokerage.twilioFromNumber
      ? await canSendOutbound({ leadId, brokerageId: brokerage.id, sendingNumber: brokerage.twilioFromNumber })
      : { allowed: false, reason: "messaging_paused" as const };
    // T107: pass `messagingServiceSid` alongside `from` on these fallback
    // lead-facing sends so they ride the same A2P routing as primary lead
    // sends. Per T106 the from-number gating is preserved unchanged.
    if (fallbackGate.allowed && brokerage.twilioFromNumber && fallbackType === "just_text_me") {
      const agentName = agent.name ?? "our team";
      const smsBody = `Hi ${lead.name ?? "there"}! Thanks for calling. ${agentName} will follow up with you by text shortly. If you have any questions in the meantime, feel free to text us here!`;
      await sendSms({
        to: lead.phone,
        body: smsBody,
        from: brokerage.twilioFromNumber,
        messagingServiceSid: brokerage.twilioMessagingServiceSid,
        leadId: lead.id,
      }).catch((err) => {
        console.error(`[commitment] Failed to send fallback SMS to lead:`, err);
      });
    } else if (fallbackGate.allowed && brokerage.twilioFromNumber && (fallbackType === "silence_timeout" || fallbackType === "think_about_it")) {
      const agentName = agent.name ?? "one of our specialists";
      const smsBody = `Hi ${lead.name ?? "there"}! Thanks for your interest. ${agentName} will follow up with you on ${formattedTime}. If you'd like to chat sooner, just text us here!`;
      await sendSms({
        to: lead.phone,
        body: smsBody,
        from: brokerage.twilioFromNumber,
        messagingServiceSid: brokerage.twilioMessagingServiceSid,
        leadId: lead.id,
      }).catch((err) => {
        console.error(`[commitment] Failed to send fallback SMS to lead:`, err);
      });
    } else if (!fallbackGate.allowed) {
      console.warn(`[commitment] gate_drop reason=${fallbackGate.reason} brokerageId=${brokerage.id} leadId=${leadId} site=fallback`);
    }

    await sendAgentHandoffNotification({
      agent,
      lead,
      brokerage,
      commitmentDetail,
      formattedTime,
      deadline,
      timezone,
    });

    console.info(`[commitment] Non-committal fallback flow (${fallbackType}) complete for lead ${leadId}`);
  } catch (err) {
    console.error(`[commitment] Non-committal fallback flow failed for lead ${leadId}:`, err);
  }
}

function buildHandoffEmailHtml(opts: {
  leadName: string;
  leadPhone: string;
  leadId: string;
  intent: string;
  budget: string;
  area: string;
  timeline: string;
  notes: string;
  commitmentDetail: string;
  formattedTime: string;
  deadline: Date;
  transcriptUrl: string;
  handoffSection?: string;
  brokerageName?: string | null;
}): string {
  const commitment = humanizeCommitmentDetail(opts.commitmentDetail) || opts.commitmentDetail;
  const detailHtml = detailBox({
    accent: "success",
    rows: [
      { label: "Intent", value: opts.intent },
      { label: "Budget", value: opts.budget },
      { label: "Area", value: opts.area },
      { label: "Timeline", value: opts.timeline },
    ],
  });

  const commitmentHtml = calloutBox({
    accent: "success",
    label: "Committed callback",
    text: `${commitment}. Deadline: ${opts.formattedTime}`,
  });

  const notesHtml = opts.notes ? calloutBox({ accent: "default", label: "Notes", text: opts.notes }) : "";

  const body = `${detailHtml}${commitmentHtml}${opts.handoffSection ?? ""}${notesHtml}`;

  return renderEmailShell({
    variant: "success",
    preheader: `Committed lead: ${opts.leadName} - ${commitment}`,
    headerLabel: "Committed Lead",
    eyebrow: "Committed lead",
    title: opts.leadName,
    subtitle: formatPhone(opts.leadPhone),
    body,
    cta: { label: "View Conversation", href: opts.transcriptUrl },
    footer: opts.brokerageName
      ? { kind: "brokerage", brokerageName: opts.brokerageName }
      : { kind: "note", text: "Reply DONE to your notification SMS when you've made contact." },
  });
}

