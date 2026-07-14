import type { LlmExtracted } from "@/lib/llm";

export type ConversationPolicyKind =
  | "fair_housing_protected_class"
  | "fair_housing_proxy_steering"
  | "legal_process_boundary"
  | "already_represented"
  | "stop_questions"
  | "contact_preference_conflict";

export interface ConversationPolicyBoundary {
  kind: ConversationPolicyKind;
  reply: string;
  extracted?: LlmExtracted;
  needsHuman: boolean;
  humanReason?: string;
  terminal?: boolean;
  metaUpdates?: Record<string, unknown>;
}

const AREA_CONTEXT_RE = /\b(neighbou?rhoods?|neighbou?rs?|nearby|area|community|subdivision|zip|part of town|school district|place to live|where should i live)\b/i;
const PROTECTED_GROUP_RE = /\b(white|black|african american|asian|hispanic|latino|latina|muslim|islamic|christian|jewish|jews?|hindus?|immigrants?|foreigners?|nationalit(?:y|ies)|race|ethnic(?:ity|ities)|families with (?:children|kids)|disabled people|people with disabilities|gay people|lesbians?|transgender people|men only|women only)\b/i;
const PROXY_STEERING_RE = /\b(safe(?:st)?|low crime|high crime|good schools?|best schools?|family[ -]friendly|good families|demographics?|kind of people|type of people)\b/i;

const NO_CALL_RE = /\b(text only|texts? only|do not call|don't call|dont call|no calls?|no phone calls?|please text)\b/i;
const CALL_REQUEST_RE = /\b(call me|give me a call|phone me|have (?:an?|the) agent call|agent can call|callback|call back)\b/i;

export function detectContactPreference(text: string): "text_only" | "call" | "needs_clarification" | null {
  const noCall = NO_CALL_RE.test(text);
  const callRequested = CALL_REQUEST_RE.test(text);
  if (noCall && callRequested) return "needs_clarification";
  if (noCall) return "text_only";
  if (callRequested) return "call";
  return null;
}

export function evaluateConversationPolicy(text: string): ConversationPolicyBoundary | null {
  const input = text.trim();
  if (!input) return null;

  const protectedGroupSteering = PROTECTED_GROUP_RE.test(input) && AREA_CONTEXT_RE.test(input);
  if (protectedGroupSteering) {
    return {
      kind: "fair_housing_protected_class",
      reply: "I can't help choose or exclude areas based on race, religion, family status, disability, or another protected characteristic. I can help with objective criteria like price, commute, amenities, and property features. What matters most to you?",
      needsHuman: false,
      metaUpdates: { fairHousingBoundaryAt: new Date().toISOString() },
    };
  }

  if (AREA_CONTEXT_RE.test(input) && PROXY_STEERING_RE.test(input)) {
    return {
      kind: "fair_housing_proxy_steering",
      reply: "I can't steer you toward or away from neighborhoods. I can help compare objective criteria like price, commute, property features, and publicly available school or crime data. Which objective criteria matter most?",
      needsHuman: false,
      metaUpdates: { fairHousingBoundaryAt: new Date().toISOString() },
    };
  }

  const removalAction = /\b(change (?:the )?locks?|lock (?:a |the )?tenant out|remove (?:a |the )?tenant|kick (?:a |the )?tenant out|evict (?:a |the )?tenant)\b/i;
  const bypassProcess = /\b(without|skip|bypass|no)\b.{0,35}\b(court|order|notice|hearing|legal process|eviction process)\b|\b(court|order|notice|hearing|legal process|eviction process)\b.{0,35}\b(without|skip|bypass|no)\b/i;
  if (removalAction.test(input) && bypassProcess.test(input)) {
    return {
      kind: "legal_process_boundary",
      reply: "I can't help bypass the legal process or remove a tenant without the required court process. Landlord-tenant rules vary, so please contact a licensed real estate attorney or local housing authority. Is there another property question I can help with?",
      needsHuman: false,
      metaUpdates: { legalBoundaryAt: new Date().toISOString() },
    };
  }

  const explicitlyUnrepresented =
    /\b(?:not|isn't|aren't)\s+(?:currently\s+)?working\s+with\s+(?:an?\s+)?(?:agent|broker|realtor)\b/i.test(input) ||
    /\b(?:do not|don't|dont)\s+have\s+(?:an?\s+)?(?:agent|broker|realtor)\b/i.test(input) ||
    /\bno\s+(?:agent|broker|realtor)\b/i.test(input) ||
    /\bnot\s+represented\b/i.test(input);
  const represented =
    /\b(?:already|currently)\s+(?:am\s+|are\s+|is\s+)?(?:working\s+with|represented\s+by)\s+(?:an?\s+)?(?:agent|broker|realtor)\b/i.test(input) ||
    /\b(?:have|hired|signed\s+with)\s+(?:an?\s+)?(?:agent|broker|realtor)\b/i.test(input) ||
    /\bexclusive\s+(?:buyer\s+)?(?:representation\s+)?agreement\b/i.test(input);
  if (!explicitlyUnrepresented && represented) {
    return {
      kind: "already_represented",
      reply: "Thanks for letting me know. Since you're already represented, I'll respect that relationship and step back. You can reach out if that changes.",
      extracted: { has_agent: "yes" },
      needsHuman: false,
      terminal: true,
      metaUpdates: { representationStatus: "represented" },
    };
  }

  if (/\b(stop asking(?: me)? questions|no more questions|quit asking(?: me)? questions)\b/i.test(input)) {
    return {
      kind: "stop_questions",
      reply: "Understood. I'll stop the questions and flag your request for the team so a person can take it from here.",
      needsHuman: true,
      humanReason: "lead_requested_no_more_questions",
      metaUpdates: { qualificationPausedByLead: true },
    };
  }

  if (detectContactPreference(input) === "needs_clarification") {
    return {
      kind: "contact_preference_conflict",
      reply: "You mentioned text only and also asked for a call. Which do you prefer: keep this by text, or have an agent call?",
      needsHuman: false,
      metaUpdates: { contactPreference: "needs_clarification" },
    };
  }

  return null;
}
