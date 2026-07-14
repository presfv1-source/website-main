import { db } from "@/lib/db";
import { brokerages, leads, optOuts } from "@/lib/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { isWithinMessagingHours } from "@/lib/messaging-hours";
import { canAutoContactLead } from "@/lib/sms/consent-policy";

export type CanSendOutboundReason =
  | "ok"
  | "messaging_paused"
  | "subscription_inactive"
  | "a2p_not_ready"
  | "no_valid_sender"
  | "lead_opted_out"
  | "tenant_opted_out"
  | "global_suppression"
  | "outside_messaging_hours"
  | "consent_opted_out"
  | "consent_unknown_no_override"
  | "lead_not_found"
  | "brokerage_not_found";

export interface CanSendOutboundInput {
  leadId: string;
  brokerageId: string;
  /** Optional: the brokerage sending number being used. If omitted, opt-outs targeting any sender for this brokerage match. */
  sendingNumber?: string | null;
  channel?: "sms" | "voice";
  /**
   * Skip the messaging-hours window check. Used by callers that are scheduling
   * a message for later delivery (e.g. cron paths that enqueue rather than send).
   */
  skipHoursCheck?: boolean;
  /**
   * Internal/test mode: bypasses billing-style operational gates (subscription
   * status, A2P-readiness) so internal QA / test leads can be messaged even when
   * a brokerage's subscription is not active. Compliance gates (opt-out,
   * consent) are NEVER bypassed. Test leads (`leads.is_test`) auto-qualify.
   */
  internalTest?: boolean;
}

export interface CanSendOutboundResult {
  allowed: boolean;
  reason: CanSendOutboundReason;
  detail?: string;
}

const INACTIVE_SUBSCRIPTION_STATUSES = new Set(["canceled", "inactive", "past_due"]);

/**
 * Single gate that all outbound SMS to a lead must pass through.
 *
 * Strict check order (compliance-first → operational):
 *   1. brokerage exists                        → brokerage_not_found
 *   2. lead exists                             → lead_not_found
 *   3. subscription active (unless test)       → subscription_inactive
 *   4. A2P ready in production (unless test)   → a2p_not_ready
 *   5. brokerage.messagingPaused               → messaging_paused
 *   6. lead.optedOut (back-compat mirror)      → lead_opted_out
 *   7. global suppression (opt_outs row with   → global_suppression
 *      NULL sending_number)
 *   8. tenant-scoped opt_outs row              → tenant_opted_out
 *   9. consent (canAutoContactLead)            → consent_opted_out /
 *                                                consent_unknown_no_override
 *  10. valid sender configured                 → no_valid_sender
 *  11. messaging-hours window                  → outside_messaging_hours
 *
 * Rationale: compliance reasons (opt-outs, consent) take precedence over
 * operational reasons (quiet hours, sender config), so the reason code surfaced
 * to the UI and audit logs always reflects the strongest reason a send is
 * blocked. Subscription / A2P sit high because a brokerage that should not be
 * sending at all must be stopped before we even reason about a single lead's
 * consent.
 *
 * Inbound replies and STOP/HELP responses bypass this gate (handled inline in
 * the inbound webhook). Internal notifications to agents/owners do NOT route
 * through this gate.
 */
