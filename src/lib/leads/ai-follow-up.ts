/**
 * Shared "AI follow-up" action — Task #170.
 *
 * Single server-side entry point that, given a lead, decides what the AI
 * should do next based on the lead's canonical state and ownership, and
 * either sends a contextual SMS or returns a specific structured reason
 * the message couldn't be sent. Used by:
 *  - Lead detail page (desktop) primary CTA
 *  - Mobile lead drawer "Send follow-up" CTA
 *  - Rescue page single-lead "Re-engage" button
 *
 * The behavior is identical across surfaces so the same canonical state
 * always produces the same outcome.
 */

import { eq, desc } from "drizzle-orm";
import type { InferSelectModel } from "drizzle-orm";
import { db } from "@/lib/db";
import { leads, messages, brokerages, users } from "@/lib/db/schema";
import {
  getBrokerageById,
  insertMessage,
  updateLead,
  getAgentsForBrokerage,
} from "@/lib/db/queries";
import { sendSms } from "@/lib/sms";
import { notifyAgent } from "@/lib/agentNotify";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { generateReplyAndExtract } from "@/lib/llm";
import { getCanonicalLeadState } from "@/lib/leads/canonical-state";
import { projectedLeadValue } from "@/lib/rescue/value";

type LeadRow = InferSelectModel<typeof leads>;
type BrokerageRow = InferSelectModel<typeof brokerages>;
type AgentRow = InferSelectModel<typeof users>;
type MessageRow = InferSelectModel<typeof messages>;

export interface AiFollowUpResult {
  /** True if an SMS actually went out. */
  sent: boolean;
  /** Lead id, echoed for convenience. */
  leadId: string;
  /** First ~160 chars of the message that went out (for toast preview). */
  messagePreview?: string;
  /** Specific human-readable reason the message did not go out. */
  reason?: string;
  /** Stable machine code so the client can branch UI on the kind of failure. */
  reasonCode?:
    | "opted_out"
    | "no_consent"
    | "no_twilio_number"
    | "messaging_paused"
    | "gate_blocked"
    | "agent_owns"
    | "lead_closed"
    | "llm_failed"
    | "send_failed"
    | "internal_error";
  /** What kind of follow-up was attempted, used for UI copy / timeline. */
  intent?: AiFollowUpIntent;
  /** Projected pipeline $ value (for rescue). */
  projectedValue?: number;
}

export type AiFollowUpIntent =
  | "first_contact"
  | "next_qualifying_question"
  | "commitment_nudge"
  | "agent_ping"
  | "re_engage"
  | "review";

/**
 * Map an explicit intent to the prompt hint that should drive LLM framing.
 * Used when the caller forces an intent (e.g. Rescue's `re_engage`) so the
 * generated message actually matches the requested action instead of being
 * framed by whatever the canonical state happens to be.
 */
function promptHintForIntent(intent: AiFollowUpIntent): string {
  switch (intent) {
    case "commitment_nudge":
      return "IMPORTANT: This lead has been offered follow-up times but hasn't picked one yet. Send a short, friendly nudge asking which of the previously offered times works best, or offer one or two new specific times. Do not re-qualify; keep it focused on locking in a slot.";
    case "next_qualifying_question":
      return "IMPORTANT: This is a qualifying conversation. Ask the single most useful next question to fill the missing details (timeline, budget/financing, location, motivation, follow-up window). Keep it to one question, conversational, no pressure.";
    case "review":
      return "IMPORTANT: This lead was flagged for human review. Send a brief, neutral check-in that does not promise anything specific and keeps the door open.";
    case "first_contact":
      return "IMPORTANT: This is the first outreach for a brand-new lead. Introduce yourself briefly, reference the source of the inquiry if known, and ask one easy opening question.";
    case "agent_ping":
      // Caller short-circuits before generating, but keep a hint for safety.
      return "IMPORTANT: An agent owns this lead. Do not text the lead — this should never reach the LLM.";
    case "re_engage":
    default:
      return "IMPORTANT: This is a re-engagement message for a lead who has gone quiet. Keep it short, friendly, low-pressure. Reference any context you know about their interests.";
  }
}

/**
 * Decide what kind of AI follow-up to attempt based on the lead's
 * canonical state and ownership. Mirrors the labels surfaced by
 * `buildCommandSummary` so the action and the displayed CTA stay aligned.
 */
