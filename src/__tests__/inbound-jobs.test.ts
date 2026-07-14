import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Zero-miss inbound-jobs layer — state machine + alerting contract.
 * In-memory table mock in the style of is-test-lead-safety.test.ts.
 */

const jobsDb = {
  rows: [] as any[],
};

const mockProcessInboundSms = vi.fn();
const mockProcessFubWebhook = vi.fn();
const mockSendInternalAlert = vi.fn(async () => {});
const mockCaptureException = vi.fn();

vi.mock("@/lib/pipeline", () => ({
  processInboundSms: (arg: unknown) => mockProcessInboundSms(arg),
}));

vi.mock("@/lib/integrations/fub-webhook-inbox", () => ({
  processFubWebhookInboxPayload: (arg: unknown) => mockProcessFubWebhook(arg),
}));

vi.mock("@/lib/email", () => ({
  sendInternalAlert: (subject: unknown, body?: unknown, opts?: unknown) =>
    (mockSendInternalAlert as (...a: unknown[]) => Promise<void>)(subject, body, opts),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
  captureMessage: vi.fn(),
}));

vi.mock("@/lib/db/schema", () => {
  const col = (table: string, name: string) => ({ __col: name, __table: table, name });
  const mkTable = (tname: string, cols: string[]) => {
    const t: Record<string, any> = { __name: tname };
    for (const c of cols) t[c] = col(tname, c);
    return t;
  };
  return {
    inboundJobs: mkTable("inbound_jobs", [
      "id", "channel", "messageSid", "payload", "status", "attempts",
      "nextAttemptAt", "processingStartedAt", "completedAt", "lastError",
      "brokerageId", "leadId", "createdAt",
    ]),
  };
});

vi.mock("drizzle-orm", () => ({
  eq: (col: any, val: any) => ({ __op: "eq", col: col?.__col ?? String(col), val }),
  and: (...parts: any[]) => ({ __op: "and", parts: parts.filter(Boolean) }),
  or: (...parts: any[]) => ({ __op: "or", parts: parts.filter(Boolean) }),
  lt: (col: any, val: any) => ({ __op: "lt", col: col?.__col, val }),
  lte: (col: any, val: any) => ({ __op: "lte", col: col?.__col, val }),
  inArray: (col: any, vals: any[]) => ({ __op: "inArray", col: col?.__col, vals }),
  isNull: (col: any) => ({ __op: "isNull", col: col?.__col }),
  sql: Object.assign((s: TemplateStringsArray) => ({ __sql: s.raw.join("?") }), { raw: (s: string) => s }),
  desc: () => ({}),
}));

function rowMatches(row: any, cond: any): boolean {
  if (!cond) return true;
  if (cond.__op === "eq") return row[cond.col] === cond.val;
  if (cond.__op === "inArray") return cond.vals.includes(row[cond.col]);
  if (cond.__op === "and") return cond.parts.every((p: any) => rowMatches(row, p));
  if (cond.__op === "or") return cond.parts.some((p: any) => rowMatches(row, p));
  if (cond.__op === "lt") return row[cond.col] != null && row[cond.col] < cond.val;
  if (cond.__op === "lte") return row[cond.col] != null && row[cond.col] <= cond.val;
  if (cond.__op === "isNull") return row[cond.col] == null;
  return true; // raw sql fragments pass through in the mock
}

vi.mock("@/lib/db", () => ({
  db: {
    insert: () => ({
      values: (vals: any) => ({
        onConflictDoNothing: () => ({
          returning: () => {
            if (jobsDb.rows.some((r) => r.messageSid === vals.messageSid)) {
              return Promise.resolve([]);
            }
            const row = {
              id: `job-${jobsDb.rows.length + 1}`,
              attempts: 0,
              createdAt: new Date(),
              nextAttemptAt: null,
              lastError: null,
              ...vals,
            };
            jobsDb.rows.push(row);
            return Promise.resolve([{ id: row.id }]);
          },
        }),
      }),
    }),
    update: () => ({
      set: (fields: any) => ({
        where: (cond: any) => ({
          returning: (..._args: any[]) => {
            const matched = jobsDb.rows.filter((r) => rowMatches(r, cond));
            matched.forEach((r) => Object.assign(r, fields));
            return Promise.resolve(matched.map((r) => ({ ...r })));
          },
          then: (resolve: any) => {
            const matched = jobsDb.rows.filter((r) => rowMatches(r, cond));
            matched.forEach((r) => Object.assign(r, fields));
            return Promise.resolve(undefined).then(resolve);
          },
        }),
      }),
    }),
    select: (_cols?: any) => ({
      from: () => ({
        where: (cond: any) => {
          const rows = jobsDb.rows.filter((r) => rowMatches(r, cond));
          const chain = {
            orderBy: () => chain,
            limit: (n: number) => Promise.resolve(rows.slice(0, n)),
            groupBy: () =>
              Promise.resolve(
                Object.entries(
                  rows.reduce<Record<string, number>>((acc, r) => {
                    acc[r.status] = (acc[r.status] ?? 0) + 1;
                    return acc;
                  }, {}),
                ).map(([status, count]) => ({ status, count })),
              ),
            then: (resolve: any) => Promise.resolve(rows).then(resolve),
          };
          return chain;
        },
      }),
    }),
  },
}));

