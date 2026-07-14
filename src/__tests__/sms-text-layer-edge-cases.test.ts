/**
 * Text-layer torture suite — every edge case at the inbound SMS front door,
 * asserted against the REAL webhook handler
 * (`src/app/api/webhooks/twilio/sms/route.ts`), because this is exactly where
 * production texts have historically died silently.
 *
 * Guarantees encoded here:
 *  1. Carrier keywords (STOP/START/HELP families) short-circuit correctly,
 *     never create jobs, and CANCEL is NOT an opt-out (it belongs to the
 *     committed-lead reschedule flow).
 *  2. Natural-language opt-outs persist deterministically BEFORE any LLM —
 *     and conversational look-alikes ("should I stop by?") never false-fire.
 *  3. CLAIM parsing is strict (≤2 tokens) so real conversation is never
 *     swallowed by the claim handler.
 *  4. Malformed/hostile payloads can't crash the route or create garbage jobs.
 *  5. The durable-job dedupe + DB-down 500 backstop (zero-miss contract).
 *  6. Company numbers never create leads but still honor compliance keywords.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const state = {
  insertedSids: new Set<string>(),
  jobs: new Map<string, unknown>(),
  enqueueShouldThrow: false,
};

const mockRunInboundJob = vi.fn(async (_jobId: string) => "completed" as const);
const mockRecordOptOut = vi.fn(async () => undefined);
const mockClearOptOut = vi.fn(async () => undefined);
const mockProcessClaimReply = vi.fn(async () => ({ claimed: true, leadId: "lead-1" }));

vi.mock("@/lib/inbound/jobs", () => ({
  enqueueInboundJob: async (input: { messageSid: string; payload: unknown }) => {
    if (state.enqueueShouldThrow) throw new Error("db down");
    if (state.insertedSids.has(input.messageSid)) return { outcome: "duplicate" as const };
    state.insertedSids.add(input.messageSid);
    state.jobs.set(input.messageSid, input.payload);
    return { outcome: "claimed" as const, jobId: input.messageSid };
  },
  runInboundJob: (jobId: string) => mockRunInboundJob(jobId),
}));

vi.mock("@/lib/db", () => ({
  db: {
    insert: () => ({ values: () => ({ onConflictDoNothing: () => Promise.resolve({ rowCount: 1 }) }) }),
    select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) }),
    update: () => ({ set: () => ({ where: () => Promise.resolve({ rowCount: 0 }) }) }),
    delete: () => ({ where: () => Promise.resolve({ rowCount: 0 }) }),
  },
}));

vi.mock("@/lib/db/schema", () => {
  const col = (t: string, c: string) => ({ __col: c, __table: t });
  return {
    leads: { __name: "leads", id: col("leads", "id"), brokerageId: col("leads", "brokerageId"), phone: col("leads", "phone") },
    brokerages: { __name: "brokerages", id: col("brokerages", "id"), twilioFromNumber: col("brokerages", "twilioFromNumber") },
  };
});

vi.mock("drizzle-orm", () => ({
  eq: (col: { __col?: string }, val: unknown) => ({ __op: "eq", col: col?.__col, val }),
  and: (...parts: unknown[]) => ({ __op: "and", parts }),
}));

vi.mock("@/lib/twilio-validate", () => ({
  validateTwilioSignature: vi.fn(async (_url: string, _payload: unknown, sig: string | null) => sig === "valid"),
}));

vi.mock("@/lib/notifications/claim", () => ({
  processClaimReply: (...a: unknown[]) => mockProcessClaimReply(...(a as [])),
}));

vi.mock("@/lib/rate-limit", () => ({
  rateLimitByIp: vi.fn().mockReturnValue({ allowed: true }),
}));

vi.mock("@/lib/sms/can-send-outbound", () => ({
  recordOptOut: (...a: unknown[]) => mockRecordOptOut(...(a as [])),
  clearOptOut: (...a: unknown[]) => mockClearOptOut(...(a as [])),
}));

vi.mock("@/lib/twilio-inbound-routing", () => ({
  resolveBrokerageForTwilioInbound: vi.fn(async () => ({ ok: true, brokerage: { id: "brok-1" } })),
  summarizeTwilioRouteFailure: () => "n/a",
}));

vi.mock("@/lib/company-numbers", () => ({
  isCompanyNumber: (to: string) => to === "+14093122980",
}));

// consent-policy (natural-language opt-out) is deliberately REAL — that
// pattern list is exactly what these tests are guarding.

let sidCounter = 0;
function makeRequest(body: Record<string, string>, sig = "valid"): NextRequest {
  const formData = new FormData();
  for (const [k, v] of Object.entries(body)) formData.append(k, v);
  return new NextRequest("https://example.com/api/webhooks/twilio/sms", {
    method: "POST",
    headers: { "x-twilio-signature": sig, host: "example.com" },
    body: formData,
  });
}

function payload(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    MessageSid: `SM_edge_${++sidCounter}`,
    From: "+18325550100",
    To: "+18325550200",
    Body: "hello there",
    ...overrides,
  };
}

async function post(body: Record<string, string>, sig = "valid") {
  const { POST } = await import("@/app/api/webhooks/twilio/sms/route");
  const res = await POST(makeRequest(body, sig));
  const text = await res.text();
  await new Promise((r) => setImmediate(r));
  return { status: res.status, text };
}

beforeEach(() => {
  state.insertedSids.clear();
  state.jobs.clear();
  state.enqueueShouldThrow = false;
  mockRunInboundJob.mockClear();
  mockRecordOptOut.mockClear();
  mockClearOptOut.mockClear();
  mockProcessClaimReply.mockClear();
});

/* ------------------------------------------------------------------ */
/* 1. Carrier compliance keywords                                      */
/* ------------------------------------------------------------------ */
describe("carrier keywords", () => {
  it.each(["STOP", "STOPALL", "UNSUBSCRIBE", "END", "QUIT", "stop", "Stop", "  STOP  "])(
    "%j opts the lead out, confirms, and never creates a job",
    async (keyword) => {
      const r = await post(payload({ Body: keyword }));
      expect(r.status).toBe(200);
      expect(r.text).toContain("opted out");
      expect(mockRecordOptOut).toHaveBeenCalledTimes(1);
      expect(state.jobs.size).toBe(0);
    },
  );

  it.each(["START", "UNSTOP", "SUBSCRIBE", "start"])(
    "%j clears the opt-out silently and never creates a job",
    async (keyword) => {
      const r = await post(payload({ Body: keyword }));
      expect(r.status).toBe(200);
      expect(mockClearOptOut).toHaveBeenCalledTimes(1);
      expect(state.jobs.size).toBe(0);
    },
  );

  it.each(["HELP", "INFO", "help"])("%j returns help text and never creates a job", async (keyword) => {
    const r = await post(payload({ Body: keyword }));
    expect(r.status).toBe(200);
    expect(r.text).toContain("STOP");
    expect(state.jobs.size).toBe(0);
  });

  it("CANCEL is NOT an opt-out — it must reach the pipeline (reschedule flow)", async () => {
    const r = await post(payload({ Body: "CANCEL" }));
    expect(r.status).toBe(200);
    expect(mockRecordOptOut).not.toHaveBeenCalled();
    expect(state.jobs.size).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* 2. Natural-language opt-out — real pattern module                   */
/* ------------------------------------------------------------------ */
describe("natural-language opt-out", () => {
  it.each([
    "please stop",
    "Please STOP texting me!",
    "stop texting me",
    "stop messaging me",
    "stop contacting me",
    "unsubscribe me",
    "don't text me",
    "do not text me",
    "dont call me",
    "take me off your list",
    "remove me from the list",
    "leave me alone",
  ])("%j persists a hard opt-out before any LLM runs", async (body) => {
    const r = await post(payload({ Body: body }));
    expect(r.status).toBe(200);
    expect(r.text).toContain("opted out");
    expect(mockRecordOptOut).toHaveBeenCalledTimes(1);
    expect(state.jobs.size).toBe(0);
  });

  it.each([
    "should I stop by tomorrow?",
    "can we stop at the office first",
    "the bus stop is next to the house",
    "please don't stop helping me",
    "I'd hate to stop looking now",
    "text me tomorrow please",
    "call me when you can",
  ])("%j is normal conversation — never falsely opted out", async (body) => {
    const r = await post(payload({ Body: body }));
    expect(r.status).toBe(200);
    expect(mockRecordOptOut).not.toHaveBeenCalled();
    expect(state.jobs.size).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* 3. CLAIM parsing strictness                                         */
/* ------------------------------------------------------------------ */
describe("CLAIM parsing", () => {
  it.each(["CLAIM AB12CD", "claim ab12cd", "CLAIM"])(
    "%j routes to the claim handler and never creates a lead job",
    async (body) => {
      const r = await post(payload({ Body: body }));
      expect(r.status).toBe(200);
      expect(r.text).toContain("Processing your claim");
      expect(mockProcessClaimReply).toHaveBeenCalledTimes(1);
      expect(state.jobs.size).toBe(0);
    },
  );

  it.each(["CLAIM A B", "I want to claim my prize", "can I claim the house on Elm"])(
    "%j is conversation, not a claim command",
    async (body) => {
      const r = await post(payload({ Body: body }));
      expect(r.status).toBe(200);
      expect(mockProcessClaimReply).not.toHaveBeenCalled();
      expect(state.jobs.size).toBe(1);
    },
  );
});

/* ------------------------------------------------------------------ */
/* 4. Payload robustness                                               */
/* ------------------------------------------------------------------ */
describe("malformed payloads", () => {
  it.each([["From"], ["To"], ["Body"]])("missing %s → 400, no job", async (field) => {
    const p = payload();
    delete p[field as string];
    const r = await post(p);
    expect(r.status).toBe(400);
    expect(state.jobs.size).toBe(0);
  });

  it.each(["garbage", "+1", "12345", "++18325550100", "notaphone"])(
    "invalid From %j → acked empty, no job (Twilio must not retry junk)",
    async (from) => {
      const r = await post(payload({ From: from }));
      expect(r.status).toBe(200);
      expect(state.jobs.size).toBe(0);
    },
  );

  it("invalid signature → 403, nothing processed", async () => {
    const r = await post(payload(), "forged");
    expect(r.status).toBe(403);
    expect(state.jobs.size).toBe(0);
    expect(mockRecordOptOut).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* 5. Durable-job dedupe + zero-miss backstop                          */
/* ------------------------------------------------------------------ */
describe("durable-job contract", () => {
  it("same MessageSid delivered twice → one job, one dispatch", async () => {
    const p = payload({ MessageSid: "SM_dupe_edge" });
    await post(p);
    await post(p);
    expect(state.jobs.size).toBe(1);
    expect(mockRunInboundJob).toHaveBeenCalledTimes(1);
  });

  it("enqueue failure (DB down) → 500 so Twilio retries — never a silent ack", async () => {
    state.enqueueShouldThrow = true;
    const r = await post(payload());
    expect(r.status).toBe(500);
    expect(mockRunInboundJob).not.toHaveBeenCalled();
  });

  it("missing MessageSid still gets captured under a fallback id", async () => {
    const p = payload();
    delete p.MessageSid;
    const r = await post(p);
    expect(r.status).toBe(200);
    expect(state.jobs.size).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* 6. Company numbers                                                  */
/* ------------------------------------------------------------------ */
describe("company numbers", () => {
  it("texting the company line gets the branded info reply and NEVER creates a lead job", async () => {
    const r = await post(payload({ To: "+14093122980", Body: "what is this?" }));
    expect(r.status).toBe(200);
    expect(r.text).toContain("LeadHandler");
    expect(state.jobs.size).toBe(0);
  });

  it("STOP to the company line still records the opt-out (compliance first)", async () => {
    const r = await post(payload({ To: "+14093122980", Body: "STOP" }));
    expect(r.status).toBe(200);
    expect(mockRecordOptOut).toHaveBeenCalledTimes(1);
    expect(state.jobs.size).toBe(0);
  });
});
