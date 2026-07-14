import { db } from "@/lib/db";
import { agentTasks, leads, users, brokerages } from "@/lib/db/schema";
import { eq, and, desc } from "drizzle-orm";
import { sendSms } from "@/lib/twilio";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { insertMessage, updateLead } from "@/lib/db/queries";
import { getNextAvailableSlots, formatSlotForSms, mergeAgentAvailability } from "./business-hours";
import { runPostCommitmentFlow } from "./confirmation";
import { parseSchedulingIntent, intentToProposedTime, isWithinBusinessHours, resolveContextualHourCommit } from "./scheduling-parser";
import { verifySlotForAgent, getCalendarAvailability } from "@/lib/calendar/availability";
import { recordLeadEvent } from "@/lib/events/lead-events";

const COMMITTED_STATES = [
  "committed",
  "awaiting_agent_contact",
  "reschedule_requested",
  "awaiting_commitment",
];

export function isCommittedState(conversationState: string | null | undefined): boolean {
  if (!conversationState) return false;
  return COMMITTED_STATES.includes(conversationState);
}

/**
 * Result of a committed-state inbound handler. `outboundAlreadySent` marks
 * that the outbound SMS has already been sent+persisted by the handler and
 * the orchestrator MUST NOT send `reply` again.
 *
 * Task #236: `runPostCommitmentFlow` no longer sends a separate lead-facing
 * confirmation SMS. The single booking message the lead receives is the
 * handler's own `reply` (it states the callback time and who will call, and
 * promises nothing else). So the commit branches now return
 * `outboundAlreadySent: false` — the orchestrator sends that one reply.
 */
export type HandlerResult = { reply?: string; outboundAlreadySent?: boolean };

/**
 * Resolve the human-facing "who will call" name after a commit. Routing may
 * have just assigned an agent inside `runPostCommitmentFlow`, so we re-read
 * the lead's current `assignedAgentId` rather than trusting a pre-commit
 * snapshot. Falls back to "one of our agents" when unassigned or unnamed —
 * we never leak an internal placeholder or promise a specific person we
 * cannot name.
 */
async function resolveWhoWillCall(leadId: string, fallbackName?: string | null): Promise<string> {
  try {
    const [row] = await db
      .select({ assignedAgentId: leads.assignedAgentId })
      .from(leads)
      .where(eq(leads.id, leadId))
      .limit(1);
    if (row?.assignedAgentId) {
      const [agentRow] = await db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, row.assignedAgentId))
        .limit(1);
      if (agentRow?.name) return agentRow.name;
    }
  } catch {
    // fall through to fallback
  }
  return fallbackName?.trim() ? fallbackName : "one of our agents";
}

export async function handleCommittedLeadSms(opts: {
  leadId: string;
  brokerageId: string;
  body: string;
  fromNumber: string;
  toNumber: string;
  messageSid: string;
}): Promise<{ handled: boolean; reply?: string; outboundAlreadySent?: boolean }> {
  const { leadId, brokerageId, body, fromNumber, toNumber } = opts;
  const normalizedBody = body.trim().toLowerCase();

  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!lead) return { handled: false };

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
  if (!brokerage) return { handled: false };

  const timezone = brokerage.timezone ?? "America/New_York";

  let agent: typeof users.$inferSelect | null = null;
  if (lead.assignedAgentId) {
    const [a] = await db.select().from(users).where(eq(users.id, lead.assignedAgentId)).limit(1);
    agent = a ?? null;
  }
  const agentName = agent?.name ?? "your specialist";
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;

  const pendingTasks = await db.select().from(agentTasks)
    .where(and(eq(agentTasks.leadId, leadId), eq(agentTasks.status, "pending")))
    .orderBy(desc(agentTasks.createdAt))
    .limit(1);
  const activeTask = pendingTasks[0] ?? null;
  const committedTime = activeTask
    ? formatSlotForSms(activeTask.deadline, timezone)
    : (meta.commitmentDetail as string) ?? "your scheduled time";

  await insertMessage({
    leadId,
    brokerageId,
    direction: "inbound",
    body,
    fromNumber,
    toNumber,
    twilioSid: opts.messageSid,
  });

  let result: HandlerResult;

  if (lead.conversationState === "awaiting_commitment") {
    if (isCancelRequest(normalizedBody)) {
      // Explicit decline during the commitment-attempt window — per the
      // commitment-first contract, this is a real handoff trigger.
      result = { reply: await handleAwaitingCommitmentDecline({
        leadId,
        brokerageId,
        agentName,
        meta,
        aiSummary: lead.aiSummary,
      }) };
    } else {
      // Non-1/2 reply: keep the lead in awaiting_commitment and re-offer fresh slots.
      // Escalation only happens via explicit decline (above) or the SLA timeout cron.
      result = await handleAwaitingCommitmentFreeForm({
        leadId,
        brokerageId,
        agentName,
        replyBody: body,
        meta,
        aiSummary: lead.aiSummary,
      });
    }
  } else if (isCancelRequest(normalizedBody)) {
    result = { reply: await handleCancel(leadId, brokerageId, agentName) };
  } else if (isRescheduleRequest(normalizedBody) || looksLikeFreeFormReschedule(body, timezone)) {
    // Two reschedule entry points share one flow now:
    //   • explicit keyword ("RESCHEDULE", "different time", ...)
    //   • free-form intent the parser recognized as a real time/window
    //     ("not Wednesday, can we do Thursday?", "Friday at 5pm")
    // Both transition the lead to `reschedule_requested` and route the
    // free-form text through the same `handleAwaitingCommitmentFreeForm`
    // helper so verified vs. callback-window stays consistent.
    result = await handleReschedule({
      leadId,
      brokerageId,
      brokerage,
      timezone,
      agentName,
      agent,
      meta,
      aiSummary: lead.aiSummary,
      replyBody: body,
    });
  } else if (isLogisticsQuestion(normalizedBody)) {
    result = { reply: handleLogistics(normalizedBody, agentName, committedTime) };
  } else if (isNewBuyingSellingQuestion(normalizedBody)) {
    result = { reply: `Great question — ${agentName} will be able to help with that during your consult (${committedTime}). Looking forward to connecting you!` };
  } else if (isPositiveAcknowledgment(normalizedBody)) {
    result = { reply: `You're all set! ${agentName} will be in touch at ${committedTime}. Talk soon!` };
  } else {
    result = { reply: `Thanks for your message! ${agentName} will follow up with you at ${committedTime}. If you need to reschedule, just reply RESCHEDULE.` };
  }

  // Duplicate-prevention contract: when a downstream branch already routed
  // through `runPostCommitmentFlow`, that flow has already sent the
  // official lead-confirmation SMS AND inserted its own outbound `messages`
  // row (with metadata.type = "commitment_confirmation"). Sending another
  // SMS here would deliver the lead two confirmation texts; inserting a
  // second outbound row would double the timeline. Skip both when the
  // delegated branch reports `outboundAlreadySent`.
  if (!result.outboundAlreadySent && result.reply) {
    if (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid) {
      const gate = await canSendOutbound({
        leadId,
        brokerageId,
        sendingNumber: brokerage.twilioFromNumber ?? null,
      });
      if (!gate.allowed) {
        console.warn(`[commitment-sms] gate_drop reason=${gate.reason} brokerageId=${brokerageId} leadId=${leadId}`);
      } else {
        await sendSms({
          to: fromNumber,
          body: result.reply,
          from: brokerage.twilioFromNumber ?? undefined,
          messagingServiceSid: brokerage.twilioMessagingServiceSid,
          leadId,
        }).catch((err) => {
          console.error(`[commitment-sms] Failed to send reply:`, err);
        });
      }
    }

    await insertMessage({
      leadId,
      brokerageId,
      direction: "outbound",
      body: result.reply,
      fromNumber: toNumber,
      toNumber: fromNumber,
      isAiGenerated: true,
    });
  }

  return { handled: true, reply: result.reply, outboundAlreadySent: result.outboundAlreadySent };
}

