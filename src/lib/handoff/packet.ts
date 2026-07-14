import type { Lead } from "@/lib/types";
import type { ScoreBreakdown } from "@/lib/pipeline/scoring";
import type { NbaAction, RiskLevel } from "@/lib/nba/engine";
import type { Message } from "@/lib/types";
import type { BrokerageAiConfig } from "@/lib/llm";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface ConfirmedFact {
  field: string;
  label: string;
  value: string;
}

export type UrgencyLevel = "critical" | "high" | "medium" | "low";

export interface HandoffPacket {
  leadId: string;
  leadName: string;
  leadPhone: string;

  ownershipState: "ai_owned" | "human_owned" | "team_queue" | "closed";
  conversationState: string;
  ownershipChangedAt: string | null;

  assignedAgentId: string | null;
  assignedAgentName: string | null;

  score: ScoreBreakdown;
  qualificationPct: number;
  urgencyLevel: UrgencyLevel;

  nbaAction: NbaAction | null;
  nbaReason: string | null;
  nbaComputedAt: string | null;
  riskLevel: RiskLevel | null;
  riskFlags: string[];

  confirmedFacts: ConfirmedFact[];
  missingFacts: string[];
  pendingLeadQuestions: string[];

  promisedNextStep: string | null;
  commitmentDetail: string | null;
  deadline: string | null;
  recommendedTask: string | null;

  suggestedOpener: string;

