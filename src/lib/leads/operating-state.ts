import {
  describeCanonicalState,
  getCanonicalLeadState,
  type CanonicalStateLead,
  type LeadCanonicalState,
} from "@/lib/leads/canonical-state";
import { humanizeText } from "@/lib/humanize-status";
import { humanizeField, type Tone } from "@/lib/ui/labels";

export type IsaWorkflowState =
  | "new_lead_captured"
  | "ai_qualifying"
  | "needs_more_info"
  | "committed_next_step"
  | "agent_follow_up_required"
  | "closed_or_paused";

export type IsaQueueTab =
  | "now"
  | "ai_working"
  | "needs_info"
  | "committed"
  | "agent_follow_up"
  | "all";

export interface LeadOperatingStateInput extends CanonicalStateLead {
  id?: string | null;
  name?: string | null;
  leadType?: string | null;
  source?: string | null;
  assignedToName?: string | null;
  assignedAgentName?: string | null;
  aiSummary?: string | null;
  needsActionReason?: string | null;
  nbaReason?: string | null;
  missingFields?: string[] | null;
  timeline?: string | null;
  budget?: string | null;
  area?: string | null;
  propertyInterest?: string | null;
  financing?: string | null;
  lastMessageAt?: string | null;
  lastContactAt?: string | null;
  latestInboundAt?: string | null;
  latestOutboundAt?: string | null;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
  activeTaskType?: string | null;
  activeTaskStatus?: string | null;
  activeTaskDeadline?: string | Date | null;
  agentFirstReplyAt?: string | null;
}

export interface LeadOperatingState {
  leadId: string;
  displayName: string;
  leadType: string;
  source: string | null;
  canonicalState: LeadCanonicalState;
  currentState: IsaWorkflowState;
  currentStateLabel: string;
  queueTab: IsaQueueTab;
  nextAction:
    | "review_now"
    | "ask_missing_info"
    | "monitor_ai"
    | "offer_or_confirm_callback"
    | "assign_agent"
    | "agent_follow_up"
    | "suppress_outbound"
    | "no_action";
  nextActionLabel: string;
  owner: string;
  slaStatus: "ok" | "watch" | "overdue" | "blocked";
  missingQualificationFields: string[];
  commitmentStatus: "none" | "eligible" | "awaiting_lead" | "committed" | "blocked";
  aiStatus: "working" | "paused" | "blocked" | "complete";
  handoffStatus: "none" | "needs_assignment" | "assigned" | "overdue" | "complete";
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  qualificationGates: QualificationGate[];
  qualificationCompleteCount: number;
  qualificationTotalCount: number;
  attentionLevel: "none" | "watch" | "urgent" | "blocked";
  why: string;
  tone: Tone;
}

const BUYER_REQUIRED = ["intent", "area", "timeline", "budget", "financing", "agent_status"];
const SELLER_REQUIRED = ["intent", "address", "timeline", "motivation", "price_expectation", "agent_status"];

export interface QualificationGate {
  key: string;
  label: string;
  complete: boolean;
  requiredFor: "buyer" | "seller" | "unknown";
}

const TECHNICAL_WORDS = [
  "twilio",
  "retell",
  "webhook",
  "provider",
  "payload",
  "model",
  "sid",
];

function cleanString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanString(item))
    .filter((item): item is string => !!item);
}

function firstString(meta: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = cleanString(meta[key]);
    if (value) return value;
  }
  return null;
}

function normalizeDate(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
  }
  return null;
}