function isRescheduleRequest(body: string): boolean {
  return /^reschedule$|change\s*time|different\s*day|different\s*time|move\s*my\s*(appointment|consult)|can\s*we\s*reschedule/.test(body);
}

function isCancelRequest(body: string): boolean {
  return /^cancel$|never\s*mind|not\s*interested|cancel\s*(my|the)\s*(appointment|consult)|don'?t\s*want/.test(body);
}

function isLogisticsQuestion(body: string): boolean {
  return /where\s*(is|are)\s*(the|your)\s*office|how\s*long\s*(is|will)|what\s*should\s*i\s*(bring|prepare)|what\s*address|parking/.test(body);
}

function isNewBuyingSellingQuestion(body: string): boolean {
  return /what\s*about\s*(condos?|houses?|homes?|listings?)|any\s*(new|other)\s*listings?|properties?\s*in|looking\s*for\s*(a|another)/.test(body);
}

function isPositiveAcknowledgment(body: string): boolean {
  return /^(sounds?\s*good|thanks?|thank\s*you|great|ok|okay|perfect|awesome|cool|got\s*it|see\s*you|looking\s*forward)/.test(body);
}

/**
 * Cheap free-form reschedule check: only true when the lead explicitly signals
 * a *change* ("instead", "actually", "move", "switch", "reschedule") AND the
 * parser finds a real time/day in the same message. Plain logistics questions
 * or simple acknowledgments will NOT trip this — those keep flowing through
 * the existing branches.
 */
function looksLikeFreeFormReschedule(body: string, tz: string): boolean {
  const lower = body.toLowerCase();
  const changeMarker = /\b(instead|actually|move|switch|change|reschedule|push|bump|earlier|later|different)\b/.test(lower);
  if (!changeMarker) return false;
  const intent = parseSchedulingIntent(body, { tz });
  return (
    intent.kind === "specific" ||
    intent.kind === "vague" ||
    intent.kind === "negative_window" ||
    intent.kind === "contradiction"
  );
}

async function handleReschedule(opts: {
  leadId: string;
  brokerageId: string;
  brokerage: typeof brokerages.$inferSelect;
  timezone: string;
  agentName: string;
  agent?: typeof users.$inferSelect | null;
  meta: Record<string, unknown>;
  aiSummary: string | null;
  replyBody: string;
}): Promise<HandlerResult> {
  const { leadId, brokerageId, brokerage, timezone, agentName, agent, meta, aiSummary, replyBody } = opts;

  // Task #94 round-3 fix: do NOT pre-close active commitment tasks here. We
  // used to mark every pending/overdue task as `rescheduled` immediately,
  // which forced ensureCommittedLeadAccountability to insert a NEW task row
  // when the lead's new time landed (it only reuses pending/overdue rows).
  // The result was duplicate task rows per reschedule and broken cron-side
  // dedupe. Instead, we leave the row alone — when the new commitment is
  // confirmed, ensureCommittedLeadAccountability updates the existing row
  // in place with the new deadline. If the lead never confirms, the cron
  // continues to handle the original deadline as overdue.
  await updateLead(leadId, { conversationState: "reschedule_requested" });

  // If the lead's reply already contains a parseable intent, route through the
  // unified free-form handler. It owns verification, calendar booking, honest
  // language, and HUMAN_REVIEW escalation for contradictions/unknown.
  const tzIntent = agent?.timezone ?? timezone;
  const probe = parseSchedulingIntent(replyBody, { tz: tzIntent });
  if (
    probe.kind === "specific" ||
    probe.kind === "vague" ||
    probe.kind === "negative_window" ||
    probe.kind === "third_party" ||
    probe.kind === "contradiction"
  ) {
    // Propagate the HandlerResult — `handleAwaitingCommitmentFreeForm` may
    // have committed (delegating to runPostCommitmentFlow) and set
    // `outboundAlreadySent: true`. Returning a bare string here would lose
    // that flag and cause the orchestrator to send a duplicate confirmation.
    return await handleAwaitingCommitmentFreeForm({
      leadId,
      brokerageId,
      agentName,
      replyBody,
      meta,
      aiSummary,
    });
  }

  // Pure keyword reschedule with no time hint → offer two fresh slots.
  const agentAvail = agent ? {
    workingDays: agent.workingDays as number[] | null,
    workingHoursStart: agent.workingHoursStart,
    workingHoursEnd: agent.workingHoursEnd,
    timezone: agent.timezone,
  } : null;
  const tzForSlots = agent?.timezone ?? timezone;
  const slots = getNextAvailableSlots(brokerage.businessHours, tzForSlots, 2, undefined, agentAvail);
  if (slots.length >= 2) {
    const slot1Label = formatSlotForSms(slots[0], tzForSlots);
    const slot2Label = formatSlotForSms(slots[1], tzForSlots);
    // Persist freshly-offered slots so the pursuit cron, "1"/"2" selection,
    // and free-form acceptance handlers all see the same canonical
    // `proposedSlots` shape that the qualify pipeline writes. Without this,
    // a reschedule-keyword path went silent for days because cron paths
    // keyed off `metadata.proposedSlotsAt` could not detect the offer.
    // We intentionally KEEP conversationState = "reschedule_requested" so
    // the lead drawer still flags the pending reschedule until they pick.
    const newSlots = [
      { iso: slots[0].toISOString(), label: slot1Label },
      { iso: slots[1].toISOString(), label: slot2Label },
    ];
    const updatedMeta = { ...meta };
    updatedMeta.proposedSlots = newSlots;
    updatedMeta.proposedSlotsTimezone = tzForSlots;
    updatedMeta.proposedSlotsAt = new Date().toISOString();
    // New offer → reset commitment-pursuit cadence so cron starts from step 0.
    delete updatedMeta.commitmentPursuitStep;
    delete updatedMeta.commitmentPursuitLastSentAt;
    await updateLead(leadId, { metadata: updatedMeta });
    return { reply: `No problem — would ${slot1Label} work, or is ${slot2Label} better? Or tell me a time that works for you.` };
  }

  return { reply: `No problem! Let us know what time works better for you and we'll get ${agentName} set up for the new time.` };
}

