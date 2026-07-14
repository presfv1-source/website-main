/**
 * OpenAI Realtime voice — tool contract.
 *
 * Architecture rule (the whole point of this module): in speech-to-speech
 * mode the realtime model authors the words, so the ORCHESTRATOR must stay
 * the source of truth for STATE and ELIGIBILITY. The model is forced to call
 * these tools before it may offer a callback, record a commitment, or hand
 * off — the same gates the SMS brain enforces in `conversation-engine` /
 * `operating-state`. One truth, two mouths.
 *
 * The handlers are deliberately context-injected (`VoiceToolContext`) so the
 * gating logic is unit-testable without a database; `createVoiceToolContext`
 * wires the real DB implementation.
 */

import {
  getQualificationGates,
  type LeadOperatingStateInput,
} from "@/lib/leads/operating-state";

/** Facts the model may record. Keys match what the gate checker reads. */
export const RECORDABLE_FACT_KEYS = [
  "intent",
  "area",
  "address",
  "timeline",
  "budget",
  "financing",
  "agentStatus",
  "motivation",
  "priceExpectation",
] as const;

export type RecordableFactKey = (typeof RECORDABLE_FACT_KEYS)[number];

export interface VoiceLeadSnapshot extends LeadOperatingStateInput {
  id: string;
  brokerageId: string;
}

export interface VoiceToolContext {
  /** Fresh lead snapshot (re-read after writes so gates see new facts). */
  getLead: () => Promise<VoiceLeadSnapshot>;
  /** Merge qualification facts into lead metadata. */
  saveLeadFacts: (facts: Partial<Record<RecordableFactKey, string>>) => Promise<void>;
  /** Record a committed next step (writes metadata.committedAt & detail). */
  recordCommitment: (detail: string) => Promise<void>;
  /** Flag the lead for human review and pause AI. */
  markHumanReview: (reason: string) => Promise<void>;
  /** Brokerage messaging window, for callback slot suggestions. */
  getBusinessWindow: () => Promise<{ startHour: number; endHour: number; timezone: string }>;
}

/** Tool definitions in OpenAI Realtime `session.tools` format. */
export function getVoiceToolDefinitions() {
  return [
    {
      type: "function" as const,
      name: "check_qualification_gates",
      description:
        "Check which qualification facts are complete and which are still missing for this lead. Call this before offering any callback or next step.",
      parameters: { type: "object", properties: {}, required: [] },
    },
    {
      type: "function" as const,
      name: "record_lead_fact",
      description:
        "Save a qualification fact the lead just stated (intent, area, address, timeline, budget, financing, agentStatus, motivation, priceExpectation). Call immediately when a fact is learned.",
      parameters: {
        type: "object",
        properties: {
          key: { type: "string", enum: [...RECORDABLE_FACT_KEYS] },
          value: { type: "string", description: "The fact exactly as the lead stated it." },
        },
        required: ["key", "value"],
      },
    },
    {
      type: "function" as const,
      name: "offer_callback_window",
      description:
        "Ask permission to offer the lead a callback. Returns allowed=false with the missing facts if qualification is incomplete — in that case keep qualifying instead of offering.",
      parameters: { type: "object", properties: {}, required: [] },
    },
    {
      type: "function" as const,
      name: "record_commitment",
      description:
        "Record that the lead committed to a specific next step (e.g. 'callback tomorrow at 10am'). Only call after offer_callback_window returned allowed=true and the lead chose a time.",
      parameters: {
        type: "object",
        properties: {
          detail: { type: "string", description: "The committed next step in plain words, including the time." },
        },
        required: ["detail"],
      },
    },
    {
      type: "function" as const,
      name: "request_human_handoff",
      description:
        "Pause the AI and flag this lead for a human. Use for complaints, legal/refund topics, explicit requests for a human, or anything you cannot safely handle.",
      parameters: {
        type: "object",
        properties: {
          reason: { type: "string", description: "One plain-English sentence a broker will read." },
        },
        required: ["reason"],
      },
    },
  ];
}

