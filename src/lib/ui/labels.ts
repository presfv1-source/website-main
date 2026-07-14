/**
 * LeadHandler.ai — broker-friendly copy mapping.
 *
 * Single source of truth for translating internal model values
 * (lead status, ownership state, NBA action, risk level, canonical state)
 * into the language brokers and agents see in the UI.
 *
 * Keep this file the only place these strings live. Surfaces should import
 * from here rather than redefining their own label maps. Internal/technical
 * jargon (Twilio, NBA, gate, payload, webhook, etc.) must NEVER leak into
 * broker- or agent-facing copy — only into platform admin / advanced areas.
 */

import type { LeadStatus } from "@/lib/types";
import type { LeadCanonicalState } from "@/lib/leads/canonical-state";
import type { NbaAction, RiskLevel } from "@/lib/nba/engine";

/* ------------------------------------------------------------------ */
/* Tone — used by StatusPill / CommandSummary to pick a color family. */
/* ------------------------------------------------------------------ */
export type Tone = "neutral" | "info" | "success" | "warn" | "danger" | "ai";

export const TONE_BG: Record<Tone, string> = {
  neutral: "bg-slate-50",
  info: "bg-blue-50",
  success: "bg-emerald-50",
  warn: "bg-amber-50",
  danger: "bg-rose-50",
  ai: "bg-blue-50",
};

export const TONE_BORDER: Record<Tone, string> = {
  neutral: "border-slate-200",
  info: "border-blue-200",
  success: "border-emerald-200",
  warn: "border-amber-200",
  danger: "border-rose-200",
  ai: "border-blue-200",
};

export const TONE_TEXT: Record<Tone, string> = {
  neutral: "text-slate-700",
  info: "text-blue-700",
  success: "text-emerald-700",
  warn: "text-amber-700",
  danger: "text-rose-700",
  ai: "text-blue-700",
};

export const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-slate-400",
  info: "bg-blue-500",
  success: "bg-emerald-500",
  warn: "bg-amber-500",
  danger: "bg-rose-500",
  ai: "bg-blue-500",
};

export const TONE_ICON_BG: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-600",
  info: "bg-blue-100 text-blue-600",
  success: "bg-emerald-100 text-emerald-600",
  warn: "bg-amber-100 text-amber-700",
  danger: "bg-rose-100 text-rose-600",
  ai: "bg-blue-100 text-blue-600",
};

/* ------------------------------------------------------------------ */
/* Lead status (legacy `status` enum) — broker-facing label + tone.   */
/* ------------------------------------------------------------------ */
export const STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  contacted: "AI Contacting",
  qualifying: "Qualifying",
  qualified: "Ready for Agent",
  needs_action: "Needs Information",
  human_review: "Needs Your Attention",
  assigned: "Assigned to Agent",
  appointment: "Next Step Scheduled",
  committed: "Next Step Scheduled",
  handed_off: "Assigned to Agent",
  converted: "Closed",
  closed: "Closed",
  dead: "Closed",
  lost: "Closed",
  do_not_contact: "Messaging Paused — Lead Opted Out",
};

export const STATUS_TONE: Record<LeadStatus, Tone> = {
  new: "info",
  contacted: "ai",
  qualifying: "ai",
  qualified: "success",
  needs_action: "warn",
  human_review: "warn",
  assigned: "info",
  appointment: "success",
  committed: "success",
  handed_off: "info",
  converted: "neutral",
  closed: "neutral",
  dead: "neutral",
  lost: "neutral",
  do_not_contact: "danger",
};

export function labelForStatus(status: LeadStatus | string | null | undefined): string {
  if (!status) return "—";
  return STATUS_LABEL[status as LeadStatus] ?? toTitle(String(status));
}

export function toneForStatus(status: LeadStatus | string | null | undefined): Tone {
  if (!status) return "neutral";
  return STATUS_TONE[status as LeadStatus] ?? "neutral";
}

/**
 * Pill/badge classes for a legacy status — derived from the tone system so
 * every surface colors a status the same way. Replaces the per-component
 * rainbow maps that used to live in Badge.tsx, LeadStatusPill.tsx,
 * lib/ui.ts STATUS_COLORS, and LeadsPageClient statusDotColors.
 */
