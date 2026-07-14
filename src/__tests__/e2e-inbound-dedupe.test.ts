/**
 * Task #98 — Scenario 10.
 *
 * Two physical inbound deliveries with the same `MessageSid` (Twilio's at-
 * least-once retry, double-tap from a client, etc.) MUST result in the
 * pipeline running exactly once. We assert this against the real Twilio SMS
 * webhook POST handler (`src/app/api/webhooks/twilio/sms/route.ts`) — not a
 * local replica of the dedupe helper.
 *
 * Boundaries stubbed:
 *   - Twilio signature validation → always valid (no real signing key).
 *   - `@/lib/inbound/jobs` → an in-memory unique-SID tracker mirroring the
 *     durable inbound_jobs dedupe (enqueue once per MessageSid; runInboundJob
 *     dispatches processing exactly once per claimed job).
 *   - `processInboundSms` (via the job runner) → spy so we can count runs.
 *   - rate limiter / phone validation → permissive for the happy path.
 *
 * Updated for the zero-miss inbound-jobs architecture: the webhook now
 * persists a durable job BEFORE acking Twilio; the unique messageSid on
 * inbound_jobs replaced the old processed_sms_sids pre-dispatch claim.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const state = {
  insertedSids: new Set<string>(),
  jobs: new Map<string, unknown>(),
};

const mockProcessInboundSms = vi.fn().mockResolvedValue({ success: true });

vi.mock("@/lib/pipeline", () => ({
  processInboundSms: (...a: unknown[]) => mockProcessInboundSms(...a),
}));

vi.mock("@/lib/inbound/jobs", () => ({
  enqueueInboundJob: async (input: { messageSid: string; payload: unknown }) => {
    if (state.insertedSids.has(input.messageSid)) return { outcome: "duplicate" as const };
    state.insertedSids.add(input.messageSid);
    state.jobs.set(input.messageSid, input.payload);
    return { outcome: "claimed" as const, jobId: input.messageSid };
  },
  runInboundJob: async (jobId: string) => {
    await mockProcessInboundSms(state.jobs.get(jobId));
    return "completed" as const;
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    insert: (table: { __name?: string }) => ({
      values: (vals: { sid?: string }) => ({
        onConflictDoNothing: () => {
          if (table?.__name !== "processed_sms_sids") {
            return Promise.resolve({ rowCount: 1 });
          }
          if (!vals?.sid) return Promise.resolve({ rowCount: 1 });
          if (state.insertedSids.has(vals.sid)) {
            return Promise.resolve({ rowCount: 0 });
          }
          state.insertedSids.add(vals.sid);
          return Promise.resolve({ rowCount: 1 });
        },
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([]),
        }),
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => Promise.resolve({ rowCount: 0 }),
      }),
    }),
    delete: () => ({
      where: () => Promise.resolve({ rowCount: 0 }),
    }),
  },
}));

vi.mock("@/lib/db/schema", () => {
  const col = (table: string, c: string) => ({ __col: c, __table: table });
  return {
    processedSmsSids: { __name: "processed_sms_sids" },
    leads: {
      __name: "leads",
      id: col("leads", "id"),
      brokerageId: col("leads", "brokerageId"),
      phone: col("leads", "phone"),
    },
    brokerages: {
      __name: "brokerages",
      id: col("brokerages", "id"),
      twilioFromNumber: col("brokerages", "twilioFromNumber"),
    },
  };
});

vi.mock("drizzle-orm", () => ({
  eq: (col: any, val: unknown) => ({ __op: "eq", col: col?.__col, val }),
  and: (...parts: unknown[]) => ({ __op: "and", parts }),
}));

vi.mock("@/lib/twilio-validate", () => ({
  validateTwilioSignature: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/phone-validation", () => ({
  validatePhoneNumber: vi.fn().mockReturnValue({ valid: true }),
}));

vi.mock("@/lib/notifications/claim", () => ({
  processClaimReply: vi.fn().mockResolvedValue({ claimed: false }),
}));

vi.mock("@/lib/rate-limit", () => ({
  rateLimitByIp: vi.fn().mockReturnValue({ allowed: true }),
}));

vi.mock("@/lib/sms/can-send-outbound", () => ({
  recordOptOut: vi.fn().mockResolvedValue(undefined),
  clearOptOut: vi.fn().mockResolvedValue(undefined),
}));

function makeRequest(body: Record<string, string>): NextRequest {
  const formData = new FormData();
  for (const [k, v] of Object.entries(body)) formData.append(k, v);
  return new NextRequest("https://example.com/api/webhooks/twilio/sms", {
    method: "POST",
    headers: { "x-twilio-signature": "test", host: "example.com" },
    body: formData,
  });
}

beforeEach(() => {
  state.insertedSids.clear();
  state.jobs.clear();
  mockProcessInboundSms.mockClear();
});

describe("scenario 10 — duplicate inbound SMS dedupe (real webhook handler)", () => {
  it("two POSTs with the same MessageSid trigger processInboundSms exactly once", async () => {
    const { POST } = await import("@/app/api/webhooks/twilio/sms/route");

    const payload = {
      MessageSid: "SM_dupe_1",
      From: "+15555550100",
      To: "+15125550000",
      Body: "Tell me more about the listing",
    };

    const r1 = await POST(makeRequest(payload));
    expect(r1.status).toBe(200);

    // Allow the fire-and-forget processInboundSms to settle.
    await new Promise((res) => setImmediate(res));

    const r2 = await POST(makeRequest(payload));
    expect(r2.status).toBe(200);

    await new Promise((res) => setImmediate(res));

    // Pipeline ran exactly once even though the webhook was hit twice.
    expect(mockProcessInboundSms).toHaveBeenCalledTimes(1);
    // Single dedup row claimed.
    expect(state.insertedSids.size).toBe(1);
    expect(state.insertedSids.has("SM_dupe_1")).toBe(true);
  });

  it("distinct MessageSids each trigger the pipeline once", async () => {
    const { POST } = await import("@/app/api/webhooks/twilio/sms/route");

    const base = {
      From: "+15555550100",
      To: "+15125550000",
      Body: "hello",
    };

    await POST(makeRequest({ ...base, MessageSid: "SM_a" }));
    await POST(makeRequest({ ...base, MessageSid: "SM_b" }));
    await POST(makeRequest({ ...base, MessageSid: "SM_c" }));
    await new Promise((res) => setImmediate(res));

    expect(mockProcessInboundSms).toHaveBeenCalledTimes(3);
    expect(state.insertedSids.size).toBe(3);
  });

  it("STOP keyword bypasses dedupe entirely (compliance > dedupe) and never invokes the pipeline", async () => {
    const { POST } = await import("@/app/api/webhooks/twilio/sms/route");

    const r = await POST(
      makeRequest({
        MessageSid: "SM_stop_1",
        From: "+15555550100",
        To: "+15125550000",
        Body: "STOP",
      }),
    );
    expect(r.status).toBe(200);
    const xml = await r.text();
    // The STOP confirmation TwiML is returned, not the empty TwiML.
    expect(xml).toContain("opted out");
    // Pipeline never runs for STOP.
    expect(mockProcessInboundSms).not.toHaveBeenCalled();
    // STOP took the early-return path before the dedupe insert.
    expect(state.insertedSids.size).toBe(0);
  });

  it("a 10x retry storm of the same SID still results in exactly one pipeline run", async () => {
    const { POST } = await import("@/app/api/webhooks/twilio/sms/route");
    const payload = {
      MessageSid: "SM_storm",
      From: "+15555550100",
      To: "+15125550000",
      Body: "looking in austin",
    };

    await Promise.all(
      Array.from({ length: 10 }, () => POST(makeRequest(payload))),
    );
    await new Promise((res) => setImmediate(res));

    expect(mockProcessInboundSms).toHaveBeenCalledTimes(1);
  });
});
