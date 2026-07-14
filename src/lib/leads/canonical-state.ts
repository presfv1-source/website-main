/**
 * Canonical lead-state model — Task #93.
 *
 * The persisted lead has many overlapping fields (`status`, `conversationState`,
 * `ownershipState`, `nbaAction`, `assignedAgentId`, `optedOut`, plus metadata
 * keys like `committedAt`/`humanReviewRequired`). Different code paths used to
 * interpret these inconsistently. `getCanonicalLeadState` is the single source
 * of truth for "where is this lead in the pipeline right now?" and is the only
 * thing the dashboard / lead inbox / lead drawer should rely on for display
 * and accountability decisions.
 *
 * Precedence (top wins):
 *   OPTED_OUT > DEAD > HUMAN_REVIEW > COMMITTED_* / AGENT_WORKING
 *     > AWAITING_COMMITMENT > QUALIFIED > QUALIFYING > AI_CONTACTING
 *     > NEW > STALE (fallback when no other state matches)
 */

import { labelForCanonical, toneForCanonical } from "@/lib/ui/labels";

export type LeadCanonicalState =
  | "NEW"
  | "AI_CONTACTING"
  | "QUALIFYING"
  | "QUALIFIED"
  | "AWAITING_COMMITMENT"
  | "COMMITTED_UNASSIGNED"
  | "COMMITTED_ASSIGNED"
  | "AGENT_WORKING"
  | "COMPLETED"
  | "STALE"
  | "DEAD"
  | "OPTED_OUT"
  | "HUMAN_REVIEW";

export interface CanonicalStateLead {
  status?: string | null;
  conversationState?: string | null;
  ownershipState?: string | null;
  assignedAgentId?: string | null;
  optedOut?: boolean | null;
  consentStatus?: string | null;
  nbaAction?: string | null;
  metadata?: Record<string, unknown> | null;
  // legacy convenience — most call sites pass the full lead row.
  appointmentBookedAt?: Date | string | null;
}

export interface CanonicalStateContext {
  /** Active commitment task (pending or overdue), if any. */
  hasActiveCommitmentTask?: boolean;
  /** Active commitment task is overdue. */
  taskOverdue?: boolean;
  /** Last activity > brokerage staleThreshold (computed by caller). */
  isStale?: boolean;
}

const DEAD_STATUSES = new Set(["dead", "do_not_contact", "lost"]);
const COMPLETED_STATUSES = new Set(["converted", "closed"]);
const QUALIFIED_STATUSES = new Set(["qualified", "assigned", "appointment", "needs_action"]);

export function getCanonicalLeadState(
  lead: CanonicalStateLead,
  ctx: CanonicalStateContext = {},
): LeadCanonicalState {
  const status = (lead.status ?? "").toLowerCase();
  const conv = (lead.conversationState ?? "").toLowerCase();
  const ownership = (lead.ownershipState ?? "").toLowerCase();
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  const committedAt = typeof meta.committedAt === "string" ? meta.committedAt : null;

  // 1. OPTED_OUT — hard stop, never resurrect.
  if (lead.optedOut === true || status === "do_not_contact" || lead.consentStatus === "opted_out") {
    return "OPTED_OUT";
  }

  // 2. DEAD — explicit kill states.
  if (DEAD_STATUSES.has(status)) return "DEAD";

  // 3. HUMAN_REVIEW — explicitly flagged for human attention (NOT the same as
  //    routine ownership transfer to an agent).
  if (
    meta.humanReviewRequired === true ||
    (status === "human_review" && (ownership === "human_owned" || conv === "handed_off"))
  ) {
    return "HUMAN_REVIEW";
  }

  // 4. COMPLETED — a converted/closed lead.
  if (COMPLETED_STATUSES.has(status)) return "COMPLETED";

  // 5. Committed branch — has a real commitment.
  const looksCommitted =
    status === "committed" ||
    status === "appointment" ||
    conv === "committed" ||
    !!committedAt ||
    !!lead.appointmentBookedAt;

  if (looksCommitted) {
    if (lead.assignedAgentId) {
      // Assigned + still working OR overdue/escalated → AGENT_WORKING.
      // Otherwise the commitment is intact and waiting on the deadline.
      if (ctx.taskOverdue || ownership === "human_owned") return "AGENT_WORKING";
      return "COMMITTED_ASSIGNED";
    }
    return "COMMITTED_UNASSIGNED";
  }

  // 6. Awaiting commitment — slot offered, lead has not picked yet.
  if (conv === "awaiting_commitment" || conv === "commitment_pending") {
    return "AWAITING_COMMITMENT";
  }

  // 7. Qualified gate.
  if (QUALIFIED_STATUSES.has(status)) {
    if (lead.assignedAgentId && ownership === "human_owned") return "AGENT_WORKING";
    return "QUALIFIED";
  }

  // 8. Active AI conversation.
  if (status === "qualifying" || conv === "ai_conversing" || conv === "active") {
    return "QUALIFYING";
  }

  if (status === "contacted" || conv === "contacted") return "AI_CONTACTING";

  // 9. Stale fallback (caller decides freshness).
  if (ctx.isStale) return "STALE";

  return "NEW";
}