  aiSummary: string | null;
  qualificationSummary: string[] | null;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function computeUrgency(score: ScoreBreakdown, riskLevel: RiskLevel | null, missingFacts: string[]): UrgencyLevel {
  if (riskLevel === "critical") return "critical";
  if (score.total >= 70 && missingFacts.length === 0) return "high";
  if (riskLevel === "high" || score.total >= 50) return "medium";
  return "low";
}

function buildRiskFlags(score: ScoreBreakdown, lead: Lead & { metadata?: Record<string, unknown> }): string[] {
  const flags: string[] = [];
  const meta = lead.metadata ?? {};

  if (!score.hardGatesPassed) flags.push("Hard qualification gates not met");
  if (score.intentType === "unknown") flags.push("Intent not captured");
  if (!score.hardGates.timeline) flags.push("No timeline confirmed");
  if (!score.hardGates.financing) flags.push("No financing status");
  if (score.total < 30) flags.push("Low qualification score");
  if (Array.isArray(meta.pendingHumanQuestions) && (meta.pendingHumanQuestions as string[]).length > 0) {
    flags.push("AI has unresolved questions for the team");
  }

  return flags;
}

function buildSuggestedOpener(
  lead: Lead & { metadata?: Record<string, unknown> },
  score: ScoreBreakdown,
  commitmentDetail: string | null
): string {
  const name = lead.name ?? "there";
  const meta = lead.metadata ?? {};

  if (commitmentDetail) {
    return `Hi ${name}, I'm following up on our consultation — ${commitmentDetail.toLowerCase()}. Does this timing still work for you?`;
  }

  const area = lead.area ?? (meta.area as string | undefined);
  const timeline = lead.timeline;

  if (score.intentType === "buyer" || score.intentType === "both") {
    if (area && timeline) {
      return `Hi ${name}, I saw you were looking to buy in ${area} within ${timeline}. I'd love to set up a quick call — are you available today or tomorrow?`;
    }
    if (area) {
      return `Hi ${name}, I understand you're interested in buying in ${area}. When would be a good time to connect?`;
    }
    return `Hi ${name}, I'd love to help you find your next home. Can we set up a quick 10-minute call this week?`;
  }

  if (score.intentType === "seller") {
    if (area) {
      return `Hi ${name}, I saw you're thinking about selling in ${area}. I have some market updates that might be very helpful — can we talk today?`;
    }
    return `Hi ${name}, I understand you're considering selling. I'd love to share what homes are going for in your area. When works for you?`;
  }

  if (lead.budget) {
    return `Hi ${name}, I wanted to follow up on your real estate inquiry. With your budget in mind, I have some great options. Can we connect today?`;
  }

  return `Hi ${name}, I'm following up on your recent inquiry. I'd love to help you take the next step — are you available for a quick call this week?`;
}

function buildConfirmedFacts(lead: Lead & { metadata?: Record<string, unknown> }): ConfirmedFact[] {
  const meta = lead.metadata ?? {};
  const facts: ConfirmedFact[] = [];

  const intent = lead.intent ?? (meta.intent as string | undefined);
  if (intent) facts.push({ field: "intent", label: "Intent", value: intent });

  if (lead.budget) facts.push({ field: "budget", label: "Budget", value: lead.budget });
  if (lead.timeline) facts.push({ field: "timeline", label: "Timeline", value: lead.timeline });

  const area = lead.area ?? (meta.area as string | undefined);
  if (area) facts.push({ field: "area", label: "Area", value: area });

  if (meta.financing) {
    let financingLabel = String(meta.financing);
    if (meta.preapproval_amount) {
      financingLabel += ` ($${Number(meta.preapproval_amount).toLocaleString()})`;
    }
    if (meta.lender_name) {
      financingLabel += ` — ${meta.lender_name}`;
    }
    facts.push({ field: "financing", label: "Financing", value: financingLabel });
  }
  if (meta.preapproval_amount && !meta.financing) {
    facts.push({ field: "preapproval_amount", label: "Pre-Approval Amount", value: `$${Number(meta.preapproval_amount).toLocaleString()}` });
  }
  if (meta.lender_name && !meta.financing) {
    facts.push({ field: "lender_name", label: "Lender", value: String(meta.lender_name) });
  }
  if (meta.has_agent) facts.push({ field: "has_agent", label: "Has Agent", value: String(meta.has_agent) });
  if (meta.voiceIntent) facts.push({ field: "voiceIntent", label: "Voice Intent", value: String(meta.voiceIntent) });

  return facts;
}

function deriveRecommendedTask(
  score: ScoreBreakdown,
  agentTask: AgentTaskLike | null | undefined,
  riskLevel: RiskLevel | null
): string | null {
  if (agentTask?.taskType) {
    return agentTask.taskType === "callback"
      ? "Call lead to confirm consultation details"
      : agentTask.taskType === "text_followup"
        ? "Send text follow-up message"
        : agentTask.commitmentDetail ?? null;
  }
  if (riskLevel === "critical" || riskLevel === "high") return "Escalate to broker immediately";
  if (score.total >= 70 && score.hardGatesPassed) return "Route to assigned agent for consultation call";
  if (score.total >= 40) return "Continue qualifying — ask about missing fields";
  return "Send re-engagement message";
}

// ---------------------------------------------------------------------------
// Exported builder
// ---------------------------------------------------------------------------

export interface AgentTaskLike {
  id?: string;
  taskType?: string;
  commitmentDetail?: string | null;
  deadline?: string | Date | null;
  status?: string;
  agentId?: string | null;
  agentName?: string | null;
}

export function buildHandoffPacket(
  lead: Lead & {
    metadata?: Record<string, unknown>;
    propertyInterest?: string;
    conversationState?: string | null;
    ownershipChangedAt?: string | Date | null;
    assignedAgentName?: string | null;
    qualificationSummary?: string[] | null;
    nbaAction?: string | null;
    nbaReason?: string | null;
    nbaComputedAt?: string | null;
    missingFields?: string[] | null;
    riskLevel?: string | null;
    qualificationPct?: number | null;
  },
  score: ScoreBreakdown,
  _messages: Message[],
  agentTask?: AgentTaskLike | null
): HandoffPacket {
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;

  const confirmedFacts = buildConfirmedFacts(lead);

  const missingFacts = Array.isArray(lead.missingFields) && lead.missingFields.length > 0
    ? lead.missingFields
    : score.missingFields;

  const pendingLeadQuestions = Array.isArray(meta.pendingHumanQuestions)
    ? (meta.pendingHumanQuestions as string[])
    : [];

  const commitmentDetail = agentTask?.commitmentDetail
    ?? (typeof meta.commitmentDetail === "string" ? meta.commitmentDetail : null);

  const promisedNextStep = commitmentDetail
    ?? (typeof meta.promisedNextStep === "string" ? meta.promisedNextStep : null);

  const rawDeadline = agentTask?.deadline ?? null;
  const deadline: string | null = rawDeadline
    ? (typeof rawDeadline === "string" ? rawDeadline : (rawDeadline as Date).toISOString())
    : null;

  const riskLevel = (lead.riskLevel as RiskLevel | null | undefined) ?? null;
  const riskFlags = buildRiskFlags(score, lead);
  const urgencyLevel = computeUrgency(score, riskLevel, missingFacts);

  const qualificationPct: number = lead.qualificationPct
    ?? (() => {
        const gates = score.hardGates;
        const keys = Object.keys(gates);
        if (keys.length === 0) return 0;
        const passed = keys.filter((k) => gates[k]).length;
        return Math.round((passed / keys.length) * 100);
      })();

  const suggestedOpener = buildSuggestedOpener(lead, score, commitmentDetail);
  const recommendedTask = deriveRecommendedTask(score, agentTask, riskLevel);

  return {
    leadId: lead.id,
    leadName: lead.name ?? "Unknown",
    leadPhone: lead.phone,

    ownershipState: (lead.ownershipState as HandoffPacket["ownershipState"]) ?? "ai_owned",
    conversationState: lead.conversationState ?? "ai_conversing",
    ownershipChangedAt: typeof lead.ownershipChangedAt === "string" ? lead.ownershipChangedAt : null,

    assignedAgentId: lead.assignedAgentId ?? null,
    assignedAgentName: lead.assignedAgentName
      ?? ((lead as unknown as Record<string, unknown>).assignedToName as string | null)
      ?? null,

    score,
    qualificationPct,
    urgencyLevel,

    nbaAction: (lead.nbaAction as NbaAction | null | undefined) ?? null,
    nbaReason: lead.nbaReason ?? null,
    nbaComputedAt: lead.nbaComputedAt ?? null,
    riskLevel,
    riskFlags,

    confirmedFacts,
    missingFacts,
    pendingLeadQuestions,

    promisedNextStep,
    commitmentDetail,
    deadline,
    recommendedTask,

    suggestedOpener,

    aiSummary: lead.aiSummary ?? null,
    qualificationSummary: lead.qualificationSummary ?? null,
  };
}

// ---------------------------------------------------------------------------
// Async builder with LLM-generated opener
// ---------------------------------------------------------------------------

type HandoffPacketLeadParam = Lead & {
  metadata?: Record<string, unknown>;
  propertyInterest?: string;
  conversationState?: string;
  ownershipChangedAt?: string | Date | null;
  assignedAgentName?: string | null;
  qualificationSummary?: string[] | null;
  nbaAction?: string | null;
  nbaReason?: string | null;
  nbaComputedAt?: string | null;
  missingFields?: string[] | null;
  riskLevel?: string | null;
  qualificationPct?: number | null;
};

export async function buildHandoffPacketWithAiOpener(
  lead: HandoffPacketLeadParam,
  score: ScoreBreakdown,
  messages: Message[],
  agentTask?: AgentTaskLike | null,
  brokerageConfig?: BrokerageAiConfig
): Promise<HandoffPacket> {
  const packet = buildHandoffPacket(lead, score, messages, agentTask);

  try {
    const { generateSuggestedOpener } = await import("@/lib/llm");
    const meta = (lead.metadata ?? {}) as Record<string, unknown>;
    const area = lead.area ?? (meta.area as string | undefined) ?? null;
    const commitmentDetail = agentTask?.commitmentDetail
      ?? (typeof meta.commitmentDetail === "string" ? meta.commitmentDetail : null);

    const recentMessages = messages.slice(-6).map((m) => ({
      direction: m.direction as "inbound" | "outbound",
      body: m.body,
    }));

    const aiOpener = await generateSuggestedOpener({
      leadName: lead.name ?? "there",
      intentType: score.intentType ?? null,
      area,
      timeline: lead.timeline ?? null,
      budget: lead.budget ?? null,
      commitmentDetail,
      confirmedFacts: packet.confirmedFacts,
      recentMessages,
      brokerageConfig,
    });

    return { ...packet, suggestedOpener: aiOpener };
  } catch {
    return packet;
  }
}

// ---------------------------------------------------------------------------
// Email / SMS formatters
// ---------------------------------------------------------------------------

export function handoffPacketToEmailSection(packet: HandoffPacket): string {
  const rows: string[] = [];

  if (packet.confirmedFacts.length > 0) {
    rows.push(`<p style="margin: 0 0 8px; font-size: 12px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">Lead details</p>`);
    for (const fact of packet.confirmedFacts) {
      rows.push(`<p style="margin: 0 0 4px; font-size: 13px; color: #1e293b;"><strong>${fact.label}:</strong> ${fact.value}</p>`);
    }
  }

  if (packet.missingFacts.length > 0) {
    rows.push(`<p style="margin: 12px 0 8px; font-size: 12px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">To confirm</p>`);
    rows.push(`<p style="margin: 0; font-size: 13px; color: #94a3b8;">${packet.missingFacts.join(", ")}</p>`);
  }

  if (packet.pendingLeadQuestions.length > 0) {
    rows.push(`<p style="margin: 12px 0 8px; font-size: 12px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">Open questions</p>`);
    for (const q of packet.pendingLeadQuestions) {
      rows.push(`<p style="margin: 0 0 4px; font-size: 13px; color: #334155;">• ${q}</p>`);
    }
  }

  if (packet.promisedNextStep) {
    rows.push(`<p style="margin: 12px 0 8px; font-size: 12px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">Agreed follow-up</p>`);
    rows.push(`<p style="margin: 0; font-size: 13px; color: #1e293b;">${packet.promisedNextStep}</p>`);
  }

  if (packet.deadline) {
    const deadlineStr = (() => {
      try { return new Date(packet.deadline).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }); }
      catch { return packet.deadline; }
    })();
    rows.push(`<p style="margin: 4px 0 0; font-size: 12px; color: #64748b; font-weight: 600;">Confirm by: ${deadlineStr}</p>`);
  }

  if (packet.recommendedTask) {
    rows.push(`<p style="margin: 12px 0 8px; font-size: 12px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">Next step</p>`);
    rows.push(`<p style="margin: 0; font-size: 13px; color: #334155; font-weight: 500;">${packet.recommendedTask}</p>`);
  }

  if (packet.suggestedOpener) {
    rows.push(`<p style="margin: 12px 0 8px; font-size: 12px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">Suggested first message</p>`);
    rows.push(`<p style="margin: 0; font-size: 13px; color: #334155; font-style: italic;">&ldquo;${packet.suggestedOpener}&rdquo;</p>`);
  }

  if (rows.length === 0) return "";

  return `<div style="background: #f0fdf4; border-left: 3px solid #16a34a; padding: 16px 20px; margin-bottom: 20px;">${rows.join("")}</div>`;
}

export function handoffPacketToSmsSection(packet: HandoffPacket): string {
  const lines: string[] = [];

  if (packet.confirmedFacts.length > 0) {
    lines.push("What we know:");
    for (const fact of packet.confirmedFacts) {
      lines.push(`  ${fact.label}: ${fact.value}`);
    }
  }

  if (packet.missingFacts.length > 0) {
    lines.push(`Still needed: ${packet.missingFacts.join(", ")}`);
  }

  if (packet.promisedNextStep) {
    lines.push(`Promised: ${packet.promisedNextStep}`);
  }

  if (packet.deadline) {
    const deadlineStr = (() => {
      try { return new Date(packet.deadline).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" }); }
      catch { return packet.deadline; }
    })();
    lines.push(`Deadline: ${deadlineStr}`);
  }

  if (packet.recommendedTask) {
    lines.push(`Action: ${packet.recommendedTask}`);
  }

  if (packet.suggestedOpener) {
    lines.push(`Opener: "${packet.suggestedOpener}"`);
  }

  return lines.join("\n");
}