/**
 * Public helper for the commitment-pursuit cron (step 2: +2h refresh).
 *
 * Wraps {@link offerFreshSlotsAroundHint} so callers outside this module can
 * persist a new `proposedSlots` + `proposedSlotsAt` and return the SMS body
 * to dispatch, without duplicating the slot-search math. Throws if the
 * brokerage or lead cannot be found — the cron logs and skips on failure.
 */
export async function refreshProposedSlotsForLead(opts: {
  leadId: string;
  brokerageId: string;
  preface: string;
}): Promise<string> {
  const { leadId, brokerageId, preface } = opts;
  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
  if (!brokerage) throw new Error(`refreshProposedSlotsForLead: brokerage ${brokerageId} not found`);
  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!lead) throw new Error(`refreshProposedSlotsForLead: lead ${leadId} not found`);

  let agent: typeof users.$inferSelect | null = null;
  if (lead.assignedAgentId) {
    const [a] = await db.select().from(users).where(eq(users.id, lead.assignedAgentId)).limit(1);
    agent = a ?? null;
  }
  const agentAvail = agent ? {
    workingDays: agent.workingDays as number[] | null,
    workingHoursStart: agent.workingHoursStart,
    workingHoursEnd: agent.workingHoursEnd,
    timezone: agent.timezone,
  } : null;
  const tz = agent?.timezone ?? brokerage.timezone ?? "America/New_York";
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  return offerFreshSlotsAroundHint({
    leadId,
    brokerageId,
    brokerageHours: brokerage.businessHours,
    tz,
    agentAvail,
    meta,
    preface,
  });
}

/**
 * Handle a free-form (non-1/2/cancel) reply while the lead is awaiting_commitment.
 * Per the commitment-first contract, we do NOT escalate to human here — we keep the
 * lead in `awaiting_commitment` (AI-owned) and re-offer fresh slots, refreshing the
 * proposedSlots metadata + proposedSlotsAt so the SLA window restarts. Escalation
 * only happens via the commitment-timeout cron OR an explicit cancel/decline.
 */
