import { db } from "./db";
import { brokerages, leads } from "./db/schema";
import { eq, inArray } from "drizzle-orm";
import { validatePhoneNumber } from "./phone-validation";

/**
 * Shared Twilio inbound routing resolver.
 *
 * Inbound SMS/voice traffic must be mapped to exactly one brokerage. Getting
 * this wrong is launch-blocking: a missed match means a lead is silently
 * ignored, and a wrong match means we greet a caller as the wrong business.
 *
 * The resolver fails CLOSED with an explicit reason whenever the mapping is
 * ambiguous (duplicate numbers, duplicate Messaging Service SIDs, conflicting
 * number-vs-service matches, ambiguous lead-phone tenant matches). Callers can
 * then surface a diagnostic instead of guessing.
 *
 * Two modes:
 *   - SMS (lenient): may fall back to a Messaging Service SID match and, when
 *     explicitly allowed, to a single-tenant lead-phone match.
 *   - Voice (strict, `requireConfiguredNumber: true`): number-only resolution.
 *     Never falls back to a service or lead-phone match so a call can only ever
 *     greet as the brokerage configured for that exact number.
 */

export type TwilioRouteFailureReason =
  | "missing_sender"
  | "no_match"
  | "duplicate_number"
  | "duplicate_messaging_service"
  | "conflicting_number_vs_service"
  | "ambiguous_lead_phone";

export type TwilioRouteMatchedBy = "number" | "messaging_service" | "lead_phone";

/** Minimal structural shape the decision logic needs. Full brokerage rows satisfy it. */
export interface RouteCandidate {
  id: string;
  name?: string | null;
  twilioFromNumber?: string | null;
  twilioMessagingServiceSid?: string | null;
  subscriptionStatus?: string | null;
  messagingPaused?: boolean | null;
}

export interface TwilioRouteResult<T extends RouteCandidate = RouteCandidate> {
  ok: boolean;
  brokerageId: string | null;
  brokerage: T | null;
  matchedBy: TwilioRouteMatchedBy | null;
  reason: TwilioRouteFailureReason | null;
  detail?: string;
}

function dedupeById<T extends RouteCandidate>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    if (!r || !r.id || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out;
}

/** Normalize a phone number for comparison; returns null when there is nothing usable. */
export function normalizeTwilioNumber(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const result = validatePhoneNumber(trimmed);
  return result.normalized || null;
}

/**
 * Pure decision function. Given the candidate brokerages matched by number,
 * messaging service, and (optionally) lead phone, decide the single route or
 * fail closed. No DB access — fully unit-testable.
 */
export function chooseInboundBrokerageRoute<T extends RouteCandidate>(input: {
  to?: string | null;
  messagingServiceSid?: string | null;
  numberMatches: T[];
  serviceMatches?: T[];
  leadPhoneMatches?: T[];
  allowLeadPhoneFallback?: boolean;
  requireConfiguredNumber?: boolean;
}): TwilioRouteResult<T> {
  const numberMatches = dedupeById(input.numberMatches ?? []);
  const serviceMatches = dedupeById(input.serviceMatches ?? []);
  const leadPhoneMatches = dedupeById(input.leadPhoneMatches ?? []);
  const requireConfiguredNumber = input.requireConfiguredNumber ?? false;
  const allowLeadPhoneFallback = input.allowLeadPhoneFallback ?? false;
  const to = (input.to ?? "").trim();
  const messagingServiceSid = (input.messagingServiceSid ?? "").trim();

  const fail = (reason: TwilioRouteFailureReason, detail: string): TwilioRouteResult<T> => ({
    ok: false,
    brokerageId: null,
    brokerage: null,
    matchedBy: null,
    reason,
    detail,
  });
  const succeed = (b: T, matchedBy: TwilioRouteMatchedBy): TwilioRouteResult<T> => ({
    ok: true,
    brokerageId: b.id,
    brokerage: b,
    matchedBy,
    reason: null,
  });

  // Duplicate configured number is always unsafe — fail closed in every mode.
  if (numberMatches.length > 1) {
    return fail(
      "duplicate_number",
      `To number ${to || "(none)"} is configured on ${numberMatches.length} brokerages: ${numberMatches.map((b) => b.id).join(", ")}`,
    );
  }
  const numberMatch = numberMatches[0] ?? null;

  // Strict (voice) mode: number-only. Never consider service or lead-phone.
  if (requireConfiguredNumber) {
    if (!to) return fail("missing_sender", "No To number present on inbound request");
    if (!numberMatch) return fail("no_match", `No brokerage is configured for number ${to}`);
    return succeed(numberMatch, "number");
  }

  // Duplicate messaging service is unsafe whenever the service could decide.
  if (serviceMatches.length > 1) {
    return fail(
      "duplicate_messaging_service",
      `MessagingServiceSid ${messagingServiceSid || "(none)"} is configured on ${serviceMatches.length} brokerages: ${serviceMatches.map((b) => b.id).join(", ")}`,
    );
  }
  const serviceMatch = serviceMatches[0] ?? null;

  // A number match and a service match that disagree is a misconfiguration.
  if (numberMatch && serviceMatch && numberMatch.id !== serviceMatch.id) {
    return fail(
      "conflicting_number_vs_service",
      `number → ${numberMatch.id} but messaging service → ${serviceMatch.id}`,
    );
  }

  if (numberMatch) return succeed(numberMatch, "number");
  if (serviceMatch) return succeed(serviceMatch, "messaging_service");

  // Lead-phone fallback: only when explicitly allowed and unambiguous.
  if (allowLeadPhoneFallback && leadPhoneMatches.length > 0) {
    if (leadPhoneMatches.length > 1) {
      return fail(
        "ambiguous_lead_phone",
        `inbound phone maps to ${leadPhoneMatches.length} brokerages: ${leadPhoneMatches.map((b) => b.id).join(", ")}`,
      );
    }
    return succeed(leadPhoneMatches[0], "lead_phone");
  }

  if (!to && !messagingServiceSid) {
    return fail("missing_sender", "No To number or MessagingServiceSid present on inbound request");
  }

  return fail(
    "no_match",
    `No brokerage matched To ${to || "(none)"}${messagingServiceSid ? ` / service ${messagingServiceSid}` : ""}`,
  );
}

