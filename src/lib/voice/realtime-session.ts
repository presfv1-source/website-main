/**
 * OpenAI Realtime voice — session config + DB-wired tool context.
 *
 * `buildRealtimeInstructions` reuses the SAME voice rules the shared brain
 * applies on Retell calls (`VOICE_SYSTEM_PROMPT_OVERLAY`), plus hard
 * tool-gating rules so the realtime model cannot offer callbacks or record
 * commitments without going through the orchestrator's gates.
 *
 * Model id is env-driven so brand-new releases (e.g. the July 2026 preview
 * models) can be adopted without a code change:
 *   OPENAI_REALTIME_ENABLED=true
 *   OPENAI_REALTIME_MODEL=gpt-realtime-2.1        (or the preview id)
 *   OPENAI_REALTIME_WEBHOOK_SECRET=<shared secret>
 */

import { db } from "@/lib/db";
import { brokerages, leads } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { VOICE_SYSTEM_PROMPT_OVERLAY } from "@/lib/conversation-engine";
import type { BrokerageAiConfig } from "@/lib/llm";
import {
  getVoiceToolDefinitions,
  type VoiceLeadSnapshot,
  type VoiceToolContext,
} from "./realtime-tools";

export function realtimeEnabled(): boolean {
  return process.env.OPENAI_REALTIME_ENABLED === "true";
}

export function realtimeModel(): string {
  return process.env.OPENAI_REALTIME_MODEL?.trim() || "gpt-realtime-2.1";
}

export function realtimeWebhookSecret(): string {
  return process.env.OPENAI_REALTIME_WEBHOOK_SECRET ?? "";
}

const TOOL_GATING_RULES = `

TOOL RULES (non-negotiable — the orchestrator, not you, owns lead state):
- When the lead states a qualification fact, call record_lead_fact immediately.
- BEFORE offering any callback, appointment, or agent follow-up, call offer_callback_window. If it returns allowed=false, do NOT offer — keep the conversation going and gather the missing facts it lists.
- When the lead agrees to a specific time, call record_commitment with the exact detail. If it errors, do not pretend the booking happened.
- For complaints, legal/refund topics, or a request for a human, call request_human_handoff and let the lead know someone from the team will follow up.
- Never invent availability, pricing, or listing facts. If you do not know, say the agent will confirm.`;

export function buildRealtimeInstructions(
  config: BrokerageAiConfig,
  leadName?: string | null,
  contextBlock?: string | null,
): string {
  const parts: string[] = [];
  if (config.aiSystemPrompt?.trim()) parts.push(config.aiSystemPrompt.trim());
  parts.push(
    `You are the AI assistant for ${config.name ?? "the brokerage"}, speaking with ${leadName?.trim() || "a new lead"} on a live phone call.`,
  );
  if (config.qualificationPrompt?.trim()) parts.push(config.qualificationPrompt.trim());
  if (config.conversationStyle?.trim()) parts.push(`Conversation style: ${config.conversationStyle.trim()}.`);
  if (config.market?.trim()) parts.push(`Market area: ${config.market.trim()}.`);
  // Cross-channel memory: what the lead already told us over SMS/prior
  // calls, so the voice agent never re-asks known facts.
  if (contextBlock?.trim()) parts.push(contextBlock.trim());
  parts.push(VOICE_SYSTEM_PROMPT_OVERLAY.trim());
  parts.push(TOOL_GATING_RULES.trim());
  return parts.join("\n\n");
}

/**
 * Payload for accepting an incoming SIP call / opening a realtime session.
 * Shape follows the Realtime API session object; verify field names against
 * the current API reference when the access grant lands (the July preview
 * may differ slightly).
 */
export function buildRealtimeSessionConfig(
  config: BrokerageAiConfig,
  leadName?: string | null,
  contextBlock?: string | null,
) {
  return {
    type: "realtime" as const,
    model: realtimeModel(),
    instructions: buildRealtimeInstructions(config, leadName, contextBlock),
    tools: getVoiceToolDefinitions(),
    audio: {
      // Lead-side speech transcription so every call turn lands in the lead
      // chat thread as a real message (verify field name against the current
      // API reference — GA shape).
      input: { transcription: { model: "whisper-1" } },
      output: { voice: process.env.OPENAI_REALTIME_VOICE?.trim() || "marin" },
    },
  };
}

/** DB-wired tool context for a live call. */
export function createVoiceToolContext(leadId: string): VoiceToolContext {
  const getLead = async (): Promise<VoiceLeadSnapshot> => {
    const [row] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
    if (!row) throw new Error(`Lead ${leadId} not found`);
    return { ...row, id: row.id, brokerageId: row.brokerageId } as unknown as VoiceLeadSnapshot;
  };

  const mergeMetadata = async (patch: Record<string, unknown>) => {
    const [row] = await db
      .select({ metadata: leads.metadata })
      .from(leads)
      .where(eq(leads.id, leadId))
      .limit(1);
    const metadata = { ...(row?.metadata ?? {}), ...patch };
    await db.update(leads).set({ metadata, updatedAt: new Date() }).where(eq(leads.id, leadId));
  };

  return {
    getLead,
    saveLeadFacts: async (facts) => {
      await mergeMetadata(facts);
    },
    recordCommitment: async (detail) => {
      // metadata.committedAt is what the canonical state machine keys on
      // (looksCommitted), so this moves the lead into the committed lane the
      // dashboard/queue already understand.
      // TODO(realtime-spike): after the spike, run the full post-commitment
      // flow (confirmation SMS, agent handoff, calendar) — see how
      // retell-llm-ws.ts wires runPostQualificationDownstream & the
      // commitment engine.
      await mergeMetadata({
        committedAt: new Date().toISOString(),
        commitmentDetail: detail,
        commitmentSource: "voice_realtime",
      });
    },
    markHumanReview: async (reason) => {
      await mergeMetadata({ humanReviewRequired: true });
      await db
        .update(leads)
        .set({ status: "human_review", needsActionReason: reason, updatedAt: new Date() })
        .where(eq(leads.id, leadId));
    },
    getBusinessWindow: async () => {
      const lead = await getLead();
      const [brokerage] = await db
        .select({
          messagingHoursStart: brokerages.messagingHoursStart,
          messagingHoursEnd: brokerages.messagingHoursEnd,
          timezone: brokerages.timezone,
        })
        .from(brokerages)
        .where(eq(brokerages.id, lead.brokerageId))
        .limit(1);
      return {
        startHour: brokerage?.messagingHoursStart ?? 8,
        endHour: brokerage?.messagingHoursEnd ?? 20,
        timezone: brokerage?.timezone ?? "America/Chicago",
      };
    },
  };
}
