import type { Lead } from "@/lib/types";

export interface ScoreBreakdown {
  total: number;
  confidence: "Low" | "Med" | "High";
  intentType: "buyer" | "seller" | "both" | "investor" | "renter" | "unknown";
  components: Record<string, number>;
  hardGatesPassed: boolean;
  hardGates: Record<string, boolean>;
  reasonCodes: string[];
  missingFields: string[];
}

function normalizeIntent(raw?: string | null): ScoreBreakdown["intentType"] {
  if (!raw) return "unknown";
  const lower = raw.toLowerCase().trim();
  if (lower === "buying" || lower === "buy" || lower === "buyer") return "buyer";
  if (lower === "selling" || lower === "sell" || lower === "seller") return "seller";
  if (lower === "both") return "both";
  if (lower === "investing" || lower === "invest" || lower === "investor") return "investor";
  if (lower === "renting" || lower === "rent" || lower === "renter") return "renter";
  return "unknown";
}

/**
 * Shared, broker-facing intent label. Normalizes the raw `intent` (falling
 * back to `metadata.intent`) to the canonical buyer/seller vocabulary so every
 * surface — desktop drawer, mobile lead page, notifications — renders the exact
 * same word for the same lead. Returns "Unknown" when no intent is on file.
 */
export function formatIntentLabel(
  intent?: string | null,
  metaIntent?: string | null,
): string {
  const normalized = normalizeIntent(intent ?? metaIntent);
  if (normalized !== "unknown") {
    return normalized.charAt(0).toUpperCase() + normalized.slice(1);
  }
  const raw = (intent ?? metaIntent ?? "").trim();
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "Unknown";
}

function parseTimeline(raw?: string | null): { months: number | null; label: string } {
  if (!raw) return { months: null, label: "" };
  const lower = raw.toLowerCase();
  if (/0[\s-]*3\s*mo|asap|immediately|urgent|right\s*away|this\s*month|next\s*month/i.test(lower)) return { months: 2, label: "0-3mo" };
  if (/3[\s-]*6\s*mo/i.test(lower)) return { months: 5, label: "3-6mo" };
  if (/6[\s-]*12\s*mo/i.test(lower)) return { months: 9, label: "6-12mo" };
  if (/12\+|1[\s-]*2\s*year|next\s*year|year|12[\s-]*24/i.test(lower)) return { months: 18, label: "12+mo" };
  if (/0[\s-]*30\s*d|this\s*month|next\s*week|30\s*days?|listing\s*soon/i.test(lower)) return { months: 1, label: "0-30d" };
  if (/1[\s-]*3\s*mo/i.test(lower)) return { months: 2, label: "1-3mo" };
  if (/soon|ready/i.test(lower)) return { months: 2, label: "0-3mo" };
  if (/later|browsing|exploring|not\s*sure/i.test(lower)) return { months: 12, label: "6-12mo" };
  return { months: null, label: raw };
}