async function handleAwaitingCommitmentFreeForm(opts: {
  leadId: string;
  brokerageId: string;
  agentName: string;
  replyBody: string;
  meta: Record<string, unknown>;
  aiSummary: string | null;
}): Promise<HandlerResult> {
  const { leadId, brokerageId, replyBody, meta } = opts;

  // Task #93: detect explicit free-form acceptance of an already-proposed slot.
  // If the lead replies with strong-affirmative intent ("yes", "ok", "sounds
  // good", "that works", "first one", "the morning one") AND we have stored
  // proposedSlots, treat it as picking slot 1 and route through the same
  // ensureCommittedLeadAccountability path that handleRescheduleSlotSelection
  // uses. This closes the gap where free-form "yes" replies never became
  // committed.
  const lower = replyBody.toLowerCase().trim();
  const proposed = (meta.proposedSlots as Array<{ iso: string; label: string }> | undefined) ?? [];
  // Set when a bare contextual hour resolves to a concrete time that doesn't
  // match an offered slot; consumed by the specific-intent commit path below.
  let forcedSpecificAt: string | null = null;
  if (proposed.length > 0) {
    const acceptanceWords = /\b(yes|yeah|yep|yup|ok|okay|sure|sounds good|works for me|that works|perfect|great|the (first|1st|second|2nd) (one|option|time)|first one|second one)\b/i;
    const slotOneRefs = /\b(first|1st|earlier|sooner)\b/i;
    const slotTwoRefs = /\b(second|2nd|later)\b/i;

    // Slot references alone count when they unambiguously identify one of the
    // two stored options. Affirmatives ("yes" / "ok") default to slot 1.
    // Vague time-of-day words ("morning", "afternoon") are intentionally NOT
    // treated as slot picks here — the parser below interprets them.
    const hasAffirmative = acceptanceWords.test(lower);
    const refersToSlotOne = slotOneRefs.test(lower);
    const refersToSlotTwo = slotTwoRefs.test(lower) && proposed.length >= 2;

    // Issue 4: a reply can be BOTH affirmative and carry a concrete
    // alternative ("12 15 works for me, can we do Tuesday tho"). The old code
    // saw "works for me" first and booked slot 1 — the wrong time. Detect a
    // concrete day/time signal up front. If the lead named a specific time,
    // prefer the *matching* proposed slot; if none matches, fall through to the
    // full parser below (which commits the stated time). Only take the plain
    // affirmative/slot-ref shortcut when there is NO alternative signal.
    const slotsTz = (meta.proposedSlotsTimezone as string) ?? "America/New_York";
    const earlyIntent = parseSchedulingIntent(replyBody, { tz: slotsTz });
    const statedAt =
      (earlyIntent.kind === "specific" || earlyIntent.kind === "third_party")
        ? earlyIntent.at ?? null
        : null;
    const hasDayToken =
      /\b(mon|tues?|wed|thur?s?|fri|sat|sun|today|tomorrow|next\s*week)/i.test(lower);
    const firstSlotDay = proposed[0]?.iso ? new Date(proposed[0].iso) : null;
    // A bare/explicit clock hour resolved against the day of the slots we
    // already offered ("12 works for me" when the offer was for Tuesday). Only
    // attempted when the parser found no stated time of its own AND the reply
    // actually contains a digit — a plain affirmative ("yes", "second") never
    // pays for the extra business-hours lookup, keeping the common path cheap.
    let contextualAt: Date | null = null;
    if (!statedAt && firstSlotDay && /\d/.test(replyBody)) {
      const [ctxBrokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
      const ctxMerged = mergeAgentAvailability(ctxBrokerage?.businessHours, null);
      const ctxHours = { days: ctxMerged.range.days, start: ctxMerged.range.start, end: ctxMerged.range.end };
      contextualAt = resolveContextualHourCommit(replyBody, { contextDay: firstSlotDay, hours: ctxHours, tz: slotsTz });
    }
    const resolvedAt = statedAt ?? (contextualAt ? contextualAt.toISOString() : null);
    const hasAltSignal = !!resolvedAt || hasDayToken;

    // Exact match of the stated wall-clock time to a proposed slot → pick that
    // pre-verified slot rather than blindly defaulting to slot 1.
    if (resolvedAt) {
      const wallStamp = (iso: string): string => {
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: slotsTz,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).formatToParts(new Date(iso));
        const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
        return `${g("year")}-${g("month")}-${g("day")} ${g("hour")}:${g("minute")}`;
      };
      const target = wallStamp(resolvedAt);
      const matchIdx = proposed.findIndex((s) => wallStamp(s.iso) === target);
      if (matchIdx >= 0) {
        const slotChoice: 1 | 2 = matchIdx === 1 ? 2 : 1;
        console.log(`[commitment-sms] Stated time matched proposed slot ${slotChoice} for lead=${leadId}`);
        return handleRescheduleSlotSelection({
          leadId,
          brokerageId,
          slotChoice,
          fromNumber: "",
          toNumber: "",
        });
      }
      // Bare contextual hour ("12 works for me") that didn't line up with either
      // offered slot — commit it as a concrete requested time via the
      // specific-intent path below instead of falling back to slot 1.
      if (contextualAt && !statedAt) {
        forcedSpecificAt = contextualAt.toISOString();
      }
    }

    // Clock-token fallback: the lead named a concrete clock time the parser did
    // not recognize as a scheduling intent — e.g. "the 12:15 one" (a colon but
    // no am/pm and no "at/around/by" preposition). Without this, such a reply
    // is a plain affirmative and defaults to slot 1 (the reported bug: an
    // explicit "the 12:15 one" booked the 9:15 slot). Only run when the parser
    // found no stated time (`!statedAt`), so the existing specific-time path is
    // untouched. Only tokens carrying a colon or an am/pm marker count as
    // times; bare numbers ("option 2", "the first one") are left to the
    // slot-ref / affirmative handling below.
    if (!resolvedAt) {
      const wallParts = (iso: string): { h12: number; minute: number; meridiem: "am" | "pm" } => {
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: slotsTz,
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).formatToParts(new Date(iso));
        const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
        const h24 = g("hour") % 24;
        return { h12: h24 % 12 === 0 ? 12 : h24 % 12, minute: g("minute"), meridiem: h24 < 12 ? "am" : "pm" };
      };

      type ClockToken = { h12: number; minute: number; meridiem: "am" | "pm" | null };
      const tokens: ClockToken[] = [];
      const norm12 = (h: number): number => (h % 12 === 0 ? 12 : h % 12);
      // Pattern A: hour with optional minutes AND an am/pm marker ("9am", "9:15 pm").
      const meridiemRe = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\b/gi;
      for (const m of lower.matchAll(meridiemRe)) {
        const hour = Number(m[1]);
        if (hour < 1 || hour > 23) continue;
        tokens.push({
          h12: norm12(hour),
          minute: m[2] ? Number(m[2]) : 0,
          meridiem: m[3].toLowerCase() === "a" ? "am" : "pm",
        });
      }
      // Pattern B: colon time with no am/pm ("12:15", "9:15").
      const colonRe = /\b(\d{1,2}):(\d{2})\b/g;
      for (const m of lower.matchAll(colonRe)) {
        const hour = Number(m[1]);
        const minute = Number(m[2]);
        if (hour < 0 || hour > 23 || minute > 59) continue;
        tokens.push({ h12: norm12(hour), minute, meridiem: null });
      }

      if (tokens.length > 0) {
        const slots = proposed.map((s) => wallParts(s.iso));
        const matchedIdx = new Set<number>();
        for (const tok of tokens) {
          slots.forEach((slot, idx) => {
            const hourMatch = slot.h12 === tok.h12 && slot.minute === tok.minute;
            const meridiemMatch = tok.meridiem === null || tok.meridiem === slot.meridiem;
            if (hourMatch && meridiemMatch) matchedIdx.add(idx);
          });
        }
        if (matchedIdx.size === 1) {
          const idx = [...matchedIdx][0];
          const slotChoice: 1 | 2 = idx === 1 ? 2 : 1;
          console.log(`[commitment-sms] Clock-token matched proposed slot ${slotChoice} for lead=${leadId}`);
          return handleRescheduleSlotSelection({
            leadId,
            brokerageId,
            slotChoice,
            fromNumber: "",
            toNumber: "",
          });
        }
      }
    }

    if (!hasAltSignal && (hasAffirmative || refersToSlotOne || refersToSlotTwo)) {
      const slotChoice: 1 | 2 = refersToSlotTwo ? 2 : 1;
      console.log(`[commitment-sms] Free-form acceptance detected for lead=${leadId}, routing to slot ${slotChoice}`);
      return handleRescheduleSlotSelection({
        leadId,
        brokerageId,
        slotChoice,
        fromNumber: "",
        toNumber: "",
      });
    }
  }

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);

  let agent: typeof users.$inferSelect | null = null;
  if (lead?.assignedAgentId) {
    const [a] = await db.select().from(users).where(eq(users.id, lead.assignedAgentId)).limit(1);
    agent = a ?? null;
  }
  const agentAvail = agent ? {
    workingDays: agent.workingDays as number[] | null,
    workingHoursStart: agent.workingHoursStart,
    workingHoursEnd: agent.workingHoursEnd,
    timezone: agent.timezone,
  } : null;
  const tz = agent?.timezone ?? brokerage?.timezone ?? "America/New_York";
  const merged = mergeAgentAvailability(brokerage?.businessHours, agentAvail);
  const hours = { days: merged.range.days, start: merged.range.start, end: merged.range.end };

  // ---- Free-form intent parsing ----
  let intent = parseSchedulingIntent(replyBody, { brokerageHours: hours, agentHours: hours, tz });
  // A bare contextual hour ("12 works for me") the parser can't recognize on
  // its own but which we resolved against the offered day above — treat it as an
  // explicit specific time so the commit path below books exactly that time.
  if (forcedSpecificAt && intent.kind !== "specific" && !(intent.kind === "third_party" && intent.at)) {
    intent = { kind: "specific", at: forcedSpecificAt, confidence: 0.75 };
  }
  console.log(`[commitment-sms] Free-form intent for lead=${leadId}:`, JSON.stringify(intent));

  // Contradiction / risky → straight to HUMAN_REVIEW. The AI must NOT keep
  // asking; a teammate steps in.
  if (intent.kind === "contradiction") {
    await escalateToHumanReview({
      leadId,
      brokerageId,
      reason: `contradiction: ${intent.reason}`,
      replyBody,
    });
    return { reply: `Thanks — I want to make sure we get this right. A teammate will text you back to lock in a time.` };
  }

  // Specific or third-party with a concrete time → commit *only when the time
  // is inside the agent/brokerage business hours*. Out-of-hours requests get a
  // soft counter-offer with the two nearest valid windows.
  if (intent.kind === "specific" || (intent.kind === "third_party" && intent.at)) {
    const requested = new Date((intent as { at: string }).at);
    const inHours = isWithinBusinessHours(requested, hours, tz);

    if (!inHours) {
      const requestedLabel = formatSlotForSms(requested, tz);
      return { reply: await offerFreshSlotsAroundHint({
        leadId,
        brokerageId,
        brokerageHours: brokerage?.businessHours,
        tz,
        agentAvail,
        meta,
        hint: requested,
        preface: `${requestedLabel} is outside our normal hours — here are two nearby options that work:`,
      }) };
    }

    // Verify against the agent's calendar when we have one.
    let verified = false;
    let calendarConnected = false;
    if (agent?.id) {
      const verify = await verifySlotForAgent({
        agentId: agent.id,
        start: requested,
        end: new Date(requested.getTime() + 30 * 60 * 1000),
      });
      calendarConnected = verify.connected;
      verified = verify.verified && verify.free;
      if (verify.error) {
        await emitCalendarError({
          leadId,
          brokerageId,
          reason: `verify_slot_failed:${verify.error}`,
          at: requested,
        });
      }
      // Connected but slot is busy → soft counter-offer rather than commit.
      if (verify.connected && verify.verified && !verify.free) {
        return { reply: await offerFreshSlotsAroundHint({
          leadId,
          brokerageId,
          brokerageHours: brokerage?.businessHours,
          tz,
          agentAvail,
          meta,
          hint: requested,
          preface: `That time looks booked — here are two close options:`,
        }) };
      }
    }

    const formatted = formatSlotForSms(requested, tz);
    const detail = verified
      ? `confirmed_consult: ${formatted}`
      : `callback_window: ${formatted}`;

    // Stamp verification metadata BEFORE ensureCommittedLeadAccountability
    // re-reads the row, so its newMeta merge preserves these flags. Also
    // clear `vagueClarificationAt` — the lead just gave us a concrete time
    // so the one-turn clarification budget resets for any future retries.
    const preMeta: Record<string, unknown> = {
      ...meta,
      commitmentSlotIso: requested.toISOString(),
      commitmentVerified: verified,
      commitmentLanguage: verified ? "confirmed_consult" : "callback_window",
      commitmentSourceDetail: "sms_freeform",
      calendarConnectedAtCommit: calendarConnected,
    };
    delete preMeta.vagueClarificationAt;
    await updateLead(leadId, { metadata: preMeta });

    // Single owner of post-commit side effects: runPostCommitmentFlow now
    // handles ensure-accountability + lead-confirmation SMS + agent handoff
    // + calendar event, all guarded by per-task idempotency stamps. The
    // previous direct calls to ensureCommittedLeadAccountability +
    // fire-and-forget calendar.createEvent here meant a free-form commit
    // bypassed the stamp gating and could race with the same-task entrypoint
    // from runPostQualificationDownstream → runPostCommitmentFlow, leading
    // to duplicate calendar events. The free-form path now matches the
    // slot-pick path: one entrypoint, idempotent on retry.
    await runPostCommitmentFlow({
      leadId,
      brokerageId,
      agentId: agent?.id ?? null,
      commitmentDetail: detail,
      // Source semantics: when the slot was free/busy-verified against the
      // agent's calendar, this row is calendar_verified — distinct from a
      // callback-window commit that came over SMS without verification.
      commitmentSource: verified ? "calendar_verified" : "sms",
      commitmentType: verified ? "confirmed_consult" : "callback_window",
    });

    // Task #236: this reply IS the single booking message the lead receives —
    // `runPostCommitmentFlow` no longer sends a separate confirmation SMS. The
    // copy states only the time and who will call and promises nothing else
    // (no "you'll get a confirm", no RESCHEDULE/CANCEL footer). "On the
    // calendar" is reserved for free/busy-verified commits; everything else
    // stays callback-window honest. `outboundAlreadySent: false` so the
    // orchestrator sends this one reply.
    const whoWillCall = await resolveWhoWillCall(leadId, agent?.name ?? null);
    return {
      reply: verified
        ? `You're all set — ${whoWillCall} will call you on ${formatted}.`
        : `You're all set — ${whoWillCall} will call you around ${formatted}.`,
      outboundAlreadySent: false,
    };
  }

  // Vague hint or negative window — these are clarification-budget paths.
  // Per the task spec we re-offer ONCE; if the lead replies vague again, we
  // escalate to HUMAN_REVIEW rather than loop indefinitely.
  if (intent.kind === "vague" || intent.kind === "negative_window") {
    const alreadyClarified = wasRecentlyVagueClarified(meta);
    if (alreadyClarified) {
      await escalateToHumanReview({
        leadId,
        brokerageId,
        reason: `vague_loop_after_clarification:${intent.kind}`,
        replyBody,
      });
      return { reply: `Thanks — let me have a teammate text you to land on a time. Talk soon!` };
    }

    // Mark the clarification attempt; offerFreshSlotsAroundHint persists meta
    // when it writes the new proposedSlots so the marker survives.
    const markedMeta = { ...meta, vagueClarificationAt: new Date().toISOString() };

    if (intent.kind === "vague") {
      const hint = intentToProposedTime(intent, hours, tz) ?? undefined;
      return { reply: await offerFreshSlotsAroundHint({
        leadId,
        brokerageId,
        brokerageHours: brokerage?.businessHours,
        tz,
        agentAvail,
        meta: markedMeta,
        hint,
        preface: hint
          ? `Got it — two options around ${formatSlotForSms(hint, tz)}. Which works better?`
          : `No problem — here are two fresh options. Which works better?`,
      }) };
    }

    // negative_window — acknowledge and re-offer outside excluded day/range.
    return { reply: await offerFreshSlotsAroundHint({
      leadId,
      brokerageId,
      brokerageHours: brokerage?.businessHours,
      tz,
      agentAvail,
      meta: markedMeta,
      hint: undefined,
      excludeDayIso: intent.excludes.day,
      excludeRange: intent.excludes.range,
      preface: `Understood — here are two other options. Which works better?`,
    }) };
  }

  // Third-party without a time ("can they call me?") — propose two windows.
  if (intent.kind === "third_party") {
    return { reply: await offerFreshSlotsAroundHint({
      leadId,
      brokerageId,
      brokerageHours: brokerage?.businessHours,
      tz,
      agentAvail,
      meta,
      hint: undefined,
      preface: `Yes — ${agent?.name ?? "your specialist"} can call you. Which works better?`,
    }) };
  }

  // Unknown — escalate to HUMAN_REVIEW immediately. Per the task spec, the AI
  // does NOT loop back with another clarifying question; a teammate steps in
  // and any further inbound is gated upstream by the `human_review` state.
  await escalateToHumanReview({
    leadId,
    brokerageId,
    reason: "free_form_unparseable",
    replyBody,
  });
  return { reply: `Thanks — a teammate will text you back to find a time that works. Talk soon!` };
}

