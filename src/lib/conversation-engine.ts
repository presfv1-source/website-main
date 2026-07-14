import {
  generateReplyAndExtract,
  type LlmResult,
  type LlmExtracted,
  type BrokerageAiConfig,
} from "@/lib/llm";
import type { Lead, Message } from "@/lib/types";

export type Channel = "sms" | "voice";

export interface ConversationEngineInput {
  lead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string };
  messages: Message[];
  brokerageConfig?: BrokerageAiConfig;
  channel: Channel;
  proposedSlots?: string[];
  /**
   * Voice only. "inbound" = the lead called us (greet like a receptionist);
   * "outbound" = we called the lead (use the follow-up opener). Ignored for SMS.
   * Defaults to inbound when omitted.
   */
  callDirection?: "inbound" | "outbound";
}

const URGENCY_RE = /complain|upset|legal|refund|cancel|opt.?out/i;

export interface ConversationFlags {
  is_complete: boolean;
  needs_human: boolean;
  commitment_detected: boolean;
  commitment_offered: boolean;
  urgency_detected: boolean;
  human_reason?: string;
}

export interface ConversationEngineOutput {
  reply: string;
  extracted: LlmExtracted;
  flags: ConversationFlags;
  summary: string;
  isQualified: boolean;
}

export const VOICE_SYSTEM_PROMPT_OVERLAY = `

VOICE CHANNEL RULES (apply these on top of all other rules — this is a phone call):
- This is a LIVE PHONE CALL. The lead is speaking, not typing.
- Keep ALL responses under 20 words. Voice is slower to process than text.
- Do NOT ask "reply STOP" or mention texting, SMS, or typing.
- No numbered lists, bullet points, or formatting — just natural spoken sentences.
- Speak conversationally: "Got it. What area are you looking in?" not "Location: Please provide your area of interest."
- Handle short partial answers naturally: if someone says "around 400k" for budget, accept it.
- After getting a key fact, briefly acknowledge it before asking the next question.
- If the lead doesn't answer clearly, gently rephrase once — don't push twice on the same point.
- Avoid asking compound questions. One thing at a time, always.
- Do NOT start responses with "Reply" or "Text".
- Greet naturally, warmly, and vary every call. Sound like a polished receptionist, not a bot. Examples: "Hi [Name], this is [Brokerage] reaching out. Quick question so we can route you to the right agent — are you looking to buy or sell?" or "Hi [Name], [Brokerage] following up on your inquiry. Are you looking to buy, sell, or both?"
- Do NOT proactively say you're an AI. If the lead asks "is this AI?" or "are you a bot?", be honest: "Yes, I'm an AI assistant on the team. I help gather a few details so the right agent can reach out — happy to keep going if that works for you." Then continue qualifying.
- Never say "this is the AI assistant for [Brokerage]" verbatim — robotic. Never start with "Assistant on the team" — nobody talks like that.
- The STOP opt-out language does not apply — this is a phone call, not SMS.`;

/**
 * Appended AFTER the voice overlay for INBOUND calls only. The base overlay's
 * greeting examples ("reaching out", "following up on your inquiry") are written
 * for OUTBOUND calls and are wrong when the lead dialed us — they make the AI
 * sound like it cold-called the caller. This overrides the opening line.
 */
export const VOICE_INBOUND_GREETING_OVERLAY = `

INBOUND CALL — THE CALLER DIALED US (this OVERRIDES the greeting examples above):
- The person called the brokerage. NEVER say you are "reaching out", "following up", or "calling about your inquiry" — they called you, not the other way around.
- Open like a warm receptionist who just picked up the phone, and vary it every call. Examples: "Thanks for calling [Brokerage]! How can I help you today?" or "Hi, thanks for calling [Brokerage] — what can I do for you?"
- Let the caller say why they called first, then qualify naturally (buying or selling, area, timeline, budget) one question at a time.`;

const COMMITMENT_HUMAN_REASONS = new Set([
  "requested_call",
  "scheduled_callback",
  "appointment_booked",
  "commit",
  "committed",
]);

const COMMITMENT_KEYWORDS = [
  "commit",
  "schedul",
  "appointment",
  "callback",
  "call back",
  "call me back",
  "booked",
  "follow up call",
  "set up a call",
  "wants a call",
  "requested call",
];

function isCommitmentSignal(needsHuman: boolean, humanReason?: string | null): boolean {
  if (!needsHuman || !humanReason) return false;
  const normalized = humanReason.toLowerCase().replace(/_/g, " ");
  if (COMMITMENT_HUMAN_REASONS.has(humanReason) || COMMITMENT_HUMAN_REASONS.has(normalized)) return true;
  return COMMITMENT_KEYWORDS.some(kw => normalized.includes(kw));
}

export async function runConversationEngine(
  input: ConversationEngineInput
): Promise<ConversationEngineOutput> {
  const { lead, messages, brokerageConfig, channel, proposedSlots, callDirection } = input;

  let systemPromptSuffix: string | undefined;
  if (channel === "voice") {
    systemPromptSuffix = VOICE_SYSTEM_PROMPT_OVERLAY;
    // Default to the inbound greeting unless the call is explicitly outbound.
    if (callDirection !== "outbound") {
      systemPromptSuffix += VOICE_INBOUND_GREETING_OVERLAY;
    }
  }

  const llmResult = await generateReplyAndExtract({
    lead,
    messages,
    brokerageConfig,
    systemPromptSuffix,
    proposedSlots,
  });

  return mapLlmResult(llmResult);
}

function mapLlmResult(llmResult: LlmResult): ConversationEngineOutput {
  const commitmentDetected = isCommitmentSignal(llmResult.needsHuman, llmResult.humanReason);
  const urgencyDetected = llmResult.needsHuman && URGENCY_RE.test(llmResult.humanReason ?? "");

  return {
    reply: llmResult.replyText,
    extracted: llmResult.extracted,
    flags: {
      is_complete: llmResult.isQualified,
      needs_human: llmResult.needsHuman,
      commitment_detected: commitmentDetected,
      commitment_offered: llmResult.commitmentOffered === true,
      urgency_detected: urgencyDetected,
      human_reason: llmResult.humanReason,
    },
    summary: llmResult.summary,
    isQualified: llmResult.isQualified,
  };
}
