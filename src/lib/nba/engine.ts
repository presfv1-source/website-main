import type { Lead } from "@/lib/types";
import { computeLeadScore, getNextPriorityGate, checkContradictions } from "@/lib/pipeline/scoring";
import type { ScoreBreakdown } from "@/lib/pipeline/scoring";

export type NbaAction =
  | "route_now"
  | "secure_commitment"
  | "await_agent_response"
  | "re_engage"
  | "escalate"
  | "flag_review"
  | "mark_stale"
  | "continue_qualifying"
  | "hold";

export type RiskLevel = "low" | "medium" | "high" | "critical";

export interface NbaResult {
  action: NbaAction;
  reason: string;
  priority: number;
  riskLevel: RiskLevel;
  riskLevelReason: string;
  qualificationPct: number;
  shouldAutoExecute: boolean;
  missingFields: string[];
  nextPriorityGate: string | null;
  suggestedQuestion: string | null;
  blockers: string[];
  score: ScoreBreakdown;
}

export interface NbaContext {
  lead: Lead & {
    metadata?: Record<string, unknown>;
    propertyInterest?: string;
    conversationState?: string;
    ownershipChangedAt?: string | Date | null;
    consentedAt?: Date | string | null;
    consentStatus?: string | null;
    riskLevel?: string | null;
  };
  messageCount: number;
  inboundCount: number;
  lastInboundMinutesAgo: number | null;
  lastAgentActivityMinutesAgo: number | null;
  handoffThreshold?: number;
  escalationMinutes?: number;
  hasPendingTask?: boolean;
}

const GATE_QUESTIONS: Record<string, string> = {
  "Intent": "Are you looking to buy, sell, or both?",
  "Location": "What area or neighborhood are you focused on?",
  "Property address": "What's the address of the property you're thinking of selling?",
  "Timeline": "What's your timeline — are you thinking of making a move in the next few months or further out?",
  "Budget or financing": "Have you looked into financing, or do you have a rough price range in mind?",
  "Budget": "What price range are you working with?",
  "Financing": "Have you talked with a lender yet, or would this be cash?",
  "Agent status": "Are you already working with an agent?",
  "Already represented": "Since you're already working with an agent, the best move is to keep that relationship clean.",
  "Motivation": "What's motivating you to make a move right now?",
  "Price expectation": "What price range are you expecting for the property?",
};

function computeRiskLevel(
  action: NbaAction,
  score: ScoreBreakdown,
  lastInboundMinutesAgo: number | null,
  blockers: string[],
  leadStatus?: string | null
): { level: RiskLevel; reason: string } {
  if (action === "escalate") {
    return { level: "critical", reason: "Agent has not responded within escalation window" };
  }
  if (action === "flag_review") {
    return { level: "critical", reason: "Contradictions detected requiring human review" };
  }
  // AI explicitly raised its hand — surface to broker via At Risk
  if (leadStatus === "needs_action") {
    return { level: "high", reason: "AI needs help — please review and decide next step" };
  }
  if (action === "route_now") {
    return { level: "low", reason: "Lead fully qualified and ready to route" };
  }
  if (action === "mark_stale") {
    return { level: "high", reason: "Low engagement after many messages — lead unlikely to qualify" };
  }
  if (blockers.includes("no_consent")) {
    return { level: "high", reason: "No consent recorded — messaging risk" };
  }
  if (blockers.includes("contradiction_detected")) {
    return { level: "high", reason: "Conflicting information provided by lead" };
  }
  if (lastInboundMinutesAgo !== null && lastInboundMinutesAgo > 360) {
    return { level: "high", reason: `Lead has been silent for ${lastInboundMinutesAgo} minutes` };
  }
  if (score.total >= 40 && !score.hardGatesPassed) {
    return { level: "medium", reason: "High intent but missing required qualification gates" };
  }
  if (score.total < 20) {
    return { level: "high", reason: "Very low qualification score — minimal engagement" };
  }
  return { level: "low", reason: "Lead progressing normally through qualification" };
}

function computeQualificationPct(score: ScoreBreakdown): number {
  const gates = score.hardGates;
  const gateKeys = Object.keys(gates);
  if (gateKeys.length === 0) return 0;
  const passed = gateKeys.filter(k => gates[k]).length;
  return Math.round((passed / gateKeys.length) * 100);
}

function computeBlockers(
  lead: NbaContext["lead"],
  score: ScoreBreakdown,
  messageCount: number,
  lastAgentActivityMinutesAgo: number | null,
  escalationMinutes: number
): string[] {
  const blockers: string[] = [];

  const hasConsent = !!(lead.consentedAt) ||
    lead.consentStatus === "explicit" ||
    lead.consentStatus === "assumed" ||
    lead.source === "sms";
  if (!hasConsent) {
    blockers.push("no_consent");
  }

  if (messageCount >= 6 && score.total < 30) {
    blockers.push("low_engagement");
  }

  const contradictions = checkContradictions(lead);
  if (contradictions.hasContradictions) {
    blockers.push("contradiction_detected");
  }

  if (
    lead.ownershipState === "human_owned" &&
    lastAgentActivityMinutesAgo !== null &&
    lastAgentActivityMinutesAgo > escalationMinutes
  ) {
    blockers.push("agent_silence");
  }

  if (score.hardGates["notRepresented"] === false) {
    blockers.push("already_represented");
  }

  return blockers;
}

