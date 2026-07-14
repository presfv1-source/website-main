const FUB_STAGE_TO_STATUS: Record<string, string> = {
  lead: "new",
  new: "new",
  contacted: "contacted",
  qualified: "qualified",
  prospect: "assigned",
  "active client": "converted",
  "past client": "closed",
  trash: "dead",
};

export function mapFubStageToLeadStatus(stage: string | null | undefined): string | undefined {
  if (!stage) return undefined;
  return FUB_STAGE_TO_STATUS[stage.trim().toLowerCase()];
}

const STATUS_RANK: Record<string, number> = {
  new: 0,
  contacted: 1,
  qualifying: 1,
  needs_action: 1,
  human_review: 1,
  qualified: 2,
  assigned: 3,
  handed_off: 3,
  appointment: 4,
  committed: 4,
  converted: 5,
  closed: 6,
};

/** Never let a stale/lagging FUB stage regress LeadHandler's conversion state. */
export function shouldApplyFubStatus(currentStatus: string, incomingStatus: string): boolean {
  if (currentStatus === incomingStatus) return false;
  if (currentStatus === "do_not_contact") return false;
  if (incomingStatus === "dead") {
    return !["appointment", "committed", "closed", "converted"].includes(currentStatus);
  }
  if (["dead", "lost", "closed"].includes(currentStatus)) return false;
  return (STATUS_RANK[incomingStatus] ?? -1) >= (STATUS_RANK[currentStatus] ?? -1);
}

export function extractFubAssignedAgentExternalId(person: Record<string, unknown>): string | undefined {
  const assigned = person.assignedTo;
  const raw =
    (assigned && typeof assigned === "object" ? (assigned as Record<string, unknown>).id : assigned) ??
    person.assignedUserId ??
    person.assignedToUserId ??
    person.assignedAgentId;
  if (raw == null) return undefined;
  const value = String(raw).trim();
  return value || undefined;
}

export function validFubModifiedAt(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export function isStaleFubUpdate(previousIso: unknown, incomingIso: string | undefined): boolean {
  if (!incomingIso || typeof previousIso !== "string") return false;
  const previous = new Date(previousIso).getTime();
  const incoming = new Date(incomingIso).getTime();
  if (!Number.isFinite(previous) || !Number.isFinite(incoming)) return false;
  return incoming < previous;
}