function parseFinancing(raw?: string | null): string {
  if (!raw) return "unknown";
  const lower = raw.toLowerCase();
  if (/pre[\s-]*approv/i.test(lower)) return "pre-approved";
  if (/cash/i.test(lower)) return "cash";
  if (/talk|working|lender|started/i.test(lower)) return "in-progress";
  if (/not\s*yet|no|haven/i.test(lower)) return "not-yet";
  if (/refuse|won't|decline/i.test(lower)) return "refused";
  return "unknown";
}

function parseAgentStatus(raw?: string | null): string {
  if (!raw) return "unknown";
  const lower = raw.toLowerCase();
  if (lower === "yes" || /already|working\s*with|have\s*an?\s*agent|represented/i.test(lower)) return "represented";
  if (lower === "no" || /not\s*yet|no\s*agent|don't\s*have|looking\s*for/i.test(lower)) return "not-represented";
  if (/not\s*sure|maybe|interviewing|unsure/i.test(lower)) return "unsure";
  return "unknown";
}

function countEngagement(lead: Lead & { metadata?: Record<string, unknown> }): number {
  const meta = lead.metadata ?? {};
  let fields = 0;
  if (lead.intent) fields++;
  if (lead.area) fields++;
  if (lead.budget) fields++;
  if (lead.timeline) fields++;
  if (meta.financing) fields++;
  if (meta.has_agent) fields++;
  return fields;
}

export function computeLeadScore(lead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string }): ScoreBreakdown {
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  const intentType = normalizeIntent(lead.intent ?? (meta.intent as string | undefined));
  const timeline = parseTimeline(lead.timeline);
  const financing = parseFinancing(meta.financing as string | undefined);
  const agentStatus = parseAgentStatus(meta.has_agent as string | undefined);
  const engagementCount = countEngagement(lead);
  const hasLocation = !!(lead.area || lead.propertyInterest);
  const hasBudget = !!lead.budget;
  const hasTimeline = !!lead.timeline;

  const components: Record<string, number> = {};
  const hardGates: Record<string, boolean> = {};
  const reasonCodes: string[] = [];
  const missingFields: string[] = [];

  if (intentType === "seller") {
    const hasProperty = !!lead.propertyInterest;
    const hasMotivation = !!(meta.motivation as string);
    const hasPriceExpectation = !!(meta.price_expectation as string) || hasBudget;

    components.timeline = 0;
    if (timeline.months !== null) {
      if (timeline.months <= 1) { components.timeline = 30; reasonCodes.push("Timeline 0-30d"); }
      else if (timeline.months <= 3) { components.timeline = 22; reasonCodes.push("Timeline 1-3mo"); }
      else if (timeline.months <= 6) { components.timeline = 14; reasonCodes.push("Timeline 3-6mo"); }
      else { components.timeline = 6; }
    }

    components.property = 0;
    if (hasProperty) {
      const prop = (lead.propertyInterest ?? "").toLowerCase();
      if (/\d/.test(prop) || /street|ave|blvd|dr|ln|way|rd/i.test(prop)) { components.property = 20; reasonCodes.push("Address provided"); }
      else if (prop.length > 3) { components.property = 12; reasonCodes.push("Neighborhood known"); }
      else { components.property = 5; }
    }

    components.motivation = hasMotivation ? 15 : 0;
    if (hasMotivation) reasonCodes.push("Motivation captured");

    components.priceExpectation = hasPriceExpectation ? 10 : 0;
    if (hasPriceExpectation) reasonCodes.push("Price range known");

    components.engagement = 0;
    if (engagementCount >= 3) { components.engagement = 15; }
    else if (engagementCount >= 1) { components.engagement = Math.min(10, engagementCount * 5); }

    components.appointmentOpenness = 0;
    if (meta.appointment_openness === "yes" || meta.next_step === "call") { components.appointmentOpenness = 10; reasonCodes.push("Open to appointment"); }
    else if (meta.next_step === "text") { components.appointmentOpenness = 5; }

    components.representationModifier = 0;
    if (agentStatus === "represented") { components.representationModifier = -10; reasonCodes.push("Already represented"); }
    else if (agentStatus === "unsure") { components.representationModifier = -3; }
    else if (agentStatus === "not-represented") { reasonCodes.push("Not represented"); }

    hardGates.intentConfirmed = intentType === "seller" || intentType === "both";
    hardGates.propertyLocation = hasProperty;
    hardGates.timelineCaptured = hasTimeline;
    hardGates.motivationCaptured = hasMotivation;
    hardGates.priceExpectationCaptured = hasPriceExpectation;
    // Must have actually asked about representation; "unknown" fails the gate.
    hardGates.notRepresented = agentStatus === "not-represented" || agentStatus === "unsure";

    if (!hardGates.intentConfirmed) missingFields.push("Intent");
    if (!hardGates.propertyLocation) missingFields.push("Property address");
    if (!hardGates.timelineCaptured) missingFields.push("Timeline");
    if (!hardGates.motivationCaptured) missingFields.push("Motivation");
    if (!hardGates.priceExpectationCaptured) missingFields.push("Price expectation");
    if (!hardGates.notRepresented) {
      missingFields.push(agentStatus === "represented" ? "Already represented" : "Agent status");
    }

  } else {
    components.timeline = 0;
    if (timeline.months !== null) {
      if (timeline.months <= 3) { components.timeline = 25; reasonCodes.push(`Timeline ${timeline.label}`); }
      else if (timeline.months <= 6) { components.timeline = 18; reasonCodes.push(`Timeline ${timeline.label}`); }
      else if (timeline.months <= 12) { components.timeline = 10; reasonCodes.push(`Timeline ${timeline.label}`); }
      else { components.timeline = 5; }
    }

    components.financing = 0;
    if (financing === "pre-approved") { components.financing = 25; reasonCodes.push("Pre-approved"); }
    else if (financing === "cash") { components.financing = 25; reasonCodes.push("Cash buyer"); }
    else if (financing === "in-progress") { components.financing = 15; reasonCodes.push("Working with lender"); }
    else if (financing === "not-yet") { components.financing = 5; }

    components.location = 0;
    if (hasLocation) {
      const loc = (lead.area ?? lead.propertyInterest ?? "").toLowerCase();
      if (/\d{5}/.test(loc) || /,/.test(loc) || loc.split(/\s+/).length >= 2) { components.location = 15; reasonCodes.push("Location specified"); }
      else if (loc.length > 2) { components.location = 8; reasonCodes.push("General area known"); }
      else { components.location = 3; }
    }

    components.budget = 0;
    if (hasBudget) {
      const budgetStr = (lead.budget ?? "").toLowerCase();
      if (/\d/.test(budgetStr)) { components.budget = 15; reasonCodes.push("Budget provided"); }
      else { components.budget = 5; }
    }

    components.motivation = 0;
    if (meta.motivation) { components.motivation = 10; reasonCodes.push("Motivation clear"); }
    else if (lead.propertyInterest) { components.motivation = 6; }
    else if (intentType !== "unknown") { components.motivation = 3; }

    components.engagement = 0;
    if (engagementCount >= 3) { components.engagement = 10; }
    else if (engagementCount >= 1) { components.engagement = Math.min(7, engagementCount * 4); }

    components.representationModifier = 0;
    if (agentStatus === "represented") { components.representationModifier = -10; reasonCodes.push("Already represented"); }
    else if (agentStatus === "unsure") { components.representationModifier = -3; }
    else if (agentStatus === "not-represented") { reasonCodes.push("Not represented"); }

    // The qualification prompt explicitly routes renters through the buyer
    // path. Keep the deterministic gate aligned so a fully answered renter is
    // not trapped in qualifying forever solely because the label is "renter".
    hardGates.intentConfirmed = intentType === "buyer" || intentType === "both" || intentType === "investor" || intentType === "renter";
    hardGates.locationCaptured = hasLocation;
    hardGates.timelineCaptured = hasTimeline;
    hardGates.budgetCaptured = hasBudget;
    hardGates.financingCaptured = !!meta.financing;
    // Must have actually asked about representation. "unknown" (never asked)
    // fails the gate so the AI keeps qualifying instead of committing early.
    hardGates.agentResolved = agentStatus === "not-represented" || agentStatus === "unsure";

    if (!hardGates.intentConfirmed) missingFields.push("Intent");
    if (!hardGates.locationCaptured) missingFields.push("Location");
    if (!hardGates.timelineCaptured) missingFields.push("Timeline");
    if (!hardGates.budgetCaptured) missingFields.push("Budget");
    if (!hardGates.financingCaptured) missingFields.push("Financing");
    if (!hardGates.agentResolved) {
      missingFields.push(agentStatus === "represented" ? "Already represented" : "Agent status");
    }
  }

  const total = Math.max(0, Math.min(100, Object.values(components).reduce((sum, v) => sum + v, 0)));
  const hardGatesPassed = Object.values(hardGates).every(Boolean);

  const filledCount = Object.values(hardGates).filter(Boolean).length;
  const totalGates = Object.keys(hardGates).length;
  const completeness = totalGates > 0 ? filledCount / totalGates : 0;
  const consistencyFactor = 1.0;
  const engageFactor = Math.min(1.0, engagementCount / 4);
  const rawConfidence = completeness * consistencyFactor * engageFactor;

  let confidence: "Low" | "Med" | "High";
  if (rawConfidence >= 0.7) confidence = "High";
  else if (rawConfidence >= 0.4) confidence = "Med";
  else confidence = "Low";

  return {
    total,
    confidence,
    intentType,
    components,
    hardGatesPassed,
    hardGates,
    reasonCodes,
    missingFields,
  };
}

export interface ContradictionCheck {
  hasContradictions: boolean;
  reasons: string[];
}

export function checkContradictions(lead: Lead & { metadata?: Record<string, unknown> }): ContradictionCheck {
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  const reasons: string[] = [];

  const financing = (meta.financing as string ?? "").toLowerCase();
  if (financing.includes("cash") && /lender|pre[\s-]*approv|mortgage/i.test(financing)) {
    reasons.push("CONTRADICTION_DETECTED: Says cash but also mentions lender/pre-approval");
  }

  const intent = (lead.intent ?? (meta.intent as string) ?? "").toLowerCase();
  const timeline = (lead.timeline ?? "").toLowerCase();
  if (/tour\s*today|showing\s*today|see\s*it\s*now/i.test(timeline) && !lead.area && !lead.budget) {
    reasons.push("CONTRADICTION_DETECTED: Wants immediate showing but won't share location/budget");
  }

  if (intent.includes("buy") && intent.includes("sell") && !lead.area && !lead.budget && !lead.timeline) {
    reasons.push("CONTRADICTION_DETECTED: Both buy and sell intent but no details captured");
  }

  if (/just\s*brows|just\s*look|seeing\s*what/i.test(timeline) && /asap|urgent|right\s*away|tour\s*today|immediately/i.test(intent + " " + (meta.motivation as string ?? ""))) {
    reasons.push("CONTRADICTION_DETECTED: Says 'just browsing' but shows high urgency signals");
  }

  const hasAgent = (meta.has_agent as string ?? "").toLowerCase();
  if (/yes|already\s*have|working\s*with/i.test(hasAgent) && /show|tour|listing|open\s*house/i.test(intent + " " + timeline)) {
    reasons.push("CONTRADICTION_DETECTED: Says working with agent but requesting showings from us");
  }

  if (/pre[\s-]*approv|approved/i.test(financing) && /not\s*talk|haven't\s*talk|no\s*lender|no\s*bank/i.test(financing)) {
    reasons.push("CONTRADICTION_DETECTED: Claims pre-approved but says not talking to lender");
  }

  return { hasContradictions: reasons.length > 0, reasons };
}

function computeIntentConfidence(lead: Lead & { metadata?: Record<string, unknown> }): number {
  const intent = (lead.intent ?? "").toLowerCase();
  if (!intent || intent === "unknown") return 0;

  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  let confidence = 0.5;

  if (/^(buy|sell|both|buying|selling)$/i.test(intent)) confidence += 0.3;
  else if (/maybe|might|thinking|possibly|not\s*sure|just\s*look/i.test(intent)) confidence -= 0.2;

  if (lead.timeline) confidence += 0.1;
  if (lead.budget || meta.financing) confidence += 0.1;
  if (lead.area || meta.propertyInterest) confidence += 0.1;

  return Math.max(0, Math.min(1, confidence));
}

export function shouldTriggerHumanReview(
  lead: Lead & { metadata?: Record<string, unknown> },
  score: ScoreBreakdown,
  messageCount: number
): { trigger: boolean; reason: string | null } {
  const contradictions = checkContradictions(lead);
  if (contradictions.hasContradictions) {
    return { trigger: true, reason: contradictions.reasons[0] };
  }

  const intentConf = computeIntentConfidence(lead);
  if (intentConf > 0 && intentConf < 0.7) {
    return { trigger: true, reason: "Intent confidence below threshold — vague buying/selling signals" };
  }

  // Missing hard gates during an active conversation is normal qualification,
  // not a human-review exception. Earlier versions turned a buyer who had
  // answered most gates into a red "Needs Review" state around message 4
  // (often right after financing/pre-approval) even though the assistant's
  // correct next move was simply to ask the final gate, such as agent status.
  // Keep these leads AI-owned unless there is a real contradiction, opt-out,
  // urgent handoff, or delivery/system failure.
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  const agentStatus = parseAgentStatus(meta.has_agent as string | undefined);
  if (agentStatus === "unsure" && score.total >= 30) {
    return { trigger: false, reason: null };
  }

  if (messageCount >= 6 && score.total < 30) {
    return { trigger: true, reason: "Low engagement after multiple attempts" };
  }

  return { trigger: false, reason: null };
}

export function getNextPriorityGate(score: ScoreBreakdown): string | null {
  if (!score.missingFields || score.missingFields.length === 0) return null;
  return score.missingFields[0];
}

export function generateQualificationExplanation(score: ScoreBreakdown, lead: Lead & { metadata?: Record<string, unknown> }): string {
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  const parts: string[] = [];

  if (score.intentType !== "unknown") {
    parts.push(`confirmed ${score.intentType} intent`);
  }

  if (lead.timeline) {
    const tl = parseTimeline(lead.timeline);
    if (tl.label) parts.push(`${tl.label} timeline`);
    else parts.push(`timeline provided`);
  }

  const financing = parseFinancing(meta.financing as string | undefined);
  if (financing === "pre-approved") parts.push("pre-approval in progress");
  else if (financing === "cash") parts.push("cash buyer");
  else if (financing === "in-progress") parts.push("working with lender");

  if (lead.budget) parts.push(`budget around ${lead.budget}`);
  if (lead.area || meta.propertyInterest) parts.push(`targeting ${lead.area || meta.propertyInterest}`);
  if (meta.motivation) parts.push(`motivated by ${meta.motivation}`);

  const agentStatus = parseAgentStatus(meta.has_agent as string | undefined);
  if (agentStatus === "not-represented") parts.push("not currently represented");

  if (parts.length === 0) return "";

  const isQualified = score.hardGatesPassed && score.total >= 60;
  const prefix = isQualified ? "Qualified because lead" : "Lead";
  return `${prefix} ${parts.join(", ")}.`;
}