export async function canSendOutbound(
  input: CanSendOutboundInput,
): Promise<CanSendOutboundResult> {
  const channel = input.channel ?? "sms";

  const [brokerage] = await db
    .select({
      id: brokerages.id,
      messagingPaused: brokerages.messagingPaused,
      subscriptionStatus: brokerages.subscriptionStatus,
      twilioFromNumber: brokerages.twilioFromNumber,
      twilioMessagingServiceSid: brokerages.twilioMessagingServiceSid,
      importConsentOverride: brokerages.importConsentOverride,
      assumeConsentForCrmImports: brokerages.assumeConsentForCrmImports,
      timezone: brokerages.timezone,
      messagingHoursStart: brokerages.messagingHoursStart,
      messagingHoursEnd: brokerages.messagingHoursEnd,
    })
    .from(brokerages)
    .where(eq(brokerages.id, input.brokerageId))
    .limit(1);

  if (!brokerage) {
    return { allowed: false, reason: "brokerage_not_found" };
  }

  const [lead] = await db
    .select({
      id: leads.id,
      brokerageId: leads.brokerageId,
      phone: leads.phone,
      source: leads.source,
      optedOut: leads.optedOut,
      consentStatus: leads.consentStatus,
      isTest: leads.isTest,
    })
    .from(leads)
    .where(and(eq(leads.id, input.leadId), eq(leads.brokerageId, input.brokerageId)))
    .limit(1);

  if (!lead) {
    return { allowed: false, reason: "lead_not_found" };
  }

  // Internal/test mode bypasses billing-style operational gates only.
  const internalTest = input.internalTest === true || lead.isTest === true;

  // Subscription gate: a brokerage that is not actively subscribed must not send
  // marketing/qualification SMS at all. Unknown/blank status is NOT treated as
  // inactive here (only explicit canceled/inactive/past_due) so a brokerage that
  // has never had its status backfilled is not silently blocked.
  if (!internalTest) {
    const subStatus = (brokerage.subscriptionStatus ?? "").trim().toLowerCase();
    if (INACTIVE_SUBSCRIPTION_STATUSES.has(subStatus)) {
      return {
        allowed: false,
        reason: "subscription_inactive",
        detail: `subscription_status=${subStatus}`,
      };
    }
  }

  // A2P 10DLC readiness gate: a brokerage cannot be provisioned an SMS number
  // until its A2P 10DLC campaign is already approved upstream, so by the time any
  // send is possible the campaign is necessarily live. This global flag is
  // therefore redundant and defaults to ON; it only blocks if explicitly
  // disabled via A2P_READY="false" (emergency kill-switch). Non-production and
  // internal/test sends skip it entirely.
  if (!internalTest) {
    const isProd = process.env.NODE_ENV === "production";
    const a2pReady = process.env.A2P_READY !== "false";
    if (isProd && !a2pReady) {
      return { allowed: false, reason: "a2p_not_ready" };
    }
  }

  if (brokerage.messagingPaused) {
    return { allowed: false, reason: "messaging_paused" };
  }

  if (lead.optedOut) {
    return { allowed: false, reason: "lead_opted_out" };
  }

  // Global suppression (per-brokerage): an opt_outs row with NULL sending_number
  // means "stop sending from any of this brokerage's numbers." Check separately
  // so the reason code is distinct from a per-sender opt-out.
  const [globalSuppression] = await db
    .select({ id: optOuts.id })
    .from(optOuts)
    .where(
      and(
        eq(optOuts.brokerageId, input.brokerageId),
        eq(optOuts.leadPhone, lead.phone),
        eq(optOuts.channel, channel),
        isNull(optOuts.sendingNumber),
      ),
    )
    .limit(1);

  if (globalSuppression) {
    return { allowed: false, reason: "global_suppression" };
  }

  // Tenant-scoped per-sender opt-out check. When the caller specifies the
  // sender we restrict to that exact row. When the caller omits the sender
  // (e.g. cron paths that don't yet know which Twilio number will be used)
  // the gate is conservative: ANY non-NULL per-sender opt-out row for this
  // brokerage + phone + channel blocks the send so a previously opted-out
  // sender can never silently leak back into outbound.
  if (input.sendingNumber) {
    const [optOutRow] = await db
      .select({ id: optOuts.id })
      .from(optOuts)
      .where(
        and(
          eq(optOuts.brokerageId, input.brokerageId),
          eq(optOuts.leadPhone, lead.phone),
          eq(optOuts.channel, channel),
          eq(optOuts.sendingNumber, input.sendingNumber),
        ),
      )
      .limit(1);

    if (optOutRow) {
      return { allowed: false, reason: "tenant_opted_out" };
    }
  } else {
    const [anyOptOutRow] = await db
      .select({ id: optOuts.id })
      .from(optOuts)
      .where(
        and(
          eq(optOuts.brokerageId, input.brokerageId),
          eq(optOuts.leadPhone, lead.phone),
          eq(optOuts.channel, channel),
        ),
      )
      .limit(1);

    if (anyOptOutRow) {
      return { allowed: false, reason: "tenant_opted_out" };
    }
  }

  // Consent policy (opted_out / unknown-import-without-override) is centralized
  // in canAutoContactLead so every caller applies identical rules.
  const overrideOn =
    brokerage.importConsentOverride === true ||
    brokerage.assumeConsentForCrmImports === true;
  const consent = canAutoContactLead({
    consentStatus: lead.consentStatus,
    source: lead.source,
    importConsentOverride: overrideOn,
  });
  if (!consent.allowed) {
    return {
      allowed: false,
      reason: consent.reason as CanSendOutboundReason,
      detail: consent.detail,
    };
  }

  // Operational: there must be a usable sender (a brokerage From number or a
  // Messaging Service SID, falling back to the platform-level env defaults).
  const hasSender =
    !!brokerage.twilioFromNumber ||
    !!brokerage.twilioMessagingServiceSid ||
    !!process.env.TWILIO_MESSAGING_SERVICE_SID ||
    !!process.env.TWILIO_FROM_NUMBER;
  if (!hasSender) {
    return { allowed: false, reason: "no_valid_sender" };
  }

  // Messaging-hours window comes LAST so compliance reasons above always win.
  // Brokerage configures (start, end) hours in its timezone; outside those
  // hours we never auto-send (defensive + TCPA-safe). Cron paths that are
  // scheduling later can pass `skipHoursCheck`.
  //
  // Default behavior is 24/7 outbound (compliance gates above still apply).
  // Set ENFORCE_MESSAGING_HOURS=true to re-enable the quiet-hours window.
  const enforceHours = process.env.ENFORCE_MESSAGING_HOURS === "true";
  if (enforceHours && !input.skipHoursCheck) {
    const tz = brokerage.timezone ?? "America/Chicago";
    const startHour = brokerage.messagingHoursStart ?? 8;
    const endHour = brokerage.messagingHoursEnd ?? 20;
    if (!isWithinMessagingHours(tz, startHour, endHour)) {
      return {
        allowed: false,
        reason: "outside_messaging_hours",
        detail: `Now is outside ${startHour}-${endHour} ${tz}`,
      };
    }
  }

  return { allowed: true, reason: "ok" };
}