function inferLeadType(lead: LeadOperatingStateInput, meta: Record<string, unknown>): "buyer" | "seller" | "unknown" {
  const raw = [
    cleanString(lead.leadType),
    firstString(meta, ["leadType", "intent", "contactType", "propertyIntent"]),
    cleanString(lead.status),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (/\bsell|seller|listing|home value|valuation\b/.test(raw)) return "seller";
  if (/\bbuy|buyer|purchase|showing|tour|property\b/.test(raw)) return "buyer";
  return "unknown";
}

function hasAnyFact(
  field: string,
  lead: LeadOperatingStateInput,
  meta: Record<string, unknown>,
): boolean {
  switch (field) {
    case "intent":
      return !!firstString(meta, ["intent", "leadType", "propertyIntent"]);
    case "area":
      return !!(cleanString(lead.area) ?? cleanString(lead.propertyInterest) ?? firstString(meta, ["area", "location", "city", "neighborhood"]));
    case "address":
      return !!firstString(meta, ["address", "propertyAddress", "sellerAddress", "homeAddress"]);
    case "timeline":
      return !!(cleanString(lead.timeline) ?? firstString(meta, ["timeline", "moveTimeline", "sellingTimeline"]));
    case "budget":
      return !!(cleanString(lead.budget) ?? firstString(meta, ["budget", "buyerBudget", "priceRange"]));
    case "financing":
      return !!(cleanString(lead.financing) ?? firstString(meta, ["financing", "financingStatus", "preApproval", "preapproval", "lender"]));
    case "agent_status":
      return !!firstString(meta, ["agentStatus", "agent_status", "hasAgent", "workingWithAgent", "represented"]);
    case "motivation":
      return !!firstString(meta, ["motivation", "sellerMotivation", "reasonForSelling"]);
    case "price_expectation":
      return !!firstString(meta, ["priceExpectation", "price_expectation", "expectedPrice", "askingPrice"]);
    default:
      return false;
  }
}

export function getMissingQualificationFields(lead: LeadOperatingStateInput): string[] {
  const meta = asRecord(lead.metadata);
  const orchestrator = asRecord(meta.orchestratorState);
  const trace = asRecord(meta.lastOrchestratorTrace);

  const explicit = [
    ...asStringArray(lead.missingFields),
    ...asStringArray(meta.missingFields),
    ...asStringArray(orchestrator.missingFields),
    ...asStringArray(orchestrator.missingQualificationFields),
    ...asStringArray(trace.missingFields),
    ...asStringArray(trace.missingQualificationFields),
  ];

  if (explicit.length > 0) {
    return [...new Set(explicit.map(humanizeField))];
  }

  const leadType = inferLeadType(lead, meta);
  const required = leadType === "seller" ? SELLER_REQUIRED : BUYER_REQUIRED;
  const inferred = required
    .filter((field) => !hasAnyFact(field, lead, meta))
    .map(humanizeField);
  return [...new Set(inferred)];
}

function normalizeFieldKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function getQualificationGates(lead: LeadOperatingStateInput): QualificationGate[] {
  const meta = asRecord(lead.metadata);
  const leadType = inferLeadType(lead, meta);
  const required = leadType === "seller" ? SELLER_REQUIRED : BUYER_REQUIRED;
  const explicitMissing = new Set(
    [
      ...asStringArray(lead.missingFields),
      ...asStringArray(meta.missingFields),
      ...asStringArray(asRecord(meta.orchestratorState).missingFields),
      ...asStringArray(asRecord(meta.orchestratorState).missingQualificationFields),
      ...asStringArray(asRecord(meta.lastOrchestratorTrace).missingFields),
      ...asStringArray(asRecord(meta.lastOrchestratorTrace).missingQualificationFields),
    ].flatMap((field) => [normalizeFieldKey(field), normalizeFieldKey(humanizeField(field))]),
  );

  // Keys that share a display label (budget + financing → "Budget / financing")
  // collapse into ONE gate that is complete only when every underlying fact is
  // known — matching the orchestrator's hard gates, which require both.
  return required.reduce<QualificationGate[]>((gates, key) => {
    const label = humanizeField(key);
    const explicitlyMissing =
      explicitMissing.has(normalizeFieldKey(key)) ||
      explicitMissing.has(normalizeFieldKey(label));
    const complete = explicitlyMissing ? false : hasAnyFact(key, lead, meta);
    const existing = gates.find((gate) => gate.label === label);
    if (existing) {
      existing.key = `${existing.key}+${key}`;
      existing.complete = existing.complete && complete;
      return gates;
    }
    gates.push({ key, label, complete, requiredFor: leadType });
    return gates;
  }, []);
}

function commitmentDetail(meta: Record<string, unknown>): string | null {
  return firstString(meta, [
    "commitmentDetail",
    "committedWindow",
    "committedTime",
    "appointmentTime",
    "appointmentWindow",
    "next_step",
    "nextStep",
  ]);
}

function hasCommitment(meta: Record<string, unknown>, canonicalState: LeadCanonicalState): boolean {
  return (
    canonicalState === "COMMITTED_ASSIGNED" ||
    canonicalState === "COMMITTED_UNASSIGNED" ||
    canonicalState === "AGENT_WORKING" ||
    !!firstString(meta, ["committedAt", "commitmentDetail", "appointmentBookedAt", "appointmentTime"])
  );
}

function containsTechnicalCopy(value: string): boolean {
  const lower = value.toLowerCase();
  return TECHNICAL_WORDS.some((word) => lower.includes(word));
}

function cleanBrokerCopy(value: string): string {
  const trimmed = value.trim();
  if (/^needs review$/i.test(trimmed)) return "Needs your attention.";
  if (/^ai paused because/i.test(trimmed)) return "Qualification is waiting for your input.";
  if (containsTechnicalCopy(trimmed)) return "Needs your attention.";
  const humanized = humanizeText(trimmed);
  return humanized !== trimmed
    ? humanized || "Needs your attention."
    : trimmed;
}

export function buildLeadOperatingState(lead: LeadOperatingStateInput): LeadOperatingState {
  const meta = asRecord(lead.metadata);
  const qualificationGates = getQualificationGates(lead);
  const missingQualificationFields = qualificationGates
    .filter((gate) => !gate.complete)
    .map((gate) => gate.label);
  const qualificationCompleteCount = qualificationGates.filter((gate) => gate.complete).length;
  const qualificationTotalCount = qualificationGates.length;
  const activeTaskDeadline = lead.activeTaskDeadline
    ? new Date(lead.activeTaskDeadline).getTime()
    : null;
  const taskOverdue =
    lead.activeTaskStatus === "overdue" ||
    (activeTaskDeadline !== null && Number.isFinite(activeTaskDeadline) && activeTaskDeadline < Date.now());
  const canonicalState = getCanonicalLeadState(lead, { taskOverdue });
  const canonicalDescription = describeCanonicalState(canonicalState);
  const assignedName = cleanString(lead.assignedAgentName) ?? cleanString(lead.assignedToName);
  const detail = commitmentDetail(meta);

  let currentState: IsaWorkflowState = "new_lead_captured";
  let queueTab: IsaQueueTab = "all";
  let nextAction: LeadOperatingState["nextAction"] = "monitor_ai";
  let nextActionLabel = "Let AI work";
  let owner = "AI assistant";
  let slaStatus: LeadOperatingState["slaStatus"] = "ok";
  let commitmentStatus: LeadOperatingState["commitmentStatus"] = "none";
  let aiStatus: LeadOperatingState["aiStatus"] = "working";
  let handoffStatus: LeadOperatingState["handoffStatus"] = "none";
  let attentionLevel: LeadOperatingState["attentionLevel"] = "none";
  let why = canonicalDescription.label;
  let tone: Tone = canonicalDescription.tone === "info" ? "info" : canonicalDescription.tone;

  if (canonicalState === "OPTED_OUT" || canonicalState === "DEAD" || canonicalState === "COMPLETED") {
    currentState = "closed_or_paused";
    queueTab = "all";
    nextAction = canonicalState === "OPTED_OUT" ? "suppress_outbound" : "no_action";
    nextActionLabel = canonicalState === "OPTED_OUT" ? "Outbound blocked" : "No action";
    owner = canonicalState === "COMPLETED" ? "Closed" : "No active owner";
    slaStatus = canonicalState === "OPTED_OUT" ? "blocked" : "ok";
    attentionLevel = canonicalState === "OPTED_OUT" ? "blocked" : "none";
    commitmentStatus = canonicalState === "COMPLETED" ? "committed" : "blocked";
    aiStatus = "complete";
    handoffStatus = canonicalState === "COMPLETED" ? "complete" : "none";
    why = canonicalState === "OPTED_OUT"
      ? "Lead opted out, so outbound follow-up is blocked."
      : "This lead is no longer active.";
    tone = canonicalState === "OPTED_OUT" ? "danger" : "neutral";
  } else if (canonicalState === "HUMAN_REVIEW") {
    currentState = "agent_follow_up_required";
    queueTab = "now";
    nextAction = "review_now";
    nextActionLabel = "Review conversation";
    owner = assignedName ?? "Broker";
    slaStatus = "blocked";
    attentionLevel = "blocked";
    commitmentStatus = "blocked";
    aiStatus = "paused";
    handoffStatus = assignedName ? "assigned" : "needs_assignment";
    why = cleanBrokerCopy(cleanString(lead.needsActionReason) ?? cleanString(lead.nbaReason) ?? "AI paused because the conversation needs a human decision.");
    tone = "warn";
  } else if (canonicalState === "COMMITTED_UNASSIGNED") {
    currentState = "agent_follow_up_required";
    queueTab = "agent_follow_up";
    nextAction = "assign_agent";
    nextActionLabel = "Assign agent";
    owner = "Unassigned";
    slaStatus = "overdue";
    attentionLevel = "urgent";
    commitmentStatus = "committed";
    aiStatus = "complete";
    handoffStatus = "needs_assignment";
    why = detail
      ? `Committed next step: ${detail}. Assign an agent before it slips.`
      : "Lead committed to a next step, but no agent owns it yet.";
    tone = "warn";
  } else if (canonicalState === "COMMITTED_ASSIGNED") {
    currentState = "committed_next_step";
    queueTab = "committed";
    nextAction = "agent_follow_up";
    nextActionLabel = "Confirm follow-up";
    owner = assignedName ?? "Assigned agent";
    slaStatus = "ok";
    attentionLevel = "watch";
    commitmentStatus = "committed";
    aiStatus = "complete";
    handoffStatus = "assigned";
    why = detail
      ? `Committed next step secured: ${detail}.`
      : "Lead has a committed next step and an assigned agent.";
    tone = "success";
  } else if (canonicalState === "AGENT_WORKING") {
    currentState = "agent_follow_up_required";
    queueTab = "agent_follow_up";
    nextAction = "agent_follow_up";
    nextActionLabel = "Verify agent follow-up";
    owner = assignedName ?? "Assigned agent";
    slaStatus = lead.agentFirstReplyAt ? "watch" : "overdue";
    attentionLevel = lead.agentFirstReplyAt ? "watch" : "urgent";
    commitmentStatus = hasCommitment(meta, canonicalState) ? "committed" : "eligible";
    aiStatus = "paused";
    handoffStatus = lead.agentFirstReplyAt ? "assigned" : "overdue";
    why = lead.agentFirstReplyAt
      ? "Agent owns the next step. Broker visibility stays on until follow-up is complete."
      : "Agent owns the lead, but first follow-up has not been confirmed yet.";
    tone = lead.agentFirstReplyAt ? "info" : "danger";
  } else if (canonicalState === "AWAITING_COMMITMENT") {
    currentState = "committed_next_step";
    queueTab = "committed";
    nextAction = "offer_or_confirm_callback";
    nextActionLabel = "Wait for lead choice";
    owner = "AI assistant";
    slaStatus = "watch";
    attentionLevel = "watch";
    commitmentStatus = "awaiting_lead";
    aiStatus = "working";
    handoffStatus = "none";
    why = "Qualification is complete enough for a follow-up window, and AI is waiting for the lead to choose.";
    tone = "warn";
  } else if (missingQualificationFields.length > 0 && canonicalState !== "NEW" && canonicalState !== "AI_CONTACTING") {
    currentState = "needs_more_info";
    queueTab = "needs_info";
    nextAction = "ask_missing_info";
    nextActionLabel = `Ask ${missingQualificationFields[0]}`;
    owner = "AI assistant";
    slaStatus = "watch";
    attentionLevel = "watch";
    commitmentStatus = "blocked";
    aiStatus = "working";
    handoffStatus = "none";
    why = `Cannot offer a callback yet. Missing: ${missingQualificationFields.slice(0, 3).join(", ")}.`;
    tone = "warn";
  } else if (canonicalState === "QUALIFIED") {
    currentState = "committed_next_step";
    queueTab = "now";
    nextAction = lead.assignedAgentId ? "offer_or_confirm_callback" : "assign_agent";
    nextActionLabel = lead.assignedAgentId ? "Secure callback" : "Assign agent";
    owner = assignedName ?? "Unassigned";
    slaStatus = lead.assignedAgentId ? "watch" : "overdue";
    attentionLevel = lead.assignedAgentId ? "watch" : "urgent";
    commitmentStatus = "eligible";
    aiStatus = "working";
    handoffStatus = lead.assignedAgentId ? "assigned" : "needs_assignment";
    why = lead.assignedAgentId
      ? "Lead is qualified. Next job is securing a concrete follow-up window."
      : "Lead is qualified but needs an owner before follow-up accountability starts.";
    tone = lead.assignedAgentId ? "success" : "warn";
  } else if (canonicalState === "QUALIFYING" || canonicalState === "AI_CONTACTING" || canonicalState === "STALE") {
    currentState = "ai_qualifying";
    queueTab = "ai_working";
    nextAction = canonicalState === "STALE" ? "ask_missing_info" : "monitor_ai";
    nextActionLabel = canonicalState === "STALE" ? "Restart follow-up" : "AI working";
    owner = "AI assistant";
    slaStatus = canonicalState === "STALE" ? "watch" : "ok";
    attentionLevel = canonicalState === "STALE" ? "watch" : "none";
    commitmentStatus = missingQualificationFields.length > 0 ? "blocked" : "eligible";
    aiStatus = "working";
    handoffStatus = "none";
    why = missingQualificationFields.length > 0
      ? `The assistant still needs: ${missingQualificationFields.slice(0, 3).join(", ")}.`
      : "The assistant is working the lead and will move to a scheduled follow-up when the required facts are complete.";
    tone = canonicalState === "STALE" ? "warn" : "ai";
  }

  return {
    leadId: cleanString(lead.id) ?? "",
    displayName: cleanString(lead.name) ?? "Unknown lead",
    leadType: inferLeadType(lead, meta),
    source: cleanString(lead.source),
    canonicalState,
    currentState,
    currentStateLabel: stateLabel(currentState),
    queueTab,
    nextAction,
    nextActionLabel,
    owner,
    slaStatus,
    missingQualificationFields,
    commitmentStatus,
    aiStatus,
    handoffStatus,
    lastInboundAt: normalizeDate(lead.latestInboundAt ?? meta.lastInboundAt),
    lastOutboundAt: normalizeDate(lead.latestOutboundAt ?? meta.lastOutboundAt ?? lead.lastMessageAt ?? lead.lastContactAt),
    qualificationGates,
    qualificationCompleteCount,
    qualificationTotalCount,
    attentionLevel,
    why: cleanBrokerCopy(why),
    tone,
  };
}

export function stateLabel(state: IsaWorkflowState): string {
  switch (state) {
    case "new_lead_captured":
      return "New lead";
    case "ai_qualifying":
      return "In progress";
    case "needs_more_info":
      return "Needs information";
    case "committed_next_step":
      return "Scheduled follow-up";
    case "agent_follow_up_required":
      return "Agent follow-up";
    case "closed_or_paused":
      return "Closed";
  }
}

export function tabLabel(tab: IsaQueueTab): string {
  switch (tab) {
    case "now":
      return "Now";
    case "ai_working":
      return "AI Working";
    case "needs_info":
      return "Needs Info";
    case "committed":
      return "Committed";
    case "agent_follow_up":
      return "Agent Follow-Up";
    case "all":
      return "All";
  }
}
