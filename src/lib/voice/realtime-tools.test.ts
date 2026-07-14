import { describe, expect, it } from "vitest";
import {
  dispatchVoiceTool,
  getVoiceToolDefinitions,
  suggestCallbackSlots,
  type VoiceLeadSnapshot,
  type VoiceToolContext,
} from "./realtime-tools";
import { buildRealtimeInstructions } from "./realtime-session";

function makeCtx(initialMeta: Record<string, unknown> = {}) {
  const state = {
    metadata: { ...initialMeta } as Record<string, unknown>,
    committed: null as string | null,
    humanReason: null as string | null,
  };
  const ctx: VoiceToolContext = {
    getLead: async () =>
      ({
        id: "lead-1",
        brokerageId: "b-1",
        name: "Jordan Buyer",
        status: "qualifying",
        metadata: state.metadata,
      }) as VoiceLeadSnapshot,
    saveLeadFacts: async (facts) => {
      Object.assign(state.metadata, facts);
    },
    recordCommitment: async (detail) => {
      state.committed = detail;
    },
    markHumanReview: async (reason) => {
      state.humanReason = reason;
    },
    getBusinessWindow: async () => ({ startHour: 8, endHour: 20, timezone: "America/Chicago" }),
  };
  return { ctx, state };
}

const COMPLETE_BUYER_FACTS = {
  intent: "buyer",
  area: "Katy",
  timeline: "30 days",
  budget: "$500k",
  financing: "pre-approved",
  agentStatus: "no agent",
};

describe("dispatchVoiceTool", () => {
  it("refuses to offer a callback while facts are missing (same gate as SMS)", async () => {
    const { ctx } = makeCtx({ intent: "buyer", area: "Katy" });
    const result = await dispatchVoiceTool("offer_callback_window", {}, ctx);
    expect(result.ok).toBe(true);
    expect(result.allowed).toBe(false);
    expect(result.missing).toEqual(
      expect.arrayContaining(["Budget / financing", "Agent Status"]),
    );
  });

  it("allows the callback offer once every gate is complete", async () => {
    const { ctx } = makeCtx(COMPLETE_BUYER_FACTS);
    const result = await dispatchVoiceTool("offer_callback_window", {}, ctx);
    expect(result.allowed).toBe(true);
    const options = result.options as string[];
    expect(options).toHaveLength(2);
    expect(options.every((s) => /^(today|tomorrow) around \d+ (AM|PM)$/.test(s))).toBe(true);
  });

  it("records facts and reports what is still missing", async () => {
    const { ctx, state } = makeCtx({ intent: "buyer" });
    const result = await dispatchVoiceTool(
      "record_lead_fact",
      { key: "budget", value: "$450k" },
      ctx,
    );
    expect(result.ok).toBe(true);
    expect(state.metadata.budget).toBe("$450k");
    // Financing is still unknown, so the combined budget+financing gate stays open.
    expect(result.missing).toEqual(expect.arrayContaining(["Budget / financing"]));
  });

  it("rejects unknown fact keys", async () => {
    const { ctx } = makeCtx();
    const result = await dispatchVoiceTool(
      "record_lead_fact",
      { key: "favorite_color", value: "blue" },
      ctx,
    );
    expect(result.ok).toBe(false);
  });

  it("blocks record_commitment while gates are open", async () => {
    const { ctx, state } = makeCtx({ intent: "buyer" });
    const result = await dispatchVoiceTool(
      "record_commitment",
      { detail: "tomorrow at 10am" },
      ctx,
    );
    expect(result.ok).toBe(false);
    expect(state.committed).toBeNull();
  });

  it("records the commitment once qualified", async () => {
    const { ctx, state } = makeCtx(COMPLETE_BUYER_FACTS);
    const result = await dispatchVoiceTool(
      "record_commitment",
      { detail: "tomorrow at 10am" },
      ctx,
    );
    expect(result.ok).toBe(true);
    expect(state.committed).toBe("tomorrow at 10am");
  });

  it("hands off to a human with the given reason", async () => {
    const { ctx, state } = makeCtx();
    const result = await dispatchVoiceTool(
      "request_human_handoff",
      { reason: "Lead asked about a legal dispute." },
      ctx,
    );
    expect(result.ok).toBe(true);
    expect(state.humanReason).toBe("Lead asked about a legal dispute.");
  });

  it("errors on unknown tools", async () => {
    const { ctx } = makeCtx();
    const result = await dispatchVoiceTool("book_flight", {}, ctx);
    expect(result.ok).toBe(false);
  });
});

describe("suggestCallbackSlots", () => {
  const window = { startHour: 8, endHour: 20, timezone: "America/Chicago" };

  it("offers a same-day slot when the business window has room", () => {
    // 15:00 UTC = 10:00 AM Chicago (CDT) → a today slot fits before 8 PM.
    const slots = suggestCallbackSlots(window, new Date("2026-07-08T15:00:00Z"));
    expect(slots[0]).toMatch(/^today around/);
    expect(slots[1]).toMatch(/^tomorrow around/);
  });

  it("rolls to tomorrow when today's window is exhausted", () => {
    // 01:00 UTC = 8:00 PM Chicago the prior evening → window closed.
    const slots = suggestCallbackSlots(window, new Date("2026-07-09T01:00:00Z"));
    expect(slots.every((s) => s.startsWith("tomorrow"))).toBe(true);
    expect(slots).toHaveLength(2);
  });
});

describe("session config", () => {
  it("exposes every tool the dispatcher implements", () => {
    const names = getVoiceToolDefinitions().map((t) => t.name);
    expect(names).toEqual([
      "check_qualification_gates",
      "record_lead_fact",
      "offer_callback_window",
      "record_commitment",
      "request_human_handoff",
    ]);
  });

  it("builds instructions with the voice overlay and tool gating rules", () => {
    const instructions = buildRealtimeInstructions(
      { name: "Houston Premier Realty", aiSystemPrompt: "Be warm.", conversationStyle: "conversational" },
      "Jordan",
    );
    expect(instructions).toContain("Be warm.");
    expect(instructions).toContain("Houston Premier Realty");
    expect(instructions).toContain("Jordan");
    expect(instructions).toContain("VOICE CHANNEL RULES");
    expect(instructions).toContain("offer_callback_window");
    expect(instructions).toContain("record_commitment");
  });
});
