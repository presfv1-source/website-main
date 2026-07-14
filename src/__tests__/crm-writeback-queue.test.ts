import { beforeEach, describe, expect, it, vi } from "vitest";

const queueDb = { rows: [] as Array<Record<string, any>> };
const mockExecute = vi.fn();
const mockCaptureException = vi.fn();

vi.mock("@/lib/integrations/crm-writeback", () => ({
  executeCrmWritebackPayload: (payload: unknown) => mockExecute(payload),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
}));

vi.mock("@/lib/db/schema", () => {
  const col = (name: string) => ({ __col: name, name });
  const inboundJobs: Record<string, any> = { __name: "inbound_jobs" };
  for (const name of [
    "id", "channel", "messageSid", "payload", "status", "attempts", "nextAttemptAt",
    "processingStartedAt", "completedAt", "lastError", "brokerageId", "leadId", "createdAt",
  ]) inboundJobs[name] = col(name);
  return { inboundJobs };
});

vi.mock("drizzle-orm", () => ({
  eq: (col: any, val: any) => ({ op: "eq", col: col?.__col, val }),
  and: (...parts: any[]) => ({ op: "and", parts: parts.filter(Boolean) }),
  or: (...parts: any[]) => ({ op: "or", parts: parts.filter(Boolean) }),
  inArray: (col: any, vals: any[]) => ({ op: "inArray", col: col?.__col, vals }),
  isNull: (col: any) => ({ op: "isNull", col: col?.__col }),
  lt: (col: any, val: any) => ({ op: "lt", col: col?.__col, val }),
  lte: (col: any, val: any) => ({ op: "lte", col: col?.__col, val }),
  sql: Object.assign((strings: TemplateStringsArray) => ({ op: "sql", text: strings.raw.join("?") }), {
    raw: (value: string) => value,
  }),
}));

function matches(row: Record<string, any>, cond: any): boolean {
  if (!cond) return true;
  if (cond.op === "eq") return row[cond.col] === cond.val;
  if (cond.op === "and") return cond.parts.every((part: any) => matches(row, part));
  if (cond.op === "or") return cond.parts.some((part: any) => matches(row, part));
  if (cond.op === "inArray") return cond.vals.includes(row[cond.col]);
  if (cond.op === "isNull") return row[cond.col] == null;
  if (cond.op === "lt") return row[cond.col] != null && row[cond.col] < cond.val;
  if (cond.op === "lte") return row[cond.col] != null && row[cond.col] <= cond.val;
  return true;
}

vi.mock("@/lib/db", () => ({
  db: {
    insert: () => ({
      values: (values: Record<string, any>) => ({
        onConflictDoNothing: () => ({
          returning: () => {
            if (queueDb.rows.some((row) => row.messageSid === values.messageSid)) return Promise.resolve([]);
            const row = {
              id: `job-${queueDb.rows.length + 1}`,
              attempts: 0,
              nextAttemptAt: null,
              processingStartedAt: null,
              completedAt: null,
              lastError: null,
              createdAt: new Date(),
              ...values,
            };
            queueDb.rows.push(row);
            return Promise.resolve([{ id: row.id }]);
          },
        }),
      }),
    }),
    update: () => ({
      set: (fields: Record<string, any>) => ({
        where: (cond: any) => {
          const apply = () => {
            const rows = queueDb.rows.filter((row) => matches(row, cond));
            rows.forEach((row) => Object.assign(row, fields));
            return rows;
          };
          return {
            returning: () => Promise.resolve(apply().map((row) => ({ ...row }))),
            then: (resolve: (value: unknown) => unknown) => Promise.resolve(apply()).then(resolve),
          };
        },
      }),
    }),
    select: () => ({
      from: () => ({
        where: (cond: any) => {
          const rows = queueDb.rows.filter((row) => matches(row, cond));
          const chain: any = {
            limit: (limit: number) => Promise.resolve(rows.slice(0, limit)),
            orderBy: () => chain,
            groupBy: () => {
              const counts = new Map<string, number>();
              for (const row of rows) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
              return Promise.resolve(Array.from(counts, ([status, count]) => ({ status, count })));
            },
          };
          return chain;
        },
      }),
    }),
  },
}));

import {
  crmWritebackIdempotencyKey,
  crmWritebackRetryBackoffMs,
  drainCrmWritebackJobs,
  enqueueAndRunCrmWritebackJob,
  retryDeadCrmWritebacks,
  runCrmWritebackJob,
  type CrmWritebackPayload,
} from "@/lib/integrations/crm-writeback-queue";

const payload: CrmWritebackPayload = {
  version: 2,
  leadId: "lead-1",
  brokerageId: "brokerage-1",
  connectionId: "connection-1",
  provider: "followupboss",
  accountId: "account-1",
  label: "status_transition",
  sourceVersion: "2026-07-14T12:00:00.000Z",
  operation: { kind: "status", stage: "qualified" },
};

beforeEach(() => {
  queueDb.rows = [];
  mockExecute.mockReset();
  mockCaptureException.mockClear();
});