function decideIntent(lead: LeadRow): {
  intent: AiFollowUpIntent;
  promptHint: string;
} {
  const state = getCanonicalLeadState({
    status: lead.status,
    conversationState: lead.conversationState,
    ownershipState: lead.ownershipState,
    assignedAgentId: lead.assignedAgentId,
    optedOut: lead.optedOut,
    consentStatus: lead.consentStatus,
    nbaAction: lead.nbaAction,
    metadata: (lead.metadata ?? null) as Record<string, unknown> | null,
  });

  switch (state) {
    case "AWAITING_COMMITMENT":
      return {
        intent: "commitment_nudge",
        promptHint:
          "IMPORTANT: This lead has been offered follow-up times but hasn't picked one yet. Send a short, friendly nudge asking which of the previously offered times works best, or offer one or two new specific times. Do not re-qualify; keep it focused on locking in a slot.",
      };
    case "QUALIFYING":
    case "AI_CONTACTING":
      return {
        intent: "next_qualifying_question",
        promptHint:
          "IMPORTANT: This is a qualifying conversation. Ask the single most useful next question to fill the missing details (timeline, budget/financing, location, motivation, follow-up window). Keep it to one question, conversational, no pressure.",
      };
    case "QUALIFIED":
      return {
        intent: "commitment_nudge",
        promptHint:
          "IMPORTANT: This lead is qualified but has not committed to a follow-up time yet. Propose one or two specific times for a short call.",
      };
    case "AGENT_WORKING":
    case "COMMITTED_ASSIGNED":
      // Handled separately by caller — we don't text the lead when the agent owns it.
      return {
        intent: "agent_ping",
        promptHint: "",
      };
    case "HUMAN_REVIEW":
      return {
        intent: "review",
        promptHint:
          "IMPORTANT: This lead was flagged for human review. Send a brief, neutral check-in that does not promise anything specific and keeps the door open.",
      };
    case "STALE":
    case "NEW":
    default:
      return {
        intent: "re_engage",
        promptHint:
          "IMPORTANT: This is a re-engagement message for a lead who has gone quiet. Keep it short, friendly, low-pressure. Reference any context you know about their interests.",
      };
  }
}

export interface RunAiFollowUpOptions {
  /** Optional explicit intent override (e.g. rescue with a chosen playbook). */
  intent?: AiFollowUpIntent;
  /** Optional extra prompt hint appended to the system prompt. */
  extraPromptHint?: string;
  /** Optional fallback message if the LLM fails. */
  fallback?: (firstName: string) => string;
  /** Tag this send with a rescue campaign run id. */
  campaignRunId?: string | null;
  /** Mark the lead as `rescue_sent` after sending (used by Rescue tab). */
  markRescueSent?: boolean;
  /** Optional rescue source label (e.g. playbook id). */
  rescueSource?: string | null;
}

/**
 * Core executor — given a fetched lead + its brokerage, send the right
 * AI follow-up SMS, or return a structured reason it couldn't.
 */