/**
 * Offer two fresh business-hour slots and persist them as the new
 * `proposedSlots` metadata so a follow-up "1"/"2" still resolves cleanly.
 *
 * `hint`, when provided, is treated as a centerpoint: we begin slot search
 * from `hint - 1h` rather than `now`. `excludeDayIso` filters out an entire
 * local day (used for negative windows like "not Wednesday").
 */
async function offerFreshSlotsAroundHint(opts: {
  leadId: string;
  brokerageId: string;
  brokerageHours: string | null | undefined;
  tz: string;
  agentAvail: { workingDays: number[] | null; workingHoursStart: number | null; workingHoursEnd: number | null; timezone: string | null } | null;
  meta: Record<string, unknown>;
  hint?: Date;
  excludeDayIso?: string;
  excludeRange?: { before?: number; after?: number };
  preface: string;
}): Promise<string> {
  const { leadId, brokerageId, brokerageHours, tz, agentAvail, meta, hint, excludeDayIso, excludeRange, preface } = opts;
  // Pull more candidates when filtering may eliminate many — better to over-
  // fetch than fail to find two valid slots.
  const candidateCount = excludeRange ? 12 : 6;
  const startFrom = hint ? new Date(hint.getTime() - 60 * 60 * 1000) : undefined;
  const candidates = getNextAvailableSlots(brokerageHours, tz, candidateCount, startFrom, agentAvail);
  let filtered = candidates;
  if (excludeDayIso) {
    const exclude = new Date(excludeDayIso);
    filtered = filtered.filter((d) => !sameLocalDay(d, exclude, tz));
  }
  if (excludeRange) {
    filtered = filtered.filter((d) => {
      const h = localHourIn(d, tz);
      if (excludeRange.before !== undefined && h < excludeRange.before) return false;
      if (excludeRange.after !== undefined && h >= excludeRange.after) return false;
      return true;
    });
  }
  const top = filtered.slice(0, 2);
  if (top.length < 2) {
    return `Sorry, I'm having trouble pulling fresh times right now. Could you tell me a day and time window that works (e.g. "tomorrow afternoon")?`;
  }
  const newSlots = top.map((d) => ({ iso: d.toISOString(), label: formatSlotForSms(d, tz) }));
  const updatedMeta = { ...meta };
  updatedMeta.proposedSlots = newSlots;
  updatedMeta.proposedSlotsTimezone = tz;
  updatedMeta.proposedSlotsAt = new Date().toISOString();
  // A new slot offer restarts the commitment-pursuit cadence — without this
  // a lead carrying e.g. step=3 from a previous offer would skip the +30m
  // and +2h pursuit touches on the fresh offer entirely.
  delete updatedMeta.commitmentPursuitStep;
  delete updatedMeta.commitmentPursuitLastSentAt;
  await updateLead(leadId, {
    conversationState: "awaiting_commitment",
    metadata: updatedMeta,
  });
  return `${preface} ${newSlots[0].label}, or ${newSlots[1].label}? Or tell me a time that works for you.`;
}

