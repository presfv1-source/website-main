/**
 * OpenAI Realtime SIP call handling — EXPERIMENTAL (test number only).
 *
 * Flow: Twilio Elastic SIP trunk → OpenAI SIP connector → webhook
 * `realtime.call.incoming` (see /api/voice/openai) → this module accepts the
 * call with the orchestrator-gated session config, then services the model's
 * tool calls over the sideband websocket. Mirrors the inbound resolution the
 * Retell shim does in `retell-llm-ws.ts` (brokerage by dialed number, lead
 * find-or-create by caller).
 *
 * API surface note: written against the GA Realtime API (gpt-realtime /
 * 2.1). If the July-2026 preview model changes event names, the defensive
 * parsing below logs unknown events instead of crashing the call.
 */

import { createHmac, timingSafeEqual } from "crypto";
import { WebSocket } from "ws";
import { db } from "@/lib/db";
import { brokerages, leads as leadsTable, messages as messagesTable } from "@/lib/db/schema";
import { insertLeadWithShortId } from "@/lib/db/queries";
import { and, desc, eq } from "drizzle-orm";
import type { BrokerageAiConfig } from "@/lib/llm";
import type { Lead } from "@/lib/types";
import {
  buildRealtimeSessionConfig,
  createVoiceToolContext,
  realtimeWebhookSecret,
} from "./realtime-session";
import { dispatchVoiceTool } from "./realtime-tools";

const OPENAI_BASE = "https://api.openai.com/v1";
const MAX_CALL_MS = 30 * 60 * 1000;

// Read lazily from process.env (not env.mjs) so importing this module never
// triggers full env validation — keeps it unit-testable and side-effect free.
function openaiApiKey(): string {
  return process.env.OPENAI_API_KEY ?? "";
}

/* ------------------------------------------------------------------ */
/* Webhook signature (Standard Webhooks: `whsec_` HMAC over id.ts.body) */
/* ------------------------------------------------------------------ */

export function verifyRealtimeWebhook(
  rawBody: string,
  headers: { get(name: string): string | null },
): boolean {
  const secret = realtimeWebhookSecret();
  if (!secret) return false;

  // Local/manual testing fallback: plain shared-secret header.
  const plain = headers.get("x-realtime-webhook-secret");
  if (plain) return safeEqual(plain, secret);

  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const signature = headers.get("webhook-signature");
  if (!id || !timestamp || !signature) return false;

  const key = secret.startsWith("whsec_")
    ? Buffer.from(secret.slice("whsec_".length), "base64")
    : Buffer.from(secret, "utf8");
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest("base64");

  // Header may carry several space-separated `v1,<sig>` entries.
  return signature
    .split(" ")
    .map((part) => part.split(",").pop() ?? "")
    .some((candidate) => safeEqual(candidate, expected));
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/* ------------------------------------------------------------------ */
/* Incoming call → resolve → accept → monitor                           */
/* ------------------------------------------------------------------ */

interface IncomingCallEvent {
  type?: string;
  data?: {
    call_id?: string;
    sip_headers?: Array<{ name?: string; value?: string }>;
  };
}

function sipHeaderNumber(event: IncomingCallEvent, header: "From" | "To"): string {
  const raw =
    event.data?.sip_headers?.find(
      (h) => (h.name ?? "").toLowerCase() === header.toLowerCase(),
    )?.value ?? "";
  return raw.match(/\+\d{7,15}/)?.[0] ?? "";
}

export async function handleIncomingRealtimeCall(event: IncomingCallEvent): Promise<void> {
  const callId = event.data?.call_id;
  if (!callId) {
    console.warn("[realtime-voice] incoming event without call_id");
    return;
  }
  const fromNumber = sipHeaderNumber(event, "From");
  const toNumber = sipHeaderNumber(event, "To");

  // Same resolution as the Retell path: brokerage owns the dialed number,
  // lead is found-or-created from the caller.
  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.twilioFromNumber, toNumber))
    .limit(1);
  if (!brokerage) {
    console.warn(`[realtime-voice] no brokerage owns ${toNumber}; rejecting call ${callId}`);
    await openaiCall(`/realtime/calls/${callId}/reject`, {});
    return;
  }

  let leadId: string | undefined;
  let leadName: string | null = null;
  if (fromNumber) {
    const [existing] = await db
      .select({ id: leadsTable.id, name: leadsTable.name })
      .from(leadsTable)
      .where(and(eq(leadsTable.brokerageId, brokerage.id), eq(leadsTable.phone, fromNumber)))
      .limit(1);
    if (existing) {
      leadId = existing.id;
      leadName = existing.name;
    } else {
      const created = await insertLeadWithShortId({ brokerageId: brokerage.id, phone: fromNumber, source: "inbound_call", status: "new" });
      leadId = created?.id;
      console.log(`[realtime-voice] created lead ${leadId} for caller ${fromNumber}`);
    }
  }
  if (!leadId) {
    console.warn(`[realtime-voice] cannot resolve lead for call ${callId}; rejecting`);
    await openaiCall(`/realtime/calls/${callId}/reject`, {});
    return;
  }

  const config: BrokerageAiConfig = {
    name: brokerage.name,
    aiSystemPrompt: brokerage.aiSystemPrompt,
    qualificationPrompt: brokerage.qualificationPrompt,
    conversationStyle: brokerage.conversationStyle,
    market: brokerage.marketArea,
    cta: brokerage.cta,
    businessHours: brokerage.businessHours,
    specialties: brokerage.specialties,
    timezone: brokerage.timezone,
  };

  const contextBlock = await buildCrossChannelContext(leadId).catch(() => null);

  const accepted = await openaiCall(
    `/realtime/calls/${callId}/accept`,
    buildRealtimeSessionConfig(config, leadName, contextBlock),
  );
  if (!accepted.ok) {
    console.error(`[realtime-voice] accept failed for ${callId}: ${accepted.status} ${accepted.body}`);
    return;
  }
  console.log(`[realtime-voice] accepted call ${callId} (lead=${leadId}, brokerage=${brokerage.id})`);

  // Detached monitor loop — the custom server (tsx server.ts) is long-lived,
  // so this survives past the webhook response.
  monitorRealtimeCall({ callId, leadId, brokerageId: brokerage.id, fromNumber, toNumber }).catch((err) =>
    console.error(`[realtime-voice] monitor crashed for ${callId}:`, err),
  );
}