export async function runAiFollowUp(
  lead: LeadRow,
  brokerage: BrokerageRow,
  opts: RunAiFollowUpOptions = {},
): Promise<AiFollowUpResult> {
  const decision = decideIntent(lead);
  const intent = opts.intent ?? decision.intent;
  // When the caller forces an intent, build the prompt hint from THAT intent
  // — not from the canonical state — so the generated message matches the
  // requested action (e.g. Rescue forcing re_engage on a non-stale lead).
  const baseHint = opts.intent ? promptHintForIntent(opts.intent) : decision.promptHint;

  // ── Eligibility gates ────────────────────────────────────────────────
  // `agent_ping` is an internal escalation that texts the assigned AGENT,
  // not the lead — so lead-side gates (optedOut / consentedAt / Twilio
  // brokerage config / outbound compliance gate) intentionally do NOT apply
  // here. Closed-lead and assigned-agent checks are handled inline below.
  if (intent === "agent_ping") {
    const closedStatuses = new Set(["dead", "lost", "closed", "converted"]);
    if (closedStatuses.has((lead.status ?? "").toLowerCase())) {
      return {
        sent: false,
        leadId: lead.id,
        reason: "Lead is closed — no follow-up sent.",
        reasonCode: "lead_closed",
        intent,
      };
    }
    if (!lead.assignedAgentId) {
      return {
        sent: false,
        leadId: lead.id,
        reason: "No agent is assigned yet — assign one first to nudge them.",
        reasonCode: "agent_owns",
        intent,
      };
    }
    const agents = await getAgentsForBrokerage(brokerage.id);
    const agent = agents.find((a: AgentRow) => a.id === lead.assignedAgentId);
    if (!agent || !agent.phone || !agent.phone.trim()) {
      return {
        sent: false,
        leadId: lead.id,
        reason: "Assigned agent has no phone on file — can't send a nudge.",
        reasonCode: "agent_owns",
        intent,
      };
    }
    const queued = await notifyAgent(
      {
        id: agent.id,
        phone: agent.phone,
      },
      {
        id: lead.id,
        name: lead.name,
        intent: typeof (lead.metadata as Record<string, unknown> | null)?.intent === "string"
          ? ((lead.metadata as Record<string, unknown>).intent as string)
          : null,
        area: lead.propertyInterest ?? null,
        timeline: lead.timeline ?? null,
        budget: lead.budget ?? null,
        aiSummary: lead.aiSummary ?? null,
      },
    );
    if (!queued) {
      return {
        sent: false,
        leadId: lead.id,
        reason: "Couldn't reach the assigned agent — please retry or check their alert settings.",
        reasonCode: "send_failed",
        intent,
      };
    }
    // Emit a timeline event so activity feeds reflect the escalation.
    try {
      const { recordLeadEvent } = await import("@/lib/events/lead-events");
      await recordLeadEvent({
        leadId: lead.id,
        brokerageId: brokerage.id,
        type: "agent.notified",
        actor: "system",
        metadata: {
          agentId: agent.id,
          agentName: agent.name ?? null,
          source: "ai_follow_up",
        },
      });
    } catch (err) {
      console.warn("[ai-follow-up] agent_ping event log failed:", err);
    }
    return {
      sent: true,
      leadId: lead.id,
      messagePreview: `Nudged ${agent.name ?? "the assigned agent"} to follow up.`,
      intent,
    };
  }

  if (lead.optedOut) {
    return {
      sent: false,
      leadId: lead.id,
      reason: "Lead opted out — outbound messaging is paused.",
      reasonCode: "opted_out",
      intent,
    };
  }

  if (!lead.consentedAt) {
    return {
      sent: false,
      leadId: lead.id,
      reason: "No texting consent recorded for this lead.",
      reasonCode: "no_consent",
      intent,
    };
  }

  const closedStatuses = new Set(["dead", "lost", "closed", "converted"]);
  if (closedStatuses.has((lead.status ?? "").toLowerCase())) {
    return {
      sent: false,
      leadId: lead.id,
      reason: "Lead is closed — no follow-up sent.",
      reasonCode: "lead_closed",
      intent,
    };
  }

  const brokerageRecord = await getBrokerageById(brokerage.id);
  if (!brokerageRecord?.twilioFromNumber && !brokerageRecord?.twilioMessagingServiceSid) {
    return {
      sent: false,
      leadId: lead.id,
      reason: "No texting number is configured for this brokerage.",
      reasonCode: "no_twilio_number",
      intent,
    };
  }

  if (brokerageRecord.messagingPaused) {
    return {
      sent: false,
      leadId: lead.id,
      reason: "Outbound messaging is paused for this brokerage.",
      reasonCode: "messaging_paused",
      intent,
    };
  }

  // ── Build LLM context ────────────────────────────────────────────────
  const agents = await getAgentsForBrokerage(brokerage.id);
  const activeAgentNames = agents
    .filter((a: AgentRow) => a.isActive && a.role !== "owner" && !!a.name)
    .map((a: AgentRow) => a.name!.split(" ")[0]);

  const leadMessages = await db
    .select()
    .from(messages)
    .where(eq(messages.leadId, lead.id))
    .orderBy(desc(messages.createdAt))
    .limit(10);

  const typedMessages = leadMessages.map((m: MessageRow) => ({
    id: m.id,
    direction: m.direction as "inbound" | "outbound",
    body: m.body,
    createdAt: m.createdAt?.toISOString() ?? new Date().toISOString(),
    leadId: m.leadId,
    from: m.fromNumber ?? undefined,
    to: m.toNumber ?? undefined,
  }));

  const leadMeta = (lead.metadata ?? {}) as Record<string, unknown>;
  const promptHint = `\n\n${baseHint}${opts.extraPromptHint ? `\n\n${opts.extraPromptHint}` : ""}`;

  // ── Generate the message ─────────────────────────────────────────────
  let replyText: string;
  try {
    const llmResult = await generateReplyAndExtract({
      lead: {
        id: lead.id,
        name: lead.name ?? "Unknown",
        phone: lead.phone,
        email: lead.email ?? "",
        status: lead.status,
        source: lead.source ?? "sms",
        intent: typeof leadMeta.intent === "string" ? leadMeta.intent : undefined,
        area: lead.propertyInterest ?? undefined,
        budget: lead.budget ?? undefined,
        timeline: lead.timeline ?? undefined,
      },
      messages: typedMessages.reverse(),
      brokerageConfig: {
        name: brokerageRecord.name,
        aiProvider: brokerageRecord.aiProvider,
        aiModel: brokerageRecord.aiModel,
        aiSystemPrompt: brokerageRecord.aiSystemPrompt
          ? `${brokerageRecord.aiSystemPrompt}${promptHint}`
          : `You are a friendly real estate assistant.${promptHint}`,
        qualificationPrompt: brokerageRecord.qualificationPrompt,
        market: brokerageRecord.marketArea,
        cta: brokerageRecord.cta,
        businessHours: brokerageRecord.businessHours,
        specialties: brokerageRecord.specialties,
        timezone: brokerageRecord.timezone,
        agentNames: activeAgentNames,
        conversationStyle:
          ((brokerageRecord as { conversationStyle?: string | null }).conversationStyle) ??
          "conversational",
      },
    });
    replyText = llmResult.replyText?.trim() ?? "";
    if (!replyText) throw new Error("Empty reply from LLM");
  } catch (llmErr) {
    console.warn("[ai-follow-up] LLM failed, using fallback:", llmErr);
    const firstName = lead.name ? lead.name.split(" ")[0] : "";
    if (opts.fallback) {
      replyText = opts.fallback(firstName);
    } else {
      replyText = firstName
        ? `Hi ${firstName}, just checking in — are you still thinking about your real estate plans? Happy to help whenever you're ready.`
        : `Hi! Just checking in — are you still thinking about your real estate plans? Happy to help whenever you're ready.`;
    }
  }

  // ── Compliance gate ──────────────────────────────────────────────────
  const gate = await canSendOutbound({
    leadId: lead.id,
    brokerageId: brokerage.id,
    sendingNumber: brokerageRecord.twilioFromNumber ?? null,
  });
  if (!gate.allowed) {
    console.warn(`[ai-follow-up] gate_drop reason=${gate.reason} brokerageId=${brokerage.id} leadId=${lead.id}`);
    return {
      sent: false,
      leadId: lead.id,
      reason: humanizeGateReason(gate.reason),
      reasonCode: "gate_blocked",
      intent,
    };
  }

  // ── Send + persist ───────────────────────────────────────────────────
  let smsResult: { sid?: string; body?: string } | null = null;
  try {
    smsResult = await sendSms({
      to: lead.phone,
      from: brokerageRecord.twilioFromNumber ?? undefined,
      messagingServiceSid: brokerageRecord.twilioMessagingServiceSid ?? undefined,
      body: replyText,
      leadId: lead.id,
    });
  } catch (sendErr) {
    console.error("[ai-follow-up] sendSms failed:", sendErr);
    return {
      sent: false,
      leadId: lead.id,
      reason: "The text provider rejected the send. Please retry or check your texting setup.",
      reasonCode: "send_failed",
      intent,
    };
  }

  // sendSms returns null on a non-throwing refusal (Twilio not configured,
  // opt-out backstop, missing from/messagingService, test-lead guard). Never
  // record this as a successful send — surface a specific reason instead.
  if (!smsResult) {
    return {
      sent: false,
      leadId: lead.id,
      reason:
        "The message couldn't be sent. Check that texting is configured and the lead hasn't opted out.",
      reasonCode: "send_failed",
      intent,
    };
  }

  await insertMessage({
    leadId: lead.id,
    brokerageId: brokerage.id,
    direction: "outbound",
    body: smsResult?.body ?? replyText,
    fromNumber: brokerageRecord.twilioFromNumber ?? undefined,
    toNumber: lead.phone,
    twilioSid: smsResult?.sid,
    isAiGenerated: true,
  });

  const sentAt = new Date();
  const updateFields: Record<string, unknown> = {
    lastContactAt: sentAt,
    status: lead.status === "new" ? "contacted" : lead.status,
  };

  if (opts.markRescueSent) {
    const updatedMetadata = {
      ...leadMeta,
      lastRescueCampaign: {
        playbook: opts.rescueSource ?? null,
        sentAt: sentAt.toISOString(),
        runId: opts.campaignRunId ?? null,
      },
    };
    Object.assign(updateFields, {
      rescueStatus: "rescue_sent",
      rescueSentAt: sentAt,
      rescueSource: opts.rescueSource ?? "manual",
      metadata: updatedMetadata,
    });
  }

  await updateLead(lead.id, updateFields as Parameters<typeof updateLead>[1]);

  return {
    sent: true,
    leadId: lead.id,
    messagePreview: previewOf(replyText),
    intent,
    projectedValue: projectedLeadValue(lead.budget),
  };
}

function previewOf(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 140) return trimmed;
  return `${trimmed.slice(0, 137)}…`;
}

function humanizeGateReason(reason: string | null | undefined): string {
  if (!reason) return "Outbound was blocked by the compliance gate.";
  const r = reason.toLowerCase();
  if (r.includes("opt")) return "Lead opted out — outbound messaging is paused.";
  if (r.includes("consent")) return "No texting consent recorded for this lead.";
  if (r.includes("quiet") || r.includes("hours")) return "Outside the lead's quiet hours — try again later.";
  if (r.includes("frequency") || r.includes("rate")) return "Daily message limit reached for this lead.";
  if (r.includes("number") || r.includes("twilio")) return "No texting number is configured for this brokerage.";
  if (r.includes("paused")) return "Outbound messaging is paused for this brokerage.";
  return `Outbound blocked: ${reason}`;
}