/**
 * Centralized calendar error eventing. Every calendar read/write failure
 * across the SMS/voice surface routes through here so the dashboard's
 * `calendar.error` lead-event feed is reliable. Best-effort — we never let
 * an event-record failure crash the SMS reply path.
 */
async function emitCalendarError(opts: {
  leadId: string;
  brokerageId: string;
  reason: string;
  at?: Date;
}): Promise<void> {
  try {
    await recordLeadEvent({
      leadId: opts.leadId,
      brokerageId: opts.brokerageId,
      type: "calendar.error",
      actor: "system",
      metadata: {
        reason: opts.reason.slice(0, 240),
        ...(opts.at ? { at: opts.at.toISOString() } : {}),
      },
    });
  } catch (err) {
    console.warn(`[commitment-sms] emitCalendarError failed:`, err instanceof Error ? err.message : err);
  }
}

function localHourIn(d: Date, tz: string): number {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", hour12: false });
  return parseInt(fmt.format(d), 10);
}

/**
 * Returns true when a vague-clarification re-offer has already been issued in
 * the last 24h. Caller treats `true` as "do not loop — escalate to
 * HUMAN_REVIEW now". Cleared on any successful specific commit.
 */
function wasRecentlyVagueClarified(meta: Record<string, unknown>): boolean {
  const at = meta.vagueClarificationAt;
  if (typeof at !== "string") return false;
  const ts = Date.parse(at);
  if (isNaN(ts)) return false;
  return Date.now() - ts < 24 * 60 * 60 * 1000;
}