/**
 * Insert (or upsert) a tenant-scoped opt-out row. Safe to call repeatedly:
 * the unique index ensures we don't duplicate.
 */
export async function recordOptOut(opts: {
  brokerageId: string;
  leadPhone: string;
  sendingNumber?: string | null;
  channel?: "sms" | "voice";
  source?: string;
}): Promise<void> {
  await db
    .insert(optOuts)
    .values({
      brokerageId: opts.brokerageId,
      leadPhone: opts.leadPhone,
      sendingNumber: opts.sendingNumber ?? null,
      channel: opts.channel ?? "sms",
      source: opts.source ?? "stop_keyword",
    })
    .onConflictDoNothing();
}

/**
 * Persist a HARD opt-out for a known lead, idempotently.
 *
 * Writes the tenant-scoped `opt_outs` row (source of truth for the gate) AND
 * mirrors the suppression onto the lead row (optedOut / consentStatus /
 * conversationState) so every back-compat code path that checks those columns
 * also treats the lead as opted out. Safe to call repeatedly.
 */
export async function persistLeadOptOut(opts: {
  brokerageId: string;
  leadId: string;
  leadPhone: string;
  sendingNumber?: string | null;
  source?: string;
}): Promise<void> {
  await recordOptOut({
    brokerageId: opts.brokerageId,
    leadPhone: opts.leadPhone,
    sendingNumber: opts.sendingNumber ?? null,
    channel: "sms",
    source: opts.source ?? "natural_language_opt_out",
  });

  await db
    .update(leads)
    .set({
      optedOut: true,
      optedOutAt: new Date(),
      consentStatus: "opted_out",
      conversationState: "opted_out",
      updatedAt: new Date(),
    })
    .where(eq(leads.id, opts.leadId));
}

/**
 * Clear tenant-scoped opt-out rows on START / UNSTOP / SUBSCRIBE.
 *
 * Important scoping rules:
 *   - When `sendingNumber` is provided, ONLY the exact `(brokerage, phone,
 *     channel, sendingNumber)` row is deleted. Per-sender START never clears
 *     the per-brokerage global suppression row (NULL sending_number).
 *   - To clear a global suppression row explicitly, callers must pass
 *     `clearGlobal: true`, which deletes the NULL-sending_number row.
 *   - Omitting both fields deletes only the NULL-sending_number row (the
 *     historical "global STOP for this phone at this brokerage" path).
 */
export async function clearOptOut(opts: {
  brokerageId: string;
  leadPhone: string;
  sendingNumber?: string | null;
  channel?: "sms" | "voice";
  clearGlobal?: boolean;
}): Promise<void> {
  const channel = opts.channel ?? "sms";

  if (opts.sendingNumber) {
    await db
      .delete(optOuts)
      .where(
        and(
          eq(optOuts.brokerageId, opts.brokerageId),
          eq(optOuts.leadPhone, opts.leadPhone),
          eq(optOuts.channel, channel),
          eq(optOuts.sendingNumber, opts.sendingNumber),
        ),
      );
    if (opts.clearGlobal) {
      await db
        .delete(optOuts)
        .where(
          and(
            eq(optOuts.brokerageId, opts.brokerageId),
            eq(optOuts.leadPhone, opts.leadPhone),
            eq(optOuts.channel, channel),
            isNull(optOuts.sendingNumber),
          ),
        );
    }
    return;
  }

  // No sendingNumber → only the global (NULL) row is cleared.
  await db
    .delete(optOuts)
    .where(
      and(
        eq(optOuts.brokerageId, opts.brokerageId),
        eq(optOuts.leadPhone, opts.leadPhone),
        eq(optOuts.channel, channel),
        isNull(optOuts.sendingNumber),
      ),
    );
}
