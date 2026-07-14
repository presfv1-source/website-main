import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  rows: [] as Array<{
    id: string;
    brokerageId: string;
    leadId: string | null;
    toNumber: string;
    fromNumber: string;
    body: string;
    status: string;
    retryCount: number;
    maxRetries: number;
    nextRetryAt: Date;
    errorMessage: string | null;
    twilioSid: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>,
  sendSms: vi.fn(),
  selectBarrierSize: 1,
  candidateSelects: 0,
  selectWaiters: [] as Array<() => void>,
}));

vi.mock("@/lib/twilio", () => ({
  sendSms: (...args: unknown[]) => harness.sendSms(...args),
}));

vi.mock("@/lib/sms/can-send-outbound", () => ({
  canSendOutbound: vi.fn().mockResolvedValue({ allowed: true }),
}));

vi.mock("@/lib/db/schema", () => {
  const table = (name: string, columns: string[]) => {
    const value: Record<string, unknown> = { __name: name };
    for (const column of columns) {
      value[column] = { __column: column, __table: name };
    }
    return value;
  };
  return {
    smsQueue: table("sms_queue", [
      "id", "brokerageId", "leadId", "toNumber", "fromNumber", "body",
      "status", "retryCount", "maxRetries", "nextRetryAt", "errorMessage",
      "twilioSid", "createdAt", "updatedAt",
    ]),
    leads: table("leads", ["id", "isTest"]),
    brokerages: table("brokerages", ["id", "sendTestTrafficToRealNumbers"]),
  };
});

type Condition =
  | { op: "eq"; column: string; value: unknown }
  | { op: "lte"; column: string; value: unknown }
  | { op: "in"; column: string; values: unknown[] }
  | { op: "and"; parts: Condition[] };

vi.mock("drizzle-orm", () => ({
  eq: (column: { __column: string }, value: unknown): Condition => ({
    op: "eq", column: column.__column, value,
  }),
  lte: (column: { __column: string }, value: unknown): Condition => ({
    op: "lte", column: column.__column, value,
  }),
  gte: (column: { __column: string }, value: unknown) => ({
    op: "gte", column: column.__column, value,
  }),
  inArray: (column: { __column: string }, values: unknown[]): Condition => ({
    op: "in", column: column.__column, values,
  }),
  and: (...parts: Condition[]): Condition => ({ op: "and", parts }),
  sql: Object.assign(() => ({}), { raw: (value: string) => value }),
}));

function comparable(value: unknown): unknown {
  return value instanceof Date ? value.getTime() : value;
}

function matches(row: Record<string, unknown>, condition?: Condition): boolean {
  if (!condition) return true;
  if (condition.op === "and") return condition.parts.every((part) => matches(row, part));
  const actual = row[condition.column];
  if (condition.op === "eq") return comparable(actual) === comparable(condition.value);
  if (condition.op === "lte") {
    if (actual == null) return false;
    return Number(comparable(actual)) <= Number(comparable(condition.value));
  }
  return condition.values.some((value) => comparable(actual) === comparable(value));
}