function sameLocalDay(a: Date, b: Date, tz: string): boolean {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(a) === fmt.format(b);
}

/**
 * Park the lead in `human_review` with a recorded reason. We deliberately do
 * NOT cancel — a teammate steps in, the AI stops driving the conversation.
 */
async function escalateToHumanReview(opts: {
  leadId: string;
  brokerageId: string;
  reason: string;
  replyBody: string;
}): Promise<void> {
  const { leadId, brokerageId, reason, replyBody } = opts;
  try {
    await updateLead(leadId, {
      conversationState: "human_review",
      conversationStateReason: `free_form_unparseable: ${reason}`.slice(0, 250),
    });
  } catch (err) {
    console.error(`[commitment-sms] escalateToHumanReview updateLead failed:`, err);
  }
  await recordLeadEvent({
    leadId,
    brokerageId,
    type: "human_review.required",
    actor: "ai",
    metadata: { reason, replySnippet: replyBody.slice(0, 240), source: "free_form_scheduling" },
  });
}

/**
 * Explicit decline ("cancel"/"stop"/"no thanks") while the lead is in
 * `awaiting_commitment`. Per the commitment-first contract this transitions
 * the lead to `handed_off` / `human_owned` (NOT `commitment_canceled`) and
 * fires the escalation downstream so a real teammate picks it up.
 */
async function handleAwaitingCommitmentDecline(opts: {
  leadId: string;
  brokerageId: string;
  agentName: string;
  meta: Record<string, unknown>;
  aiSummary: string | null;
}): Promise<string> {
  const { leadId, brokerageId, agentName, meta, aiSummary } = opts;

  const cleanedMeta = { ...meta };
  delete cleanedMeta.proposedSlots;
  delete cleanedMeta.proposedSlotsTimezone;
  delete cleanedMeta.proposedSlotsAt;
  delete cleanedMeta.vagueClarificationAt;

  await updateLead(leadId, {
    status: "needs_action",
    conversationState: "handed_off",
    conversationStateReason: "Lead declined to pick a time during commitment window",
    ownershipState: "human_owned",
    ownershipChangedAt: new Date(),
    needsActionReason: "lead_declined",
    metadata: cleanedMeta,
  });

  try {
    const { runPostQualificationDownstream } = await import("@/lib/pipeline/downstream");
    await runPostQualificationDownstream({
      leadId,
      brokerageId,
      channel: "sms",
      committed: false,
      escalated: true,
      humanReason: "Lead explicitly declined the offered slots",
      aiSummary: aiSummary ?? undefined,
      downstreamToken: `commitment-declined:${leadId}:${Date.now()}`,
    });
  } catch (err) {
    console.error(`[commitment-sms] Decline-escalation downstream failed:`, err);
  }

  return `No problem — ${agentName} will reach out shortly to find a time that works better for you.`;
}

async function handleCancel(
  leadId: string,
  brokerageId: string,
  agentName: string,
): Promise<string> {
  const activeTasks = await db.select().from(agentTasks)
    .where(eq(agentTasks.leadId, leadId))
    .orderBy(desc(agentTasks.createdAt));

  for (const task of activeTasks) {
    if (task.status === "pending" || task.status === "overdue") {
      await db.update(agentTasks).set({
        status: "canceled",
        updatedAt: new Date(),
      }).where(eq(agentTasks.id, task.id));
    }
  }

  const [leadRow] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  const cleanedMeta = { ...((leadRow?.metadata ?? {}) as Record<string, unknown>) };
  delete cleanedMeta.proposedSlots;
  delete cleanedMeta.proposedSlotsTimezone;
  delete cleanedMeta.proposedSlotsAt;
  delete cleanedMeta.vagueClarificationAt;

  await updateLead(leadId, {
    conversationState: "commitment_canceled",
    status: "qualified",
    metadata: cleanedMeta,
  });

  return "No problem — your appointment has been canceled. If you change your mind, just text us back.";
}

function handleLogistics(body: string, agentName: string, committedTime: string): string {
  if (/how\s*long/.test(body)) {
    return `Most initial consultations take about 15-30 minutes. ${agentName} will cover everything you need!`;
  }
  if (/where|address|office/.test(body)) {
    return `${agentName} will give you all the details when they reach out. The initial consultation is typically done by phone.`;
  }
  if (/bring|prepare/.test(body)) {
    return `No preparation needed — ${agentName} will walk you through everything during your consultation.`;
  }
  return `Great question! ${agentName} can fill you in on all the details during your consult. You're all set for now!`;
}

