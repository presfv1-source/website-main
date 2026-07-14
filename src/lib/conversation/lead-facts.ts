import type { LlmExtracted } from "@/lib/llm";
import type { ScoreBreakdown } from "@/lib/pipeline/scoring";
import type { Lead } from "@/lib/types";

export type CanonicalLeadType = "buyer" | "seller" | "both" | "investor" | "renter" | "unknown";
export type CanonicalFinancingStatus = "pre-approved" | "cash" | "in-progress" | "not-yet" | "unknown";
export type CanonicalAgentStatus = "not-represented" | "represented" | "unsure" | "unknown";

export interface CanonicalLeadFacts {
  leadId: string;
  leadType: CanonicalLeadType;
  intent: string | null;
  areaOrListing: string | null;
  timeline: string | null;
  budget: string | null;
  financing: CanonicalFinancingStatus;
  agentStatus: CanonicalAgentStatus;
  sellerAddress: string | null;
  sellerMotivation: string | null;
  priceExpectation: string | null;
  hardGatesPassed: boolean;
  missingFields: string[];
  completedFields: string[];
  confidence: ScoreBreakdown["confidence"];
  score: number;
}

function clean(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "null" || trimmed.toLowerCase() === "unknown") return null;
  return trimmed;
}

function normalizeLeadType(score: ScoreBreakdown): CanonicalLeadType {
  return score.intentType;
}

function normalizeFinancing(value: unknown): CanonicalFinancingStatus {
  const raw = clean(value);
  if (!raw) return "unknown";
  const lower = raw.toLowerCase();
  if (/pre[\s-]*approv/i.test(lower)) return "pre-approved";
  if (/cash/i.test(lower)) return "cash";
  if (/talk|working|lender|started|mortgage|bank/i.test(lower)) return "in-progress";
  if (/not\s*yet|no|haven/i.test(lower)) return "not-yet";
  return "unknown";
}

function normalizeAgentStatus(value: unknown): CanonicalAgentStatus {
  const raw = clean(value);
  if (!raw) return "unknown";
  const lower = raw.toLowerCase();
  if (lower === "yes" || /already|working\s*with|have\s*an?\s*agent|represented/i.test(lower)) return "represented";
  if (lower === "no" || /not\s*yet|no\s*agent|don't\s*have|looking\s*for/i.test(lower)) return "not-represented";
  if (/not\s*sure|maybe|interviewing|unsure/i.test(lower)) return "unsure";
  return "unknown";
}

function completedFieldsFromScore(score: ScoreBreakdown): string[] {
  const labels: Record<string, string> = {
    intentConfirmed: "intent",
    locationCaptured: "location",
    timelineCaptured: "timeline",
    budgetCaptured: "budget",
    financingCaptured: "financing",
    agentResolved: "agent_status",
    propertyLocation: "property_address",
    motivationCaptured: "motivation",
    priceExpectationCaptured: "price_expectation",
    notRepresented: "agent_status",
  };

  return Object.entries(score.hardGates)
    .filter(([, passed]) => passed)
    .map(([key]) => labels[key] ?? key);
}

export function buildCanonicalLeadFacts(args: {
  lead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string };
  extracted: LlmExtracted;
  score: ScoreBreakdown;
}): CanonicalLeadFacts {
  const { lead, extracted, score } = args;
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;

  const intent = clean(extracted.intent) ?? clean(lead.intent) ?? clean(meta.intent);
  const areaOrListing =
    clean(extracted.property) ??
    clean(extracted.property_address) ??
    clean(extracted.area) ??
    clean(lead.propertyInterest) ??
    clean(lead.area) ??
    clean(meta.area);

  const sellerAddress = clean(extracted.property_address) ?? clean(meta.property_address) ?? null;
  const sellerMotivation = clean(extracted.motivation) ?? clean(meta.motivation) ?? null;
  const priceExpectation =
    clean(extracted.price_expectation) ??
    clean(meta.price_expectation) ??
    clean(extracted.budget) ??
    clean(lead.budget);

  return {
    leadId: lead.id,
    leadType: normalizeLeadType(score),
    intent,
    areaOrListing,
    timeline: clean(extracted.timeline) ?? clean(lead.timeline),
    budget: clean(extracted.budget) ?? clean(lead.budget),
    financing: normalizeFinancing(extracted.financing ?? meta.financing),
    agentStatus: normalizeAgentStatus(extracted.has_agent ?? meta.has_agent),
    sellerAddress,
    sellerMotivation,
    priceExpectation,
    hardGatesPassed: score.hardGatesPassed,
    missingFields: score.missingFields,
    completedFields: [...new Set(completedFieldsFromScore(score))],
    confidence: score.confidence,
    score: score.total,
  };
}