import {
  enqueueInboundJob,
  runInboundJob,
  retryBackoffMs,
  getInboundJobBacklog,
  MAX_ATTEMPTS,
} from "@/lib/inbound/jobs";

beforeEach(() => {
  jobsDb.rows = [];
  mockProcessInboundSms.mockReset();
  mockProcessFubWebhook.mockReset();
  mockSendInternalAlert.mockClear();
  mockCaptureException.mockClear();
});

describe("retryBackoffMs", () => {
  it("doubles per attempt and caps at 30 minutes", () => {
    expect(retryBackoffMs(1)).toBe(2 * 60_000);
    expect(retryBackoffMs(2)).toBe(4 * 60_000);
    expect(retryBackoffMs(3)).toBe(8 * 60_000);
    expect(retryBackoffMs(4)).toBe(16 * 60_000);
    expect(retryBackoffMs(5)).toBe(30 * 60_000);
    expect(retryBackoffMs(10)).toBe(30 * 60_000);
  });
});

describe("enqueueInboundJob", () => {
  it("claims a new MessageSid and dedupes a repeat", async () => {
    const first = await enqueueInboundJob({ channel: "sms", messageSid: "SM1", payload: { Body: "hi" } });
    expect(first.outcome).toBe("claimed");
    const second = await enqueueInboundJob({ channel: "sms", messageSid: "SM1", payload: { Body: "hi" } });
    expect(second.outcome).toBe("duplicate");
    expect(jobsDb.rows).toHaveLength(1);
  });
});