export function statusBadgeClass(status: LeadStatus | string | null | undefined): string {
  const tone = toneForStatus(status);
  return `${TONE_BG[tone]} ${TONE_BORDER[tone]} ${TONE_TEXT[tone]}`;
}

export function statusDotClass(status: LeadStatus | string | null | undefined): string {
  return TONE_DOT[toneForStatus(status)];
}

/**
 * Canonical option list for every manual status-change dropdown
 * (lead drawer, lead detail, owner tools). One list, one vocabulary.
 *
 * Labels follow STATUS_LABEL except the two closed states, which need
 * distinct labels inside a dropdown ("Closed" twice is ambiguous):
 * converted → "Closed — Won", dead → "Closed — Lost".
 * Values are restricted to statuses both PATCH endpoints accept today.
 */
export const STATUS_SELECT_OPTIONS: { value: LeadStatus; label: string }[] = [
  { value: "new", label: STATUS_LABEL.new },
  { value: "contacted", label: STATUS_LABEL.contacted },
  { value: "qualified", label: STATUS_LABEL.qualified },
  { value: "assigned", label: STATUS_LABEL.assigned },
  { value: "needs_action", label: STATUS_LABEL.needs_action },
  { value: "converted", label: "Closed — Won" },
  { value: "dead", label: "Closed — Lost" },
];

/* ------------------------------------------------------------------ */
/* Canonical state — broker-facing label + tone.                       */
/* ------------------------------------------------------------------ */
export const CANONICAL_LABEL: Record<LeadCanonicalState, string> = {
  NEW: "New",
  AI_CONTACTING: "AI Contacting",
  QUALIFYING: "Qualifying",
  QUALIFIED: "Ready for Agent",
  AWAITING_COMMITMENT: "Awaiting Commitment",
  COMMITTED_UNASSIGNED: "Next Step Scheduled · Needs Agent",
  COMMITTED_ASSIGNED: "Next Step Scheduled",
  AGENT_WORKING: "Waiting on Agent",
  COMPLETED: "Closed",
  STALE: "Stale",
  DEAD: "Closed",
  OPTED_OUT: "Messaging Paused — Lead Opted Out",
  HUMAN_REVIEW: "Needs Your Attention",
};

export const CANONICAL_TONE: Record<LeadCanonicalState, Tone> = {
  NEW: "info",
  AI_CONTACTING: "ai",
  QUALIFYING: "ai",
  QUALIFIED: "success",
  AWAITING_COMMITMENT: "warn",
  COMMITTED_UNASSIGNED: "warn",
  COMMITTED_ASSIGNED: "success",
  AGENT_WORKING: "info",
  COMPLETED: "neutral",
  STALE: "warn",
  DEAD: "neutral",
  OPTED_OUT: "danger",
  HUMAN_REVIEW: "warn",
};

export function labelForCanonical(state: LeadCanonicalState | null | undefined): string {
  if (!state) return "—";
  return CANONICAL_LABEL[state] ?? toTitle(state);
}

export function toneForCanonical(state: LeadCanonicalState | null | undefined): Tone {
  if (!state) return "neutral";
  return CANONICAL_TONE[state] ?? "neutral";
}

/* ------------------------------------------------------------------ */
/* Ownership — who's responsible for the lead right now?               */
/* ------------------------------------------------------------------ */
export type OwnershipState = "ai_owned" | "human_owned" | "team_queue" | "closed";

export const OWNERSHIP_LABEL: Record<OwnershipState, string> = {
  ai_owned: "AI is following up",
  human_owned: "Waiting on agent",
  team_queue: "In team queue",
  closed: "Closed",
};

export const OWNERSHIP_SHORT: Record<OwnershipState, string> = {
  ai_owned: "AI",
  human_owned: "Agent",
  team_queue: "Team",
  closed: "Closed",
};

export const OWNERSHIP_TONE: Record<OwnershipState, Tone> = {
  ai_owned: "ai",
  human_owned: "warn",
  team_queue: "info",
  closed: "neutral",
};

/* ------------------------------------------------------------------ */
/* Risk level — broker-facing.                                         */
/* ------------------------------------------------------------------ */
export const RISK_LABEL: Record<RiskLevel, string> = {
  low: "Low risk",
  medium: "Watch",
  high: "At risk",
  critical: "Urgent",
};