export interface VoiceToolResult {
  ok: boolean;
  [key: string]: unknown;
}

/**
 * Two concrete callback options inside the brokerage's business window, in
 * the brokerage's timezone: later today if at least two hours remain, else
 * tomorrow morning — plus a tomorrow option. Concrete times convert better
 * than "someone will call you".
 */
export function suggestCallbackSlots(
  window: { startHour: number; endHour: number; timezone: string },
  now: Date = new Date(),
): string[] {
  const hourNow = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: window.timezone,
      hour: "numeric",
      hour12: false,
    }).format(now),
  );
  const fmt = (hour: number) => {
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${h12} ${hour < 12 ? "AM" : "PM"}`;
  };
  const slots: string[] = [];
  const todayCandidate = Math.max(hourNow + 2, window.startHour);
  if (todayCandidate < window.endHour) {
    slots.push(`today around ${fmt(todayCandidate)}`);
    slots.push(`tomorrow around ${fmt(Math.min(window.startHour + 2, window.endHour - 1))}`);
  } else {
    slots.push(`tomorrow around ${fmt(Math.min(window.startHour + 2, window.endHour - 1))}`);
    slots.push(`tomorrow around ${fmt(Math.min(window.startHour + 6, window.endHour - 1))}`);
  }
  return slots;
}

/** Execute a tool call from the realtime model. Returns a JSON-able result. */
export async function dispatchVoiceTool(
  name: string,
  args: Record<string, unknown>,
  ctx: VoiceToolContext,
): Promise<VoiceToolResult> {
  switch (name) {
    case "check_qualification_gates": {
      const lead = await ctx.getLead();
      const gates = getQualificationGates(lead);
      return {
        ok: true,
        complete: gates.filter((g) => g.complete).map((g) => g.label),
        missing: gates.filter((g) => !g.complete).map((g) => g.label),
        allComplete: gates.every((g) => g.complete),
      };
    }

    case "record_lead_fact": {
      const key = String(args.key ?? "") as RecordableFactKey;
      const value = String(args.value ?? "").trim();
      if (!RECORDABLE_FACT_KEYS.includes(key) || !value) {
        return { ok: false, error: "Unknown fact key or empty value." };
      }
      await ctx.saveLeadFacts({ [key]: value });
      const lead = await ctx.getLead();
      const gates = getQualificationGates(lead);
      return {
        ok: true,
        saved: key,
        missing: gates.filter((g) => !g.complete).map((g) => g.label),
      };
    }

    case "offer_callback_window": {
      const lead = await ctx.getLead();
      const gates = getQualificationGates(lead);
      const missing = gates.filter((g) => !g.complete).map((g) => g.label);
      if (missing.length > 0) {
        // Same rule the SMS brain enforces: no callback offer until the
        // required facts are secured.
        return { ok: true, allowed: false, missing };
      }
      const window = await ctx.getBusinessWindow();
      return {
        ok: true,
        allowed: true,
        // TODO(realtime-spike): consult the assigned agent's connected
        // calendar for true availability; these slots are derived from the
        // brokerage business window.
        options: suggestCallbackSlots(window),
      };
    }

    case "record_commitment": {
      const detail = String(args.detail ?? "").trim();
      if (!detail) return { ok: false, error: "Commitment detail is required." };
      const lead = await ctx.getLead();
      const gates = getQualificationGates(lead);
      const missing = gates.filter((g) => !g.complete).map((g) => g.label);
      if (missing.length > 0) {
        return { ok: false, error: `Cannot record a commitment yet. Missing: ${missing.join(", ")}.` };
      }
      await ctx.recordCommitment(detail);
      return { ok: true, recorded: detail };
    }

    case "request_human_handoff": {
      const reason = String(args.reason ?? "").trim() || "Lead needs a human decision.";
      await ctx.markHumanReview(reason);
      return { ok: true };
    }

    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}