vi.mock("@/lib/db", () => ({
  db: {
    select() {
      let source = "";
      let condition: Condition | undefined;
      const builder = {
        from(table: { __name: string }) {
          source = table.__name;
          return builder;
        },
        where(value: Condition) {
          condition = value;
          return builder;
        },
        async limit(limit: number) {
          if (source !== "sms_queue") return [];
          // Snapshot before either worker can claim. This reproduces the exact
          // race: both drainers see the same pending candidate.
          const snapshot = harness.rows
            .filter((row) => matches(row as unknown as Record<string, unknown>, condition))
            .slice(0, limit)
            .map((row) => ({ ...row }));
          harness.candidateSelects++;
          if (harness.selectBarrierSize > 1) {
            await new Promise<void>((resolve) => {
              harness.selectWaiters.push(resolve);
              if (harness.candidateSelects >= harness.selectBarrierSize) {
                const waiters = harness.selectWaiters.splice(0);
                for (const release of waiters) release();
              }
            });
          }
          return snapshot;
        },
      };
      return builder;
    },
    update(table: { __name: string }) {
      return {
        set(fields: Record<string, unknown>) {
          return {
            where(condition: Condition) {
              let result: Array<Record<string, unknown>> | null = null;
              const execute = () => {
                if (result) return result;
                result = [];
                if (table.__name !== "sms_queue") return result;
                for (const row of harness.rows) {
                  if (!matches(row as unknown as Record<string, unknown>, condition)) continue;
                  Object.assign(row, fields);
                  result.push({ ...row });
                }
                return result;
              };
              return {
                returning: (projection?: Record<string, { __column: string }>) => {
                  const rows = execute();
                  if (!projection) return Promise.resolve(rows);
                  return Promise.resolve(rows.map((row) => Object.fromEntries(
                    Object.entries(projection).map(([key, column]) => [key, row[column.__column]]),
                  )));
                },
                then: (resolve: (value: undefined) => unknown, reject?: (reason: unknown) => unknown) =>
                  Promise.resolve().then(() => {
                    execute();
                    return undefined;
                  }).then(resolve, reject),
              };
            },
          };
        },
      };
    },
    insert: () => ({ values: () => ({ returning: () => Promise.resolve([]) }) }),
  },
}));

import { processRetryQueue } from "@/lib/sms-queue";

function queueRow(status = "pending", nextRetryAt = new Date(Date.now() - 1_000)) {
  const now = new Date();
  return {
    id: "queue-1",
    brokerageId: "brokerage-1",
    leadId: null,
    toNumber: "+14155550100",
    fromNumber: "+14155550200",
    body: "Retry me",
    status,
    retryCount: 0,
    maxRetries: 3,
    nextRetryAt,
    errorMessage: null,
    twilioSid: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe("SMS retry queue database lease", () => {
  beforeEach(() => {
    harness.rows.length = 0;
    harness.selectBarrierSize = 1;
    harness.candidateSelects = 0;
    harness.selectWaiters.length = 0;
    harness.sendSms.mockReset();
    harness.sendSms.mockResolvedValue({ queued: true, sid: "SM-atomic" });
  });

  it("allows only one provider send when two drainers select the same row", async () => {
    harness.rows.push(queueRow());
    harness.selectBarrierSize = 2;

    const results = await Promise.all([processRetryQueue(), processRetryQueue()]);

    expect(harness.sendSms).toHaveBeenCalledTimes(1);
    expect(results.reduce((sum, result) => sum + result.processed, 0)).toBe(1);
    expect(results.reduce((sum, result) => sum + result.succeeded, 0)).toBe(1);
    expect(harness.rows[0]).toMatchObject({
      status: "sent",
      twilioSid: "SM-atomic",
    });
  });

  it("recovers an expired processing lease after a killed worker", async () => {
    harness.rows.push(queueRow("processing", new Date(Date.now() - 1_000)));

    const result = await processRetryQueue();

    expect(result).toEqual({ processed: 1, succeeded: 1, failed: 0 });
    expect(harness.sendSms).toHaveBeenCalledTimes(1);
    expect(harness.rows[0].status).toBe("sent");
  });

  it("preserves retry count and backoff after a claimed send fails", async () => {
    harness.rows.push(queueRow());
    harness.sendSms.mockRejectedValueOnce(new Error("temporary provider error"));
    const before = Date.now();

    const result = await processRetryQueue();

    expect(result).toEqual({ processed: 1, succeeded: 0, failed: 0 });
    expect(harness.rows[0].status).toBe("retry");
    expect(harness.rows[0].retryCount).toBe(1);
    expect(harness.rows[0].errorMessage).toBe("temporary provider error");
    expect(harness.rows[0].nextRetryAt.getTime()).toBeGreaterThanOrEqual(before + 30_000);
  });
});