/**
 * Display label + tone hint for the canonical state. Keep this in lockstep
 * with any UI that renders state badges.
 */
export function describeCanonicalState(state: LeadCanonicalState): {
  label: string;
  tone: "neutral" | "info" | "warn" | "success" | "danger";
} {
  // Labels and tones come straight from the single source of truth in
  // `lib/ui/labels.ts` so every surface renders the same word for the same
  // state. The richer "ai" tone is collapsed to "info" here because this
  // legacy return shape predates it.
  const tone = toneForCanonical(state);
  return {
    label: labelForCanonical(state),
    tone: tone === "ai" ? "info" : tone,
  };
}

/**
 * Broker-friendly display copy for the lead detail screen.
 * Returns a single human-readable status label plus the recommended
 * primary CTA for the header. Use this — never raw `status` strings —
 * when rendering UI to brokers / agents.
 */
export type LeadPrimaryCtaKind =
  | "assign_agent"
  | "view_conversation"
  | "reschedule"
  | "mark_followed_up"
  | "none";

export interface LeadDisplay {
  /** Friendly status label, e.g. "Awaiting Commitment". */
  label: string;
  /** Optional one-line note shown under the badge (e.g. opt-out reason). */
  note: string | null;
  /** Primary CTA the header should render. */
  primaryCta: { kind: LeadPrimaryCtaKind; label: string } | null;
}

export function getLeadDisplay(
  lead: CanonicalStateLead,
  ctx: CanonicalStateContext = {},
): LeadDisplay {
  const state = getCanonicalLeadState(lead, ctx);
  const assigned = !!lead.assignedAgentId;

  let primaryCta: LeadDisplay["primaryCta"] = null;
  switch (state) {
    case "OPTED_OUT":
    case "DEAD":
    case "COMPLETED":
      primaryCta = null;
      break;
    case "COMMITTED_UNASSIGNED":
      primaryCta = { kind: "assign_agent", label: "Assign Agent" };
      break;
    case "COMMITTED_ASSIGNED":
      primaryCta = { kind: "reschedule", label: "Reschedule" };
      break;
    case "AGENT_WORKING":
    case "HUMAN_REVIEW":
      primaryCta = { kind: "mark_followed_up", label: "Mark Followed Up" };
      break;
    default:
      primaryCta = assigned
        ? { kind: "view_conversation", label: "View Conversation" }
        : { kind: "assign_agent", label: "Assign Agent" };
  }

  const note = state === "OPTED_OUT"
    ? "This lead opted out of messaging. Outbound SMS is paused."
    : null;

  return { label: labelForCanonical(state), note, primaryCta };
}