describe("runInboundJob", () => {
  it("completes a job when processing succeeds", async () => {
    mockProcessInboundSms.mockResolvedValue({ success: true, leadId: "lead-1", brokerageId: "brok-1" });
    const enq = await enqueueInboundJob({ channel: "sms", messageSid: "SM2", payload: {} });
    if (enq.outcome !== "claimed") throw new Error("expected claim");

    const outcome = await runInboundJob(enq.jobId);
    expect(outcome).toBe("completed");
    const row = jobsDb.rows[0];
    expect(row.status).toBe("completed");
    expect(row.leadId).toBe("lead-1");
    expect(row.brokerageId).toBe("brok-1");
    expect(mockSendInternalAlert).not.toHaveBeenCalled();
  });

  it("processes FUB only from the durable worker and preserves tenant scope", async () => {
    mockProcessFubWebhook.mockResolvedValue({ brokerageId: "brok-fub", processed: 1, results: [] });
    const payload = {
      version: 1,
      brokerageId: "brok-fub",
      event: "peopleCreated",
      notification: { resourceIds: [123] },
      receivedAt: new Date().toISOString(),
    };
    const enq = await enqueueInboundJob({
      channel: "followupboss",
      messageSid: "fub:event-1",
      payload,
      brokerageId: "brok-fub",
    });
    if (enq.outcome !== "claimed") throw new Error("expected claim");

    expect(mockProcessFubWebhook).not.toHaveBeenCalled();
    expect(jobsDb.rows[0].brokerageId).toBe("brok-fub");
    expect(await runInboundJob(enq.jobId)).toBe("completed");
    expect(mockProcessFubWebhook).toHaveBeenCalledWith(payload);
    expect(jobsDb.rows[0].status).toBe("completed");
  });

  it("retains a failed FUB event for canonical backoff and recovery", async () => {
    mockProcessFubWebhook.mockRejectedValue(new Error("FUB resource fetch returned 503"));
    const enq = await enqueueInboundJob({
      channel: "followupboss",
      messageSid: "fub:event-retry",
      payload: {
        version: 1,
        brokerageId: "brok-fub",
        event: "peopleUpdated",
        notification: { resourceIds: [456] },
        receivedAt: new Date().toISOString(),
      },
      brokerageId: "brok-fub",
    });
    if (enq.outcome !== "claimed") throw new Error("expected claim");

    expect(await runInboundJob(enq.jobId)).toBe("failed");
    expect(jobsDb.rows[0]).toMatchObject({
      channel: "followupboss",
      brokerageId: "brok-fub",
      status: "failed",
      attempts: 1,
    });
    expect(jobsDb.rows[0].nextAttemptAt).toBeInstanceOf(Date);
    expect(mockSendInternalAlert).toHaveBeenCalledTimes(1);
  });

  it("records failure with backoff + alerts + Sentry on the FIRST failure", async () => {
    mockProcessInboundSms.mockRejectedValue(new Error("LLM exploded"));
    const enq = await enqueueInboundJob({ channel: "sms", messageSid: "SM3", payload: {} });
    if (enq.outcome !== "claimed") throw new Error("expected claim");

    const outcome = await runInboundJob(enq.jobId);
    expect(outcome).toBe("failed");
    const row = jobsDb.rows[0];
    expect(row.status).toBe("failed");
    expect(row.attempts).toBe(1);
    expect(row.lastError).toContain("LLM exploded");
    expect(row.nextAttemptAt).toBeInstanceOf(Date);
    expect(mockSendInternalAlert).toHaveBeenCalledTimes(1);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
  });

  it("does NOT re-alert on intermediate attempts, then alerts again when the job dies", async () => {
    mockProcessInboundSms.mockRejectedValue(new Error("still broken"));
    const enq = await enqueueInboundJob({ channel: "sms", messageSid: "SM4", payload: {} });
    if (enq.outcome !== "claimed") throw new Error("expected claim");

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      // Reset the job to retryable state the way the drainer would.
      jobsDb.rows[0].status = jobsDb.rows[0].status === "pending" ? "pending" : "failed";
      await runInboundJob(enq.jobId);
    }

    const row = jobsDb.rows[0];
    expect(row.status).toBe("dead");
    expect(row.attempts).toBe(MAX_ATTEMPTS);
    expect(row.nextAttemptAt).toBeNull();
    // Alert on attempt 1 + alert on death = exactly 2.
    expect(mockSendInternalAlert).toHaveBeenCalledTimes(2);
    const deathAlertSubject = (mockSendInternalAlert.mock.calls[1] as unknown[])[0];
    expect(String(deathAlertSubject)).toMatch(/PERMANENTLY FAILED/);
  });

  it("skips a job someone else is already processing (atomic claim)", async () => {
    mockProcessInboundSms.mockResolvedValue({ success: true });
    const enq = await enqueueInboundJob({ channel: "sms", messageSid: "SM5", payload: {} });
    if (enq.outcome !== "claimed") throw new Error("expected claim");

    jobsDb.rows[0].status = "processing"; // simulate another runner holding it
    const outcome = await runInboundJob(enq.jobId);
    expect(outcome).toBe("skipped");
    expect(mockProcessInboundSms).not.toHaveBeenCalled();
  });

  it("completed jobs are terminal — a late duplicate runner cannot re-process", async () => {
    mockProcessInboundSms.mockResolvedValue({ success: true });
    const enq = await enqueueInboundJob({ channel: "sms", messageSid: "SM6", payload: {} });
    if (enq.outcome !== "claimed") throw new Error("expected claim");
    await runInboundJob(enq.jobId);
    mockProcessInboundSms.mockClear();

    const again = await runInboundJob(enq.jobId);
    expect(again).toBe("skipped");
    expect(mockProcessInboundSms).not.toHaveBeenCalled();
  });
});

describe("getInboundJobBacklog", () => {
  it("counts by status", async () => {
    jobsDb.rows = [
      { id: "a", channel: "sms", status: "pending", messageSid: "x1" },
      { id: "b", channel: "sms", status: "failed", messageSid: "x2" },
      { id: "c", channel: "email", status: "failed", messageSid: "x3" },
      { id: "d", channel: "sms", status: "dead", messageSid: "x4" },
      { id: "e", channel: "sms", status: "completed", messageSid: "x5" },
      { id: "f", channel: "crm_writeback", status: "dead", messageSid: "x6" },
    ];
    const backlog = await getInboundJobBacklog();
    expect(backlog).toEqual({ pending: 1, failed: 2, dead: 1, processing: 0 });
  });
});
