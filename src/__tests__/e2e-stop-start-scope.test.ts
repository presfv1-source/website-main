/**
 * Task #98 — Scenarios 7 & 8.
 *
 * STOP scoping: an inbound STOP from a lead phone via brokerage A's sender
 * MUST suppress messaging only for that (brokerage, sender) pair. Brokerage B
 * with the same lead phone must remain unaffected.
 *
 * START scoping: an inbound START from a lead phone via brokerage A's sender
 * MUST clear only the matching scoped opt-out row. A separate global
 * suppression row (NULL sending_number) for the same (brokerage, phone) MUST
 * remain — START is NOT a global "you can message me again" command.
 *
 * Tests `recordOptOut` + `clearOptOut` directly (the exact functions that the
 * Twilio SMS webhook calls in `applyOptOutScoped`).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

interface OptOutRow {
  id: string;
  brokerageId: string;
  leadPhone: string;
  sendingNumber: string | null;
  channel: "sms" | "voice";
  source: string;
}

const state = {
  optOuts: [] as OptOutRow[],
  nextId: 1,
};

vi.mock("@/lib/db", () => {
  function whereExtract(node: unknown): Map<string, unknown> {
    const out = new Map<string, unknown>();
    function walk(n: any) {
      if (!n) return;
      if (n.__op === "eq") out.set(n.col, n.val);
      else if (n.__op === "and") n.parts.forEach(walk);
      else if (n.__op === "or") n.parts.forEach(walk);
      else if (n.__op === "isNull") out.set(`${n.col}.isNull`, true);
    }
    walk(node);
    return out;
  }

  return {
    db: {
      insert: () => ({
        values: (vals: Partial<OptOutRow>) => ({
          onConflictDoNothing: () => {
            const dupe = state.optOuts.find(
              (o) =>
                o.brokerageId === vals.brokerageId &&
                o.leadPhone === vals.leadPhone &&
                o.sendingNumber === (vals.sendingNumber ?? null) &&
                o.channel === (vals.channel ?? "sms"),
            );
            if (dupe) return Promise.resolve({ rowCount: 0 });
            state.optOuts.push({
              id: `oo-${state.nextId++}`,
              brokerageId: vals.brokerageId!,
              leadPhone: vals.leadPhone!,
              sendingNumber: vals.sendingNumber ?? null,
              channel: vals.channel ?? "sms",
              source: vals.source ?? "stop_keyword",
            });
            return Promise.resolve({ rowCount: 1 });
          },
        }),
      }),
      delete: () => ({
        where: (node: unknown) => {
          const filters = whereExtract(node);
          const before = state.optOuts.length;
          state.optOuts = state.optOuts.filter((o) => {
            if (filters.get("brokerageId") !== o.brokerageId) return true;
            if (filters.get("leadPhone") !== o.leadPhone) return true;
            if (filters.get("channel") !== o.channel) return true;
            if (filters.has("sendingNumber.isNull")) {
              return o.sendingNumber !== null;
            }
            const sendingNumber = filters.get("sendingNumber");
            if (sendingNumber != null) {
              return o.sendingNumber !== sendingNumber;
            }
            return true;
          });
          return Promise.resolve({ rowCount: before - state.optOuts.length });
        },
      }),
      select: () => ({
        from: () => ({
          where: () => ({ limit: () => Promise.resolve([]) }),
        }),
      }),
    },
  };
});

vi.mock("@/lib/db/schema", () => {
  const col = (table: string, c: string) => ({ __col: c, __table: table });
  const mkTable = (name: string, cols: string[]) => {
    const t: Record<string, unknown> = { __name: name };
    for (const c of cols) t[c] = col(name, c);
    return t;
  };
  return {
    brokerages: mkTable("brokerages", ["id"]),
    leads: mkTable("leads", ["id", "brokerageId", "phone"]),
    optOuts: mkTable("opt_outs", [
      "id", "brokerageId", "leadPhone", "sendingNumber", "channel", "source",
    ]),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...parts: unknown[]) => ({ __op: "and", parts }),
  or: (...parts: unknown[]) => ({ __op: "or", parts }),
  eq: (col: any, val: unknown) => ({ __op: "eq", col: col?.__col, val }),
  isNull: (col: any) => ({ __op: "isNull", col: col?.__col }),
  sql: { raw: (s: string) => s },
}));

import { recordOptOut, clearOptOut } from "@/lib/sms/can-send-outbound";

const PHONE = "+15555550100";
const BROK_A = "brok-A";
const BROK_B = "brok-B";
const SENDER_A = "+15125550000";
const SENDER_B = "+18885550000";

beforeEach(() => {
  state.optOuts = [];
  state.nextId = 1;
});

describe("scenario 7 — STOP is scoped to (brokerage, sender), never global", () => {
  it("STOP via brokerage A only suppresses for brokerage A's sender; brokerage B is unaffected", async () => {
    // Lead texts STOP to brokerage A.
    await recordOptOut({
      brokerageId: BROK_A,
      leadPhone: PHONE,
      sendingNumber: SENDER_A,
      channel: "sms",
      source: "stop_keyword",
    });

    // Brokerage A has the row; brokerage B has nothing.
    const rowsA = state.optOuts.filter((o) => o.brokerageId === BROK_A);
    const rowsB = state.optOuts.filter((o) => o.brokerageId === BROK_B);
    expect(rowsA).toHaveLength(1);
    expect(rowsA[0].sendingNumber).toBe(SENDER_A);
    expect(rowsB).toHaveLength(0);
  });

  it("a duplicate STOP from the same (brokerage, sender) pair does NOT create a second row", async () => {
    await recordOptOut({
      brokerageId: BROK_A,
      leadPhone: PHONE,
      sendingNumber: SENDER_A,
      channel: "sms",
      source: "stop_keyword",
    });
    await recordOptOut({
      brokerageId: BROK_A,
      leadPhone: PHONE,
      sendingNumber: SENDER_A,
      channel: "sms",
      source: "stop_keyword",
    });
    expect(state.optOuts).toHaveLength(1);
  });

  it("STOP across two different senders within the same brokerage creates two distinct rows", async () => {
    await recordOptOut({
      brokerageId: BROK_A,
      leadPhone: PHONE,
      sendingNumber: SENDER_A,
      channel: "sms",
    });
    await recordOptOut({
      brokerageId: BROK_A,
      leadPhone: PHONE,
      sendingNumber: SENDER_B,
      channel: "sms",
    });
    expect(state.optOuts).toHaveLength(2);
    const senders = state.optOuts.map((o) => o.sendingNumber).sort();
    expect(senders).toEqual([SENDER_A, SENDER_B].sort());
  });
});

describe("scenario 8 — START / UNSTOP restores only the same scope", () => {
  it("clearOptOut with sendingNumber removes ONLY the (brokerage, phone, sender) row", async () => {
    // Brokerage A has both a sender-scoped and a global suppression row.
    await recordOptOut({ brokerageId: BROK_A, leadPhone: PHONE, sendingNumber: SENDER_A });
    await recordOptOut({ brokerageId: BROK_A, leadPhone: PHONE, sendingNumber: null });
    expect(state.optOuts).toHaveLength(2);

    // Lead texts START to sender A.
    await clearOptOut({
      brokerageId: BROK_A,
      leadPhone: PHONE,
      sendingNumber: SENDER_A,
      channel: "sms",
    });

    // Only the scoped row is gone; the global suppression row remains.
    expect(state.optOuts).toHaveLength(1);
    expect(state.optOuts[0].sendingNumber).toBeNull();
  });

  it("clearOptOut with sendingNumber + clearGlobal=true also clears the NULL-sender row", async () => {
    await recordOptOut({ brokerageId: BROK_A, leadPhone: PHONE, sendingNumber: SENDER_A });
    await recordOptOut({ brokerageId: BROK_A, leadPhone: PHONE, sendingNumber: null });

    await clearOptOut({
      brokerageId: BROK_A,
      leadPhone: PHONE,
      sendingNumber: SENDER_A,
      channel: "sms",
      clearGlobal: true,
    });

    expect(state.optOuts).toHaveLength(0);
  });

  it("START via brokerage A does not restore brokerage B (cross-tenant isolation)", async () => {
    await recordOptOut({ brokerageId: BROK_A, leadPhone: PHONE, sendingNumber: SENDER_A });
    await recordOptOut({ brokerageId: BROK_B, leadPhone: PHONE, sendingNumber: SENDER_B });

    await clearOptOut({
      brokerageId: BROK_A,
      leadPhone: PHONE,
      sendingNumber: SENDER_A,
    });

    // Brokerage B's suppression survives untouched.
    expect(state.optOuts).toHaveLength(1);
    expect(state.optOuts[0].brokerageId).toBe(BROK_B);
  });
});