/**
 * Cross-channel memory: known facts + the tail of the SMS/call thread, so
 * the voice agent never re-asks what the lead already told us by text.
 */
async function buildCrossChannelContext(leadId: string): Promise<string | null> {
  const [lead] = await db.select().from(leadsTable).where(eq(leadsTable.id, leadId)).limit(1);
  if (!lead) return null;

  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  const facts = ["intent", "area", "address", "timeline", "budget", "financing", "agentStatus", "motivation", "priceExpectation"]
    .map((key) => {
      const value = meta[key] ?? (lead as Record<string, unknown>)[key];
      return typeof value === "string" && value.trim() ? `${key}: ${value.trim()}` : null;
    })
    .filter((line): line is string => !!line);

  const recent = await db
    .select({ direction: messagesTable.direction, body: messagesTable.body })
    .from(messagesTable)
    .where(eq(messagesTable.leadId, leadId))
    .orderBy(desc(messagesTable.createdAt))
    .limit(12);

  if (facts.length === 0 && recent.length === 0 && !lead.aiSummary) return null;

  const lines: string[] = ["CONTEXT FROM PREVIOUS CONVERSATIONS (do not re-ask anything already known):"];
  if (facts.length > 0) lines.push(`Known facts — ${facts.join("; ")}`);
  if (lead.aiSummary) lines.push(`Summary so far: ${lead.aiSummary}`);
  if (recent.length > 0) {
    lines.push("Most recent messages (newest last):");
    for (const m of [...recent].reverse()) {
      lines.push(`${m.direction === "inbound" ? "lead" : "you"}: ${m.body.slice(0, 200)}`);
    }
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* Sideband websocket: service tool calls until the call ends           */
/* ------------------------------------------------------------------ */

interface MonitorParams {
  callId: string;
  leadId: string;
  brokerageId: string;
  fromNumber: string;
  toNumber: string;
}

async function monitorRealtimeCall({ callId, leadId, brokerageId, fromNumber, toNumber }: MonitorParams): Promise<void> {
  const ctx = createVoiceToolContext(leadId);
  const ws = new WebSocket(`wss://api.openai.com/v1/realtime?call_id=${encodeURIComponent(callId)}`, {
    headers: { Authorization: `Bearer ${openaiApiKey()}` },
  });
  const handledToolCalls = new Set<string>();
  const persistedTurns = new Set<string>();
  const transcript: Array<{ speaker: "lead" | "ai"; text: string }> = [];
  let commitmentDetail: string | null = null;
  const killTimer = setTimeout(() => {
    console.warn(`[realtime-voice] call ${callId} hit ${MAX_CALL_MS / 60000}min cap; hanging up`);
    void openaiCall(`/realtime/calls/${callId}/hangup`, {});
    ws.close();
  }, MAX_CALL_MS);

  const send = (payload: Record<string, unknown>) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  };

  // Every call turn lands in the lead's chat thread as a real message, so
  // the conversation view shows the actual call instead of "1 call".
  const persistTurn = (dedupeKey: string, speaker: "lead" | "ai", text: string) => {
    const body = text.trim();
    if (!body || persistedTurns.has(dedupeKey)) return;
    persistedTurns.add(dedupeKey);
    transcript.push({ speaker, text: body });
    void db
      .insert(messagesTable)
      .values({
        leadId,
        brokerageId,
        direction: speaker === "lead" ? ("inbound" as const) : ("outbound" as const),
        body,
        fromNumber: speaker === "lead" ? fromNumber : toNumber,
        toNumber: speaker === "lead" ? toNumber : fromNumber,
        isAiGenerated: speaker === "ai",
        metadata: { channel: "voice", callId, realtime: true },
      })
      .catch((err) => console.error(`[realtime-voice] failed to persist turn for ${callId}:`, err));
  };

  ws.on("open", () => {
    // Inbound etiquette: the assistant speaks first.
    send({ type: "response.create" });
  });

  ws.on("message", (raw) => {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(String(raw));
    } catch {
      return;
    }
    const type = String(event.type ?? "");

    if (type === "response.function_call_arguments.done") {
      const toolCallId = String(event.call_id ?? "");
      const name = String(event.name ?? "");
      if (!toolCallId || handledToolCalls.has(toolCallId)) return;
      handledToolCalls.add(toolCallId);
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(String(event.arguments ?? "{}"));
      } catch {
        /* leave empty */
      }
      void dispatchVoiceTool(name, args, ctx)
        .catch((err) => ({ ok: false, error: err instanceof Error ? err.message : "Tool failed" }))
        .then((result) => {
          console.log(`[realtime-voice] tool ${name} → ${JSON.stringify(result).slice(0, 200)}`);
          if (name === "record_commitment" && result.ok) {
            commitmentDetail = String(args.detail ?? "");
          }
          send({
            type: "conversation.item.create",
            item: { type: "function_call_output", call_id: toolCallId, output: JSON.stringify(result) },
          });
          send({ type: "response.create" });
        });
      return;
    }

    // Lead speech transcript (input transcription must be enabled in the
    // session config; event name per GA API — logged if it drifts).
    if (type === "conversation.item.input_audio_transcription.completed") {
      persistTurn(`in:${String(event.item_id ?? transcript.length)}`, "lead", String(event.transcript ?? ""));
      return;
    }

    // Assistant speech transcript (both GA event names handled).
    if (type === "response.output_audio_transcript.done" || type === "response.audio_transcript.done") {
      persistTurn(`out:${String(event.response_id ?? event.item_id ?? transcript.length)}`, "ai", String(event.transcript ?? ""));
      return;
    }

    if (type === "error") {
      console.error(`[realtime-voice] call ${callId} error event:`, JSON.stringify(event).slice(0, 500));
    }
  });

  ws.on("close", () => {
    clearTimeout(killTimer);
    console.log(`[realtime-voice] call ${callId} ended (lead=${leadId}, turns=${transcript.length})`);
    void finalizeCall();
  });

  ws.on("error", (err) => {
    clearTimeout(killTimer);
    console.error(`[realtime-voice] websocket error for ${callId}:`, err);
  });

  // Post-call downstream parity with the Retell path: score the lead and run
  // routing/notifications so a Realtime call is a first-class pipeline event.
  async function finalizeCall(): Promise<void> {
    if (transcript.length === 0) return; // call never connected — nothing to process
    try {
      // Dynamic imports (same convention as retell-llm-ws) so importing this
      // module never triggers full env validation.
      const { computeLeadScore } = await import("@/lib/pipeline/scoring");
      const { runPostQualificationDownstream } = await import("@/lib/pipeline/downstream");
      const [lead] = await db.select().from(leadsTable).where(eq(leadsTable.id, leadId)).limit(1);
      if (!lead) return;
      const score = computeLeadScore(lead as unknown as Lead & { metadata?: Record<string, unknown> });
      const transcriptText = transcript
        .map((t) => `${t.speaker === "lead" ? "Lead" : "AI"}: ${t.text}`)
        .join("\n");
      await runPostQualificationDownstream({
        leadId,
        brokerageId,
        channel: "voice",
        committed: !!commitmentDetail,
        ...(commitmentDetail ? { commitmentDetail } : {}),
        aiSummary: lead.aiSummary ?? undefined,
        score,
        transcriptText,
        wasShortCall: transcript.length < 4,
        downstreamToken: `realtime:${callId}:downstream`,
      });
    } catch (err) {
      console.error(`[realtime-voice] post-call downstream failed for ${callId}:`, err);
    }
  }
}

async function openaiCall(
  path: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; body: string }> {
  const res = await fetch(`${OPENAI_BASE}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${openaiApiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }).catch((err) => {
    console.error(`[realtime-voice] ${path} network error:`, err);
    return null;
  });
  if (!res) return { ok: false, status: 0, body: "network error" };
  return { ok: res.ok, status: res.status, body: res.ok ? "" : await res.text().catch(() => "") };
}