type BrokerageRow = typeof brokerages.$inferSelect;

/**
 * DB-backed resolver. Loads candidate brokerages, then delegates to the pure
 * `chooseInboundBrokerageRoute` decision function.
 */
export async function resolveBrokerageForTwilioInbound(input: {
  to: string;
  from?: string | null;
  messagingServiceSid?: string | null;
  allowLeadPhoneFallback?: boolean;
  requireConfiguredNumber?: boolean;
}): Promise<TwilioRouteResult<BrokerageRow>> {
  const toNorm = normalizeTwilioNumber(input.to);
  const messagingServiceSid = input.messagingServiceSid?.trim() || null;

  const numberMatches = toNorm
    ? await db.select().from(brokerages).where(eq(brokerages.twilioFromNumber, toNorm))
    : [];

  let serviceMatches: BrokerageRow[] = [];
  if (!input.requireConfiguredNumber && messagingServiceSid) {
    serviceMatches = await db
      .select()
      .from(brokerages)
      .where(eq(brokerages.twilioMessagingServiceSid, messagingServiceSid));
  }

  let leadPhoneMatches: BrokerageRow[] = [];
  if (!input.requireConfiguredNumber && input.allowLeadPhoneFallback && input.from) {
    const fromNorm = normalizeTwilioNumber(input.from);
    if (fromNorm) {
      const rows = await db
        .select({ brokerageId: leads.brokerageId })
        .from(leads)
        .where(eq(leads.phone, fromNorm))
        .limit(10);
      const distinctIds = Array.from(
        new Set(rows.map((r) => r.brokerageId).filter((id): id is string => !!id)),
      );
      if (distinctIds.length > 0) {
        leadPhoneMatches = await db
          .select()
          .from(brokerages)
          .where(inArray(brokerages.id, distinctIds));
      }
    }
  }

  return chooseInboundBrokerageRoute<BrokerageRow>({
    to: toNorm,
    messagingServiceSid,
    numberMatches,
    serviceMatches,
    leadPhoneMatches,
    allowLeadPhoneFallback: input.allowLeadPhoneFallback,
    requireConfiguredNumber: input.requireConfiguredNumber,
  });
}

/** Human-readable, broker-friendly summary of a route failure for logs/diagnostics. */
export function summarizeTwilioRouteFailure(result: TwilioRouteResult): string {
  if (result.ok) return "ok";
  const base: Record<TwilioRouteFailureReason, string> = {
    missing_sender: "No sending number was provided on the inbound request",
    no_match: "No brokerage is configured for this number",
    duplicate_number: "This number is configured on more than one brokerage",
    duplicate_messaging_service: "This Messaging Service is configured on more than one brokerage",
    conflicting_number_vs_service: "The number and Messaging Service point to different brokerages",
    ambiguous_lead_phone: "This contact exists under more than one brokerage",
  };
  const reason = result.reason ? base[result.reason] : "Unknown routing failure";
  return result.detail ? `${reason} (${result.detail})` : reason;
}