export async function handleRescheduleSlotSelection(opts: {
  leadId: string;
  brokerageId: string;
  slotChoice: number;
  fromNumber: string;
  toNumber: string;
}): Promise<HandlerResult> {
  const { leadId, brokerageId, slotChoice } = opts;

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
  if (!brokerage) return { reply: "Sorry, something went wrong. Please try again." };

  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);

  let agent: typeof users.$inferSelect | null = null;
  if (lead?.assignedAgentId) {
    const [a] = await db.select().from(users).where(eq(users.id, lead.assignedAgentId)).limit(1);
    agent = a ?? null;
  }

  const agentAvail = agent ? {
    workingDays: agent.workingDays as number[] | null,
    workingHoursStart: agent.workingHoursStart,
    workingHoursEnd: agent.workingHoursEnd,
    timezone: agent.timezone,
  } : null;
  const timezone = agent?.timezone ?? brokerage.timezone ?? "America/New_York";

  const leadMeta = (lead?.metadata ?? {}) as Record<string, unknown>;
  const storedSlots = Array.isArray(leadMeta.proposedSlots)
    ? (leadMeta.proposedSlots as Array<{ iso?: string; label?: string }>)
    : null;
  const storedTz = typeof leadMeta.proposedSlotsTimezone === "string"
    ? leadMeta.proposedSlotsTimezone
    : timezone;

  let selectedSlot: Date | null = null;
  let formattedTime = "";
  const isAwaitingCommitment = lead?.conversationState === "awaiting_commitment";

  if (storedSlots && storedSlots[slotChoice - 1]?.iso) {
    const candidate = new Date(storedSlots[slotChoice - 1].iso!);
    if (!isNaN(candidate.getTime()) && candidate.getTime() > Date.now()) {
      selectedSlot = candidate;
      formattedTime = storedSlots[slotChoice - 1].label ?? formatSlotForSms(candidate, storedTz);
    }
  }

  if (!selectedSlot && isAwaitingCommitment) {
    const freshSlots = getNextAvailableSlots(brokerage.businessHours, timezone, 2, undefined, agentAvail);
    if (freshSlots.length >= 2) {
      const label1 = formatSlotForSms(freshSlots[0], timezone);
      const label2 = formatSlotForSms(freshSlots[1], timezone);
      const refreshedMeta = { ...(lead?.metadata as Record<string, unknown> ?? {}) };
      refreshedMeta.proposedSlots = [
        { iso: freshSlots[0].toISOString(), label: label1 },
        { iso: freshSlots[1].toISOString(), label: label2 },
      ];
      refreshedMeta.proposedSlotsTimezone = timezone;
      refreshedMeta.proposedSlotsAt = new Date().toISOString();
      await updateLead(leadId, { metadata: refreshedMeta });
      return { reply: `Those times have passed — would ${label1} work, or is ${label2} better? Or just text a time that works for you.` };
    }
    return { reply: `That time isn't available anymore. What time works for a quick call today or tomorrow?` };
  }

  if (!selectedSlot) {
    const slots = getNextAvailableSlots(brokerage.businessHours, timezone, 2, undefined, agentAvail);
    selectedSlot = slots[slotChoice - 1] ?? null;
    if (selectedSlot) formattedTime = formatSlotForSms(selectedSlot, timezone);
  }

  if (!selectedSlot) return { reply: "Sorry, that option isn't available. Please try again." };

  const previousState = lead?.conversationState ?? "";

  // Free/busy verify the picked slot before promising "confirmed". If the
  // agent's calendar isn't connected, or the slot is busy, or verification
  // errors out, we downgrade to callback_window language and metadata so the
  // outbound SMS stays honest.
  let pickVerified = false;
  let pickCalendarConnected = false;
  if (agent?.id) {
    const verify = await verifySlotForAgent({
      agentId: agent.id,
      start: selectedSlot,
      end: new Date(selectedSlot.getTime() + 30 * 60 * 1000),
    });
    pickCalendarConnected = verify.connected;
    pickVerified = verify.verified && verify.free;
    if (verify.error) {
      await emitCalendarError({
        leadId,
        brokerageId,
        reason: `verify_slot_pick_failed:${verify.error}`,
        at: selectedSlot,
      });
    }
  }

  const newCommitmentDetail = pickVerified
    ? `confirmed_consult: ${formattedTime}`
    : `callback_window: ${formattedTime}`;

  // Strip the proposed-slot scratch metadata before enforcement persists state,
  // and stamp verification flags so buildLeadConfirmationSms picks the right
  // language. `commitmentLanguage` mirrors the boolean for downstream readers.
  const cleanedMeta: Record<string, unknown> = { ...(lead?.metadata as Record<string, unknown> ?? {}) };
  delete cleanedMeta.proposedSlots;
  delete cleanedMeta.proposedSlotsTimezone;
  delete cleanedMeta.proposedSlotsAt;
  delete cleanedMeta.vagueClarificationAt;
  cleanedMeta.commitmentSlotIso = selectedSlot.toISOString();
  cleanedMeta.commitmentVerified = pickVerified;
  cleanedMeta.commitmentLanguage = pickVerified ? "confirmed_consult" : "callback_window";
  cleanedMeta.commitmentSourceDetail = "sms_slot_pick";
  cleanedMeta.calendarConnectedAtCommit = pickCalendarConnected;
  if (lead) {
    await updateLead(leadId, { metadata: cleanedMeta });
  }

  // Single owner of post-commitment side effects: runPostCommitmentFlow now
  // handles ensure-accountability + lead-confirmation SMS + agent handoff +
  // calendar event, all guarded by per-task idempotency stamps. The previous
  // direct calls to ensureCommittedLeadAccountability + sendAgentHandoffNotification +
  // calendar.createEvent here meant a slot pick from `awaiting_commitment`
  // ran the side effects twice (here, then again via runPostQualificationDownstream).
  await runPostCommitmentFlow({
    leadId,
    brokerageId,
    agentId: lead?.assignedAgentId ?? null,
    commitmentDetail: newCommitmentDetail,
    // calendar_verified when free/busy was clean; otherwise the SMS surface.
    commitmentSource: pickVerified ? "calendar_verified" : "sms",
    commitmentType: pickVerified ? "confirmed_consult" : "callback_window",
  });

  if (lead) {
    try {
      const { attributeRescueCommitted } = await import("@/lib/rescue/attribution");
      await attributeRescueCommitted({ id: leadId, budget: (lead as { budget?: string | null }).budget ?? null });
    } catch (err) {
      console.warn("[commitment] rescue attribution failed:", err instanceof Error ? err.message : err);
    }
  }

  if (previousState === "awaiting_commitment") {
    try {
      const { runPostQualificationDownstream } = await import("@/lib/pipeline/downstream");
      // The committed branch of runPostQualificationDownstream re-invokes
      // runPostCommitmentFlow, which is safe — the per-task idempotency
      // stamps written above will short-circuit lead SMS, agent handoff,
      // and calendar event creation. We still want this call so NBA scoring,
      // CRM push, qualification notifications, and the brokerage webhook
      // fire for the freshly-committed lead.
      await runPostQualificationDownstream({
        leadId,
        brokerageId,
        channel: "sms",
        committed: true,
        commitmentDetail: newCommitmentDetail,
        aiSummary: lead?.aiSummary ?? undefined,
        downstreamToken: `commitment:${leadId}:${selectedSlot.toISOString()}`,
      });
    } catch (err) {
      console.error(`[commitment-sms] Post-qualification downstream after commitment failed:`, err);
    }
  }

  // Task #236: this reply IS the single booking message the lead receives —
  // `runPostCommitmentFlow` no longer sends a separate confirmation SMS. The
  // copy states only the time and who will call and promises nothing else.
  // "On the calendar" is reserved for free/busy-verified commits; everything
  // else stays callback-window honest. `outboundAlreadySent: false` so the
  // orchestrator sends this one reply.
  const whoWillCall = await resolveWhoWillCall(leadId, agent?.name ?? null);
  return {
    reply: pickVerified
      ? `You're all set — ${whoWillCall} will call you on ${formattedTime}.`
      : `You're all set — ${whoWillCall} will call you around ${formattedTime}.`,
    outboundAlreadySent: false,
  };
}
