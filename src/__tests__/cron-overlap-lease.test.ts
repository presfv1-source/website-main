import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  activeLease: false,
  recoveredStale: 0,
  insertedRuns: 0,
  finishes: [] as Array<Record<string, unknown>>,
}));

function selectBuilder(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  const builder: Record<string, unknown> = {};
  builder.from = () => builder;
  builder.where = () => builder;
  builder.orderBy = () => builder;
  builder.limit = () => promise;
  return builder;
}

const tx = {
  execute: vi.fn().mockResolvedValue([]),
  select: () => selectBuilder(state.activeLease ? [{ id: "active-run" }] : []),
  update: () => ({
    set: () => ({
      where: async () => {
        state.recoveredStale += 1;
        return [];
      },
    }),
  }),
  insert: () => ({
    values: () => ({
      returning: async () => {
        state.insertedRuns += 1;
        return [{ id: `run-${state.insertedRuns}` }];
      },
    }),
  }),
};

vi.mock("@/lib/db", () => ({
  db: {
    transaction: (callback: (value: typeof tx) => Promise<unknown>) => callback(tx),
    update: () => ({
      set: (patch: Record<string, unknown>) => ({
        where: async () => {
          state.finishes.push(patch);
        },
      }),
    }),
  },
}));

import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";

describe("cross-process cron run lease", () => {
  beforeEach(() => {
    state.activeLease = false;
    state.recoveredStale = 0;
    state.insertedRuns = 0;
    state.finishes = [];
    vi.clearAllMocks();
  });

  it("skips business logic when another fresh run owns the job", async () => {
    state.activeLease = true;
    const work = vi.fn().mockResolvedValue({ processed: 1 });

    const result = await withCronHeartbeat("inbound-jobs", work);

    expect(isCronOverlapSkipped(result)).toBe(true);
    expect(work).not.toHaveBeenCalled();
    expect(state.insertedRuns).toBe(0);
    expect(state.finishes).toHaveLength(0);
  });

  it("recovers stale unfinished evidence, runs once, and records success", async () => {
    const result = await withCronHeartbeat("inbound-jobs", async () => ({ processed: 3 }));

    expect(result).toEqual({ processed: 3 });
    expect(state.recoveredStale).toBe(1);
    expect(state.insertedRuns).toBe(1);
    expect(state.finishes).toHaveLength(1);
    expect(state.finishes[0]).toMatchObject({ ok: true, detail: { processed: 3 } });
  });

  it("records a failed finish and rethrows the worker error", async () => {
    await expect(
      withCronHeartbeat("inbound-jobs", async () => {
        throw new Error("forced processing failure");
      }),
    ).rejects.toThrow("forced processing failure");

    expect(state.finishes).toHaveLength(1);
    expect(state.finishes[0]).toMatchObject({
      ok: false,
      detail: { error: "forced processing failure" },
    });
  });
});