function getSuggestedQuestion(nextPriorityGate: string | null): string | null {
  if (!nextPriorityGate) return null;
  return GATE_QUESTIONS[nextPriorityGate] ?? null;
}

export function computeNba(ctx: NbaContext): NbaResult {
  const { lead, messageCount, inboundCount, lastInboundMinutesAgo, lastAgentActivityMinutesAgo } = ctx;
  const handoffThreshold = ctx.handoffThreshold ?? 60;
  const escalationMinutes = ctx.escalationMinutes ?? 30;
  const hasPendingTask = ctx.hasPendingTask ?? false;

  const score = computeLeadScore(lead);
  const missingFields = score.missingFields ?? [];
  const nextPriorityGate = getNextPriorityGate(score);
  const ownership = lead.ownershipState ?? "ai_owned";
  const convState = lead.conversationState ?? "ai_conversing";
  const qualificationPct = computeQualificationPct(score);
  const blockers = computeBlockers(lead, score, messageCount, lastAgentActivityMinutesAgo, escalationMinutes);
  const suggestedQuestion = getSuggestedQuestion(nextPriorityGate);

  const buildResult = (
    action: NbaAction,
    reason: string,
    priority: number,
    shouldAutoExecute: boolean
  ): NbaResult => {
    const risk = computeRiskLevel(action, score, lastInboundMinutesAgo, blockers, lead.status);
    return {
      action,
      reason,
      priority,
      riskLevel: risk.level,
      riskLevelReason: risk.reason,
      qualificationPct,
      shouldAutoExecute,
      missingFields,
      nextPriorityGate,
      suggestedQuestion,
      blockers,
      score,
    };
  };

  if (
    score.total >= handoffThreshold &&
    score.hardGatesPassed &&
    ownership === "ai_owned" &&
    convState !== "handed_off"
  ) {
    return buildResult(
      "route_now",
      `Score ${score.total} meets handoff threshold (${handoffThreshold}) with all hard gates passed`,
      1,
      true
    );
  }

  if (ownership === "human_owned") {
    const ownershipChangedRaw = ctx.lead.ownershipChangedAt;
    const ownershipChangedDate = ownershipChangedRaw
      ? new Date(ownershipChangedRaw instanceof Date ? ownershipChangedRaw : ownershipChangedRaw)
      : null;
    const ownershipChangedMinutesAgo = ownershipChangedDate
      ? Math.round((Date.now() - ownershipChangedDate.getTime()) / 60000)
      : null;
    const minutesSinceActivity = lastAgentActivityMinutesAgo ?? ownershipChangedMinutesAgo;

    if (minutesSinceActivity !== null && minutesSinceActivity > escalationMinutes) {
      return buildResult(
        "escalate",
        `Human-owned lead with no agent activity for ${minutesSinceActivity} minutes (threshold: ${escalationMinutes} min)`,
        2,
        false
      );
    }

    return buildResult(
      "await_agent_response",
      `Lead handed off to agent ${minutesSinceActivity !== null ? `${minutesSinceActivity} minutes ago` : "recently"} — within SLA window`,
      2,
      false
    );
  }

  if (
    ownership === "ai_owned" &&
    qualificationPct >= 75 &&
    !hasPendingTask &&
    score.total < handoffThreshold
  ) {
    return buildResult(
      "secure_commitment",
      `Lead is ${qualificationPct}% qualified — near threshold but no agent task secured yet. Score: ${score.total}/${handoffThreshold}`,
      2,
      false
    );
  }

  const silenceThresholdMinutes = 240;
  if (
    ownership === "ai_owned" &&
    convState === "ai_conversing" &&
    inboundCount > 0 &&
    lastInboundMinutesAgo !== null &&
    lastInboundMinutesAgo > silenceThresholdMinutes
  ) {
    return buildResult(
      "re_engage",
      `Lead has been silent for ${lastInboundMinutesAgo} minutes after ${inboundCount} inbound messages`,
      3,
      true
    );
  }

  const contradictions = checkContradictions(lead);
  if (contradictions.hasContradictions) {
    return buildResult(
      "flag_review",
      `Contradictions detected: ${contradictions.reasons[0]}`,
      2,
      false
    );
  }

  if (messageCount >= 6 && score.total < 30) {
    return buildResult(
      "mark_stale",
      `Low score (${score.total}) after ${messageCount} messages — lead unlikely to qualify`,
      4,
      false
    );
  }

  if (ownership === "ai_owned" && convState === "ai_conversing") {
    const questionHint = suggestedQuestion ? ` Ask: "${suggestedQuestion}"` : "";
    return buildResult(
      "continue_qualifying",
      nextPriorityGate
        ? `Still qualifying — next gate: ${nextPriorityGate}.${questionHint}`
        : `Qualifying in progress (score: ${score.total})`,
      5,
      false
    );
  }

  return buildResult(
    "hold",
    `Lead in state ${ownership}/${convState} — no action required`,
    6,
    false
  );
}