export const RISK_TONE: Record<RiskLevel, Tone> = {
  low: "neutral",
  medium: "info",
  high: "warn",
  critical: "danger",
};

/* ------------------------------------------------------------------ */
/* Lead Command Summary — the "what's happening / what should I do"    */
/* line on the lead drawer hero. Built from canonical state + NBA.     */
/* ------------------------------------------------------------------ */
export interface CommandSummary {
  /** One-line plain-English status, e.g. "Next step scheduled — waiting on agent" */
  headline: string;
  /** Sub-line giving context, e.g. "Preston Male needs to call by Thu 11:00 AM" */
  description: string;
  /** Who owns the lead right now in plain English. */
  ownerLabel: string;
  /** Suggested CTA label. */
  ctaLabel: string;
  /** Internal action key the drawer maps to a real handler. */
  ctaKey:
    | "view_handoff"
    | "assign_agent"
    | "reassign_agent"
    | "reschedule"
    | "review_conversation"
    | "send_followup"
    | "call_now"
    | "return_to_ai"
    | "mark_dead"
    | "open_messages"
    | "mark_followed_up"
    | "none";
  tone: Tone;
}

export interface CommandSummaryInput {
  canonicalState: LeadCanonicalState | null | undefined;
  nbaAction?: NbaAction | null;
  hasAssignedAgent: boolean;
  agentName?: string | null;
  taskDeadline?: string | Date | null;
  taskOverdue?: boolean;
  missingFields?: string[];
  /** Raw review-reason code (e.g. "requested_call") — explains why a lead
   *  is in HUMAN_REVIEW. Mapped to broker-friendly copy in the summary. */
  reviewReason?: string | null;
}

/* ------------------------------------------------------------------ */
/* Review reason — turns the internal needs-action code into a plain   */
/* English explanation for the "Lead needs review" banner.             */
/* ------------------------------------------------------------------ */
const REVIEW_REASON_LABEL: Record<string, string> = {
  requested_call: "This lead asked to speak with an agent.",
  asked_for_call: "This lead asked to speak with an agent.",
  schedule_request: "This lead wants to schedule a time — an agent should follow up.",
  agent_question_pending: "The lead asked a question that needs an agent's answer.",
  missing_consent: "Texting permission needs confirming before we can continue.",
  lead_declined: "The lead declined the proposed next step.",
  no_agent_response: "The assigned agent hasn't responded yet — they need a nudge.",
  no_agent_response_followup: "The assigned agent hasn't responded yet — they need a nudge.",
  no_response: "No reply yet — this lead may need a personal follow-up.",
  no_assigned_agent: "A next step is set but no agent is assigned yet.",
  ai_review: "The assistant flagged this conversation for a closer look.",
  inbound_processing_failed: "We hit a snag processing this lead's text — it's being retried automatically.",
  failed_sms_delivery: "A text to this lead didn't go through.",
  other: "This lead needs a closer look before continuing.",
};

/**
 * Map an internal review-reason code to broker-friendly copy.
 * Returns `null` for unknown / empty codes so callers can fall back to
 * generic wording.
 */
export function describeReviewReason(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return REVIEW_REASON_LABEL[reason.trim().toLowerCase()] ?? null;
}