describe("CRM write-back durable queue", () => {
  it("uses a stable, payload-sensitive idempotency key", () => {
    const first = crmWritebackIdempotencyKey(payload);
    expect(first).toBe(crmWritebackIdempotencyKey({ ...payload }));
    expect(first).not.toBe(crmWritebackIdempotencyKey({ ...payload, operation: { kind: "status", stage: "closed" } }));
    expect(first).toMatch(/^crm-writeback:[a-f0-9]{64}$/);
  });

  it("dedupes repeated application calls after success", async () => {
    mockExecute.mockResolvedValue(undefined);
    const first = await enqueueAndRunCrmWritebackJob(payload);
    const second = await enqueueAndRunCrmWritebackJob(payload);

    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
    expect(queueDb.rows).toHaveLength(1);
    expect(queueDb.rows[0].status).toBe("completed");
    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  it("persists provider failure, backs off, and succeeds on a due retry", async () => {
    mockExecute.mockRejectedValueOnce(new Error("FUB 503")).mockResolvedValueOnce(undefined);
    const first = await enqueueAndRunCrmWritebackJob(payload);

    expect(first).toMatchObject({ success: false, queued: true });
    expect(queueDb.rows[0]).toMatchObject({ status: "failed", attempts: 1, lastError: "FUB 503" });
    expect(queueDb.rows[0].nextAttemptAt).toBeInstanceOf(Date);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);

    queueDb.rows[0].nextAttemptAt = new Date(Date.now() - 1);
    const retry = await runCrmWritebackJob(queueDb.rows[0].id);
    expect(retry.outcome).toBe("completed");
    expect(queueDb.rows[0].status).toBe("completed");
    expect(mockExecute).toHaveBeenCalledTimes(2);
  });

  it("does not bypass backoff when the same write is requested again", async () => {
    mockExecute.mockRejectedValue(new Error("rate limited"));
    await enqueueAndRunCrmWritebackJob(payload);
    const again = await enqueueAndRunCrmWritebackJob(payload);

    expect(again).toMatchObject({ success: false, queued: true });
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(queueDb.rows[0].attempts).toBe(1);
  });

  it("recovers an orphaned pending job after the pickup cutoff", async () => {
    mockExecute.mockResolvedValue(undefined);
    queueDb.rows.push({
      id: "orphan-1",
      channel: "crm_writeback",
      messageSid: crmWritebackIdempotencyKey(payload),
      payload,
      status: "pending",
      attempts: 0,
      nextAttemptAt: null,
      processingStartedAt: null,
      completedAt: null,
      lastError: null,
      brokerageId: payload.brokerageId,
      leadId: payload.leadId,
      createdAt: new Date(Date.now() - 3 * 60_000),
    });

    const result = await drainCrmWritebackJobs();
    expect(result).toMatchObject({ processed: 1, completed: 1, failed: 0, dead: 0 });
    expect(queueDb.rows[0].status).toBe("completed");
    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  it("allows only one runner to own a processing job", async () => {
    mockExecute.mockResolvedValue(undefined);
    await enqueueAndRunCrmWritebackJob(payload);
    queueDb.rows[0].status = "processing";
    mockExecute.mockClear();

    const result = await runCrmWritebackJob(queueDb.rows[0].id);
    expect(result.outcome).toBe("skipped");
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("fences a stale worker from completing over a newer lease owner", async () => {
    let releaseProvider!: () => void;
    mockExecute.mockImplementation(
      () => new Promise<void>((resolve) => {
        releaseProvider = resolve;
      }),
    );
    queueDb.rows.push({
      id: "lease-1",
      channel: "crm_writeback",
      messageSid: crmWritebackIdempotencyKey(payload),
      payload,
      status: "pending",
      attempts: 0,
      nextAttemptAt: null,
      processingStartedAt: null,
      completedAt: null,
      lastError: null,
      brokerageId: payload.brokerageId,
      leadId: payload.leadId,
      createdAt: new Date(),
    });

    const oldRunner = runCrmWritebackJob("lease-1");
    await vi.waitFor(() => expect(mockExecute).toHaveBeenCalledTimes(1));
    const oldToken = queueDb.rows[0].processingStartedAt as Date;
    const newToken = new Date(oldToken.getTime() + 1_000);
    queueDb.rows[0].status = "processing";
    queueDb.rows[0].processingStartedAt = newToken;
    releaseProvider();

    const result = await oldRunner;
    expect(result.outcome).toBe("skipped");
    expect(queueDb.rows[0].status).toBe("processing");
    expect(queueDb.rows[0].processingStartedAt).toBe(newToken);
  });

  it("uses bounded exponential backoff", () => {
    expect(crmWritebackRetryBackoffMs(1)).toBe(2 * 60_000);
    expect(crmWritebackRetryBackoffMs(4)).toBe(16 * 60_000);
    expect(crmWritebackRetryBackoffMs(10)).toBe(30 * 60_000);
  });

  it("requeues dead write-backs only for the requesting brokerage", async () => {
    for (const [id, brokerageId] of [["dead-1", "brokerage-1"], ["dead-2", "brokerage-2"]]) {
      queueDb.rows.push({
        id,
        channel: "crm_writeback",
        messageSid: `key-${id}`,
        payload,
        status: "dead",
        attempts: 5,
        nextAttemptAt: null,
        processingStartedAt: null,
        completedAt: null,
        lastError: "provider unavailable",
        brokerageId,
        leadId: payload.leadId,
        createdAt: new Date(),
      });
    }

    expect(await retryDeadCrmWritebacks("brokerage-1")).toBe(1);
    expect(queueDb.rows[0]).toMatchObject({ status: "failed", attempts: 0, lastError: null });
    expect(queueDb.rows[0].nextAttemptAt).toBeInstanceOf(Date);
    expect(queueDb.rows[1]).toMatchObject({ status: "dead", attempts: 5 });
  });
});
