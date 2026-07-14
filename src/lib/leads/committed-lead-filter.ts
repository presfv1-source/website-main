/**
 * Canonical bucket predicates — JS reference for the SQL `canonical_buckets`
 * aggregate query in `/api/overview`. Parity tests assert agreement with
 * `getCanonicalLeadState` so that SQL and badge rendering never drift.
 */

const TERMINAL = new Set(["dead", "lost", "do_not_contact"]);

export function isCommittedLeadRow(row: {
  status: string | null;
  conversationState?: string | null;
  metadata?: Record<string, unknown> | null;
  appointmentBookedAt?: Date | string | null;
}): boolean {
  const s = (row.status ?? "").toLowerCase();
  const c = (row.conversationState ?? "").toLowerCase();
  const meta = row.metadata ?? {};
  const looksCommitted =
    s === "committed" ||
    s === "appointment" ||
    c === "committed" ||
    !!meta.committedAt ||
    !!row.appointmentBookedAt;
  const notTerminal = !TERMINAL.has(s) && s !== "converted" && s !== "closed";
  return looksCommitted && notTerminal;
}

export type CommittedLeadBucket =
  | "COMMITTED_ASSIGNED"
  | "AGENT_WORKING"
  | "COMMITTED_UNASSIGNED";

export function classifyCommittedLead(row: {
  assignedAgentId?: string | null;
  ownershipState?: string | null;
}): CommittedLeadBucket {
  if (!row.assignedAgentId) return "COMMITTED_UNASSIGNED";
  if (row.ownershipState === "human_owned") return "AGENT_WORKING";
  return "COMMITTED_ASSIGNED";
}

export type CanonicalBucketKey =
  | "new"
  | "ai_working"
  | "awaiting_commitment"
  | "committed_assigned"
  | "committed_unassigned"
  | "agent_working"
  | "human_review"
  | "messaging_issues"
  | "completed";

export function classifyLeadBucket(row: {
  status?: string | null;
  conversationState?: string | null;
  ownershipState?: string | null;
  assignedAgentId?: string | null;
  optedOut?: boolean | null;
  metadata?: Record<string, unknown> | null;
  appointmentBookedAt?: Date | string | null;
}): CanonicalBucketKey {
  const s = (row.status ?? "").toLowerCase();
  const c = (row.conversationState ?? "").toLowerCase();
  const own = (row.ownershipState ?? "").toLowerCase();
  const meta = row.metadata ?? {};

  if (row.optedOut === true || s === "do_not_contact" || s === "dead" || s === "lost") {
    return "messaging_issues";
  }
  if (s === "converted" || s === "closed") {
    return "completed";
  }
  if (s === "human_review" || meta.humanReviewRequired === true) return "human_review";

  const looksCommitted =
    s === "committed" ||
    s === "appointment" ||
    c === "committed" ||
    !!meta.committedAt ||
    !!row.appointmentBookedAt;

  if (looksCommitted) {
    if (!row.assignedAgentId) return "committed_unassigned";
    if (own === "human_owned") return "agent_working";
    return "committed_assigned";
  }

  if (c === "awaiting_commitment" || c === "commitment_pending") return "awaiting_commitment";

  if (row.assignedAgentId && own === "human_owned") return "agent_working";

  if (s === "qualifying" || s === "contacted" || c === "ai_conversing" || c === "active" || c === "contacted") {
    return "ai_working";
  }

  return "new";
}