function fmtDeadline(d: string | Date | null | undefined): string | null {
  if (!d) return null;
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return null;
  const sameDay = new Date().toDateString() === date.toDateString();
  if (sameDay) {
    return `today at ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  }
  return `${date.toLocaleDateString(undefined, { weekday: "short" })} ${date.toLocaleTimeString(
    undefined,
    { hour: "numeric", minute: "2-digit" },
  )}`;
}

/**
 * Build the hero summary shown at the top of the Lead Drawer / Lead Detail.
 * The output is broker-facing — never use technical terms here.
 */
export function buildCommandSummary(input: CommandSummaryInput): CommandSummary {
  const {
    canonicalState,
    nbaAction,
    hasAssignedAgent,
    agentName,
    taskDeadline,
    taskOverdue,
    missingFields = [],
  } = input;

  const deadlineStr = fmtDeadline(taskDeadline);
  const agent = agentName?.trim() || "the assigned agent";
  const missing = missingFields.length > 0 ? missingFields.slice(0, 3).join(", ") : null;

  switch (canonicalState) {
    case "OPTED_OUT":
      return {
        headline: "Lead opted out",
        description: "We can no longer contact this lead. Keep their record for compliance.",
        ownerLabel: "No one",
        ctaLabel: "View conversation",
        ctaKey: "review_conversation",
        tone: "danger",
      };

    case "HUMAN_REVIEW":
      return {
        headline: "Lead needs your attention",
        description:
          describeReviewReason(input.reviewReason) ??
          "Qualification is waiting for your input before continuing.",
        ownerLabel: "You",
        ctaLabel: "Review conversation",
        ctaKey: "review_conversation",
        tone: "warn",
      };

    case "COMMITTED_UNASSIGNED":
      return {
        headline: "Next step scheduled but no agent assigned",
        description: "Assign an agent now so this lead is not dropped.",
        ownerLabel: "Unassigned",
        ctaLabel: "Claim callback",
        ctaKey: "assign_agent",
        tone: "warn",
      };

    case "COMMITTED_ASSIGNED":
      return {
        headline: "Next step scheduled",
        description: deadlineStr
          ? `${agent} needs to call ${deadlineStr}.`
          : `${agent} will follow up on the agreed follow-up.`,
        ownerLabel: agentName ?? "Agent",
        ctaLabel: "Reschedule",
        ctaKey: "reschedule",
        tone: "success",
      };

    case "AGENT_WORKING":
      if (taskOverdue) {
        return {
          headline: "Agent follow-up overdue",
          description: deadlineStr
            ? `${agent} was due to call ${deadlineStr}.`
            : `${agent} is past the agreed follow-up time.`,
          ownerLabel: agentName ?? "Agent",
          ctaLabel: "Reassign",
          ctaKey: "reassign_agent",
          tone: "danger",
        };
      }
      return {
        headline: "Agent is working this lead",
        description: deadlineStr
          ? `${agent} needs to follow up by ${deadlineStr}.`
          : `${agent} has accepted this lead and is engaging.`,
        ownerLabel: agentName ?? "Agent",
        ctaLabel: "Reassign",
        ctaKey: "reassign_agent",
        tone: "info",
      };

    case "AWAITING_COMMITMENT":
      return {
        headline: "Waiting for the lead to pick a follow-up time",
        description: "AI offered times — give it a moment to hear back.",
        ownerLabel: "AI",
        ctaLabel: "Send follow-up",
        ctaKey: "send_followup",
        tone: "warn",
      };

    case "QUALIFIED":
      if (missing) {
        return {
          headline: "More information needed",
          description: `Ask about ${missing}. Callback offers stay closed until those details are clear.`,
          ownerLabel: "AI assistant",
          ctaLabel: "Continue conversation",
          ctaKey: "send_followup",
          tone: "ai",
        };
      }
      return {
        headline: "Lead is ready for an agent",
        description: hasAssignedAgent
          ? `${agent} can take it from here.`
          : "Assign an agent to lock in a follow-up window.",
        ownerLabel: hasAssignedAgent ? (agentName ?? "Agent") : "Unassigned",
        ctaLabel: hasAssignedAgent ? "Reassign" : "Claim lead",
        ctaKey: hasAssignedAgent ? "reassign_agent" : "assign_agent",
        tone: "success",
      };

    case "QUALIFYING":
      return {
        headline: "AI is qualifying this lead",
        description: missing
          ? `Missing: ${missing}.`
          : "Gathering location, timeline, budget, and a follow-up window.",
        ownerLabel: "AI",
        ctaLabel: "Send follow-up",
        ctaKey: "send_followup",
        tone: "ai",
      };

    case "AI_CONTACTING":
      return {
        headline: "AI is reaching out",
        description: "First message has gone out — waiting for a reply.",
        ownerLabel: "AI",
        ctaLabel: "Open conversation",
        ctaKey: "open_messages",
        tone: "ai",
      };

    case "STALE":
      return {
        headline: "Lead has gone quiet",
        description: "No activity in a while. Try a re-engagement message or close the lead.",
        ownerLabel: "AI",
        ctaLabel: "Send re-engagement",
        ctaKey: "return_to_ai",
        tone: "warn",
      };

    case "COMPLETED":
      return {
        headline: "Lead closed",
        description: "This lead has been wrapped up.",
        ownerLabel: "Closed",
        ctaLabel: "View conversation",
        ctaKey: "review_conversation",
        tone: "neutral",
      };

    case "DEAD":
      return {
        headline: "Lead closed",
        description: "Marked as not pursuing.",
        ownerLabel: "Closed",
        ctaLabel: "View conversation",
        ctaKey: "review_conversation",
        tone: "neutral",
      };

    case "NEW":
    default:
      // Fallback uses NBA action where available so we don't show an empty card.
      switch (nbaAction) {
        case "secure_commitment":
          return {
            headline: "Lock in a follow-up window",
            description: "Lead is warm — secure a time to talk.",
            ownerLabel: "AI",
            ctaLabel: "Send follow-up",
            ctaKey: "send_followup",
            tone: "ai",
          };
        case "re_engage":
          return {
            headline: "Re-engage this lead",
            description: "Lead has gone quiet — try a fresh message.",
            ownerLabel: "AI",
            ctaLabel: "Send re-engagement",
            ctaKey: "return_to_ai",
            tone: "warn",
          };
        case "escalate":
        case "flag_review":
          return {
            headline: "Lead needs your attention",
            description: "Worth a closer look before we keep going.",
            ownerLabel: "You",
            ctaLabel: "Review conversation",
            ctaKey: "review_conversation",
            tone: "warn",
          };
        default:
          return {
            headline: "New lead",
            description: "AI will reach out shortly.",
            ownerLabel: "AI",
            ctaLabel: "Open conversation",
            ctaKey: "open_messages",
            tone: "info",
          };
      }
  }
}

/* ------------------------------------------------------------------ */
/* Missing-field humanizer — used by Still-needed list.                */
/* ------------------------------------------------------------------ */
const FIELD_LABEL: Record<string, string> = {
  budget: "Budget / financing",
  financing: "Budget / financing",
  preapproval: "Budget / financing",
  timeline: "Timeline",
  location: "Location",
  area: "Location",
  address: "Property address",
  property: "Property type",
  motivation: "Motivation",
  callback_window: "Follow-up window",
  appointment: "Follow-up window",
  consent: "Texting permission",
};

export function humanizeField(field: string): string {
  const k = field.trim().toLowerCase();
  return FIELD_LABEL[k] ?? toTitle(field);
}

/* ------------------------------------------------------------------ */
/* Status pill — Task #181 final pass.                                  */
/* Compresses canonical state into the 7-label broker vocabulary:       */
/*   New / Contacting / Qualifying / Waiting on agent / Booked /        */
/*   Won / Lost. Optional "· Overdue Nd" suffix is appended by the      */
/*   caller (kept separate so the suffix can be styled differently).    */
/* ------------------------------------------------------------------ */
export interface StatusPillInput {
  canonicalState: LeadCanonicalState | null | undefined;
  /**
   * Coarsened overdue string e.g. "Overdue 4d" or "Overdue 3h".
   * Always pre-coarsened by the caller (never raw minutes).
   * When null the suffix is omitted.
   */
  overdueSuffix?: string | null;
}

export interface StatusPill {
  label: string;
  tone: Tone;
  suffix: string | null;
}

export function buildStatusPill(input: StatusPillInput): StatusPill {
  const { canonicalState, overdueSuffix } = input;
  const suffix = overdueSuffix && overdueSuffix.trim().length > 0 ? overdueSuffix : null;

  switch (canonicalState) {
    case "NEW":
      return { label: "New", tone: "info", suffix };
    case "AI_CONTACTING":
      return { label: "Contacting", tone: "ai", suffix };
    case "QUALIFYING":
    case "AWAITING_COMMITMENT":
      return { label: "Qualifying", tone: "ai", suffix };
    case "QUALIFIED":
    case "COMMITTED_UNASSIGNED":
    case "AGENT_WORKING":
    case "HUMAN_REVIEW":
      return { label: "Waiting on agent", tone: suffix ? "danger" : "warn", suffix };
    case "COMMITTED_ASSIGNED":
      return { label: "Booked", tone: suffix ? "danger" : "success", suffix };
    case "COMPLETED":
      return { label: "Won", tone: "success", suffix: null };
    case "DEAD":
    case "OPTED_OUT":
      return { label: "Lost", tone: "neutral", suffix: null };
    case "STALE":
      return { label: "Contacting", tone: "warn", suffix };
    default:
      return { label: "New", tone: "neutral", suffix };
  }
}

/* ------------------------------------------------------------------ */
/* Primary / Secondary action table — Task #181.                       */
/* Pure utility that maps canonical state (+ assignment + overdue) to   */
/* the two top-level actions in the lead drawer header. Replaces the    */
/* previous ad-hoc per-state CTA logic and removes all "Nudge agent"    */
/* wording in favor of explicit Reassign / Reschedule actions.          */
/* ------------------------------------------------------------------ */
export type PrimaryActionKey =
  | "open_conversation"
  | "start_outreach"
  | "send_followup"
  | "message"
  | "assign_agent"
  | "reassign_agent"
  | "reschedule"
  | "confirm"
  | "call_now"
  | "mark_followed_up"
  | "send_re_engagement"
  | "archive"
  | "reopen"
  | "book_callback"
  | "close_lead"
  | "none";

export interface PrimaryActionSpec {
  label: string;
  key: PrimaryActionKey;
}

export interface PrimaryActionsInput {
  canonicalState: LeadCanonicalState | null | undefined;
  /**
   * Kept on the input shape for callsite parity with `buildCommandSummary`
   * (both consume the same lead view-model). Reserved for future
   * branching — currently the state→action table is fully determined by
   * `canonicalState` + `taskOverdue` alone.
   */
  hasAssignedAgent?: boolean;
  taskOverdue?: boolean;
  /**
   * Legacy `status` value — used to suppress Reschedule on leads that
   * are terminal from the legacy enum's perspective (e.g. `converted`
   * or `dead`) even when canonical state hasn't caught up yet. Task #198.
   */
  legacyStatus?: string | null;
}

const TERMINAL_LEGACY_STATUSES = new Set([
  "converted",
  "dead",
  "closed",
  "lost",
  "do_not_contact",
]);

export interface PrimaryActionsResult {
  /** `null` on closed states (Won / Lost / Opted out) — those rows
   *  intentionally have no filled primary action per Task #181 spec. */
  primary: PrimaryActionSpec | null;
  secondary: PrimaryActionSpec | null;
}

const OPEN_CONV: PrimaryActionSpec = { label: "Open conversation", key: "open_conversation" };
const START_OUTREACH: PrimaryActionSpec = { label: "Start outreach", key: "start_outreach" };
const SEND_FOLLOWUP: PrimaryActionSpec = { label: "Send follow-up", key: "send_followup" };
// "Claim lead" / "Claim callback" both open the existing assign picker
// (assign_agent handler) — the only "take the lead" flow that exists today.
// Two specs so each canonical state shows the right noun; behavior is identical.
const CLAIM_LEAD: PrimaryActionSpec = { label: "Claim lead", key: "assign_agent" };
const CLAIM_CALLBACK: PrimaryActionSpec = { label: "Claim callback", key: "assign_agent" };
const REASSIGN: PrimaryActionSpec = { label: "Reassign", key: "reassign_agent" };
const RESCHEDULE: PrimaryActionSpec = { label: "Reschedule", key: "reschedule" };
// Relabeled from "Confirm" for clarity — same confirmation handler.
const CONFIRM: PrimaryActionSpec = { label: "Confirm appointment", key: "confirm" };
const CALL_NOW: PrimaryActionSpec = { label: "Call now", key: "call_now" };
const MARK_FOLLOWED: PrimaryActionSpec = { label: "Mark followed up", key: "mark_followed_up" };
const RE_ENGAGE: PrimaryActionSpec = { label: "Send re-engagement", key: "send_re_engagement" };
const MESSAGE: PrimaryActionSpec = { label: "Message", key: "message" };
const REOPEN: PrimaryActionSpec = { label: "Reopen", key: "reopen" };
const ARCHIVE: PrimaryActionSpec = { label: "Archive", key: "archive" };
const BOOK_CALLBACK: PrimaryActionSpec = { label: "Book callback", key: "book_callback" };

/**
 * Task #181 — broker-facing action table:
 *
 *  NEW                    → Start outreach   / Open conversation
 *  AI_CONTACTING          → Send follow-up   / Open conversation
 *  QUALIFYING /
 *  AWAITING_COMMITMENT    → Send follow-up   / Open conversation
 *  QUALIFIED              → Claim lead       / Book callback
 *  COMMITTED_UNASSIGNED   → Claim callback   / Reschedule
 *  COMMITTED_ASSIGNED     → Confirm appointment / Reschedule
 *      …+ overdue         → Call now         / Reassign
 *  AGENT_WORKING          → Reassign         / Open conversation
 *      …+ overdue         → Call now         / Reassign
 *  HUMAN_REVIEW           → Open conversation / Mark followed up
 *  STALE                  → Send re-engagement / Open conversation
 *  COMPLETED (Won)        → (no primary)     / Archive
 *  DEAD (Lost) /
 *  OPTED_OUT              → (no primary)     / Reopen
 */
export function buildPrimaryActions(input: PrimaryActionsInput): PrimaryActionsResult {
  const { canonicalState, taskOverdue, legacyStatus, hasAssignedAgent } = input;

  // Task #198 — if the legacy status is terminal (converted / dead / closed /
  // lost / do_not_contact) treat the lead as closed regardless of any drift
  // in canonical state, so Reschedule never leaks onto a closed lead.
  const legacyTerminal =
    !!legacyStatus && TERMINAL_LEGACY_STATUSES.has(legacyStatus.toLowerCase());
  if (legacyTerminal) {
    if (
      legacyStatus!.toLowerCase() === "converted" ||
      legacyStatus!.toLowerCase() === "closed"
    ) {
      return { primary: null, secondary: ARCHIVE };
    }
    return { primary: null, secondary: REOPEN };
  }

  switch (canonicalState) {
    case "COMPLETED":
      return { primary: null, secondary: ARCHIVE };

    case "DEAD":
    case "OPTED_OUT":
      return { primary: null, secondary: REOPEN };

    case "NEW":
      return { primary: START_OUTREACH, secondary: MESSAGE };

    case "AI_CONTACTING":
      return { primary: OPEN_CONV, secondary: MESSAGE };

    case "QUALIFYING":
    case "AWAITING_COMMITMENT":
      return { primary: SEND_FOLLOWUP, secondary: OPEN_CONV };

    case "QUALIFIED":
      // Hybrid relabel: the primary "take the lead" action is the existing
      // assign/claim picker; booking stays available as the secondary. When a
      // qualified lead already has an agent, "Claim" would misrepresent the
      // action, so mirror buildCommandSummary and show Reassign instead.
      return hasAssignedAgent
        ? { primary: REASSIGN, secondary: BOOK_CALLBACK }
        : { primary: CLAIM_LEAD, secondary: BOOK_CALLBACK };

    case "COMMITTED_UNASSIGNED":
      // Preston case: unassigned + overdue → Reassign + Reschedule.
      if (taskOverdue) return { primary: REASSIGN, secondary: RESCHEDULE };
      // "Claim callback" opens the same existing assign picker as before.
      return { primary: CLAIM_CALLBACK, secondary: RESCHEDULE };

    case "COMMITTED_ASSIGNED":
      if (taskOverdue) return { primary: CALL_NOW, secondary: RESCHEDULE };
      return { primary: CONFIRM, secondary: RESCHEDULE };

    case "AGENT_WORKING":
      if (taskOverdue) return { primary: CALL_NOW, secondary: RESCHEDULE };
      return { primary: REASSIGN, secondary: OPEN_CONV };

    case "HUMAN_REVIEW":
      return { primary: OPEN_CONV, secondary: MARK_FOLLOWED };

    case "STALE":
      return { primary: RE_ENGAGE, secondary: OPEN_CONV };

    default:
      return { primary: OPEN_CONV, secondary: null };
  }
}

/* ------------------------------------------------------------------ */
function toTitle(s: string): string {
  return s
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
