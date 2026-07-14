import { describe, it, expect, vi, beforeEach } from "vitest";

interface MsgRow { twilioSid: string; leadId: string; brokerageId: string }
interface NotifRow { twilioSid: string; leadId: string; brokerageId: string }
interface BrokerageRow { id: string; twilioFromNumber: string }
interface LeadRow { id: string; brokerageId: string; phone: string }

const state = {
  messages: [] as MsgRow[],
  notificationLogs: [] as NotifRow[],
  brokerages: [] as BrokerageRow[],
  leads: [] as LeadRow[],
  insertedSids: new Set<string>(),
  insertConflictBehavior: "do_nothing" as "do_nothing",
};

vi.mock("@/lib/db", () => {
  function whereExtract(node: any): Map<string, unknown> {
    const out = new Map<string, unknown>();
    function walk(n: any) {
      if (!n) return;
      if (n.__op === "eq") out.set(n.col, n.val);
      else if (n.__op === "and") n.parts.forEach(walk);
    }
    walk(node);
    return out;
  }
  function makeSelectBuilder(table: string, cols?: string[]) {
    const b: any = {
      _filters: new Map<string, unknown>(),
      from() { return b; },
      where(node: any) { b._filters = whereExtract(node); return b; },
      limit() { return b; },
      then(resolve: (rows: any[]) => any) {
        const rows = runSelect(table, b._filters);
        const projected = cols
          ? rows.map((r) => {
              const o: Record<string, unknown> = {};
              for (const c of cols) o[c] = (r as any)[c];
              return o;
            })
          : rows;
        return Promise.resolve(projected).then(resolve);
      },
    };
    return b;
  }

  function runSelect(table: string, filters: Map<string, unknown>): any[] {
    if (table === "messages") {
      const sid = filters.get("twilioSid");
      return state.messages.filter((m) => m.twilioSid === sid);
    }
    if (table === "notification_logs") {
      const sid = filters.get("twilioSid");
      return state.notificationLogs.filter((n) => n.twilioSid === sid);
    }
    if (table === "brokerages") {
      const fn = filters.get("twilioFromNumber");
      return state.brokerages.filter((b) => b.twilioFromNumber === fn);
    }
    if (table === "leads") {
      const brokerageId = filters.get("brokerageId");
      const phone = filters.get("phone");
      return state.leads.filter((l) => l.brokerageId === brokerageId && l.phone === phone);
    }
    return [];
  }

  return {
    db: {
      select(cols?: Record<string, { name?: string }>) {
        const columnsSelected = cols ? Object.keys(cols) : undefined;
        return {
          from(t: any) {
            return makeSelectBuilder(t.__name ?? "", columnsSelected);
          },
        };
      },
      update: () => ({ set: () => ({ where: () => Promise.resolve({ rowCount: 0 }) }) }),
      insert: (table: any) => ({
        values: (vals: any) => ({
          onConflictDoNothing: () => {
            if (table?.__name === "processed_sms_sids") {
              const sid = vals?.sid;
              if (state.insertedSids.has(sid)) return Promise.resolve({ rowCount: 0 });
              state.insertedSids.add(sid);
              return Promise.resolve({ rowCount: 1 });
            }
            return Promise.resolve({ rowCount: 1 });
          },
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
    leads: mkTable("leads", ["id", "brokerageId", "phone", "metadata", "needsActionReason", "conversationState", "ownershipState", "name", "updatedAt"]),
    smsQueue: mkTable("sms_queue", ["twilioSid", "status", "errorMessage", "updatedAt"]),
    messages: mkTable("messages", ["twilioSid", "leadId", "brokerageId", "deliveryStatus", "deliveryUpdatedAt", "deliveryError"]),
    notificationLogs: mkTable("notification_logs", ["twilioSid", "leadId", "brokerageId", "deliveryStatus", "deliveryUpdatedAt", "deliveryError", "status", "errorMessage"]),
    brokerages: mkTable("brokerages", ["id", "twilioFromNumber"]),
    users: mkTable("users", ["id", "phone", "role", "brokerageId", "isActive"]),
    processedSmsSids: mkTable("processed_sms_sids", ["sid"]),
  };
});

vi.mock("drizzle-orm", () => {
  const sqlTag: any = (strings: TemplateStringsArray, ...values: unknown[]) => ({
    __op: "sql",
    strings: Array.from(strings),
    values,
  });
  sqlTag.raw = (s: string) => ({ __op: "sql_raw", s });
  return {
    and: (...parts: any[]) => ({ __op: "and", parts }),
    or: (...parts: any[]) => ({ __op: "or", parts }),
    eq: (col: any, val: any) => ({ __op: "eq", col: col?.__col, val }),
    sql: sqlTag,
  };
});

import { resolveTwilioStatusOwners as resolveOwners } from "@/lib/twilio-status-resolution";

const SID = "SM_alpha";
const LEAD_A = "lead-A";
const LEAD_B = "lead-B";
const BROK = "brok-1";

beforeEach(() => {
  state.messages = [];
  state.notificationLogs = [];
  state.brokerages = [{ id: BROK, twilioFromNumber: "+15125550000" }];
  state.leads = [{ id: LEAD_A, brokerageId: BROK, phone: "+15555550100" }];
  state.insertedSids.clear();
});

describe("twilio status resolveOwners — priority order", () => {
  it("matches messages.twilioSid first", async () => {
    state.messages.push({ twilioSid: SID, leadId: LEAD_A, brokerageId: BROK });
    state.notificationLogs.push({ twilioSid: SID, leadId: LEAD_B, brokerageId: BROK });
    const r = await resolveOwners(SID, "+15555550100");
    expect(r.matchedVia).toBe("messages_sid");
    expect(r.leadId).toBe(LEAD_A);
  });

  it("falls back to notification_logs.twilioSid when messages has no row", async () => {
    state.notificationLogs.push({ twilioSid: SID, leadId: LEAD_B, brokerageId: BROK });
    const r = await resolveOwners(SID, "+15555550100");
    expect(r.matchedVia).toBe("notification_sid");
    expect(r.leadId).toBe(LEAD_B);
  });

  it("returns phone_fallback marker when neither SID matches and a To number is present", async () => {
    const r = await resolveOwners(SID, "+15555550100");
    expect(r.matchedVia).toBe("phone_fallback");
    expect(r.leadId).toBeNull();
    expect(r.brokerageId).toBeNull();
  });

  it("returns 'none' when no SID matches and no To number is present", async () => {
    const r = await resolveOwners(SID, undefined);
    expect(r.matchedVia).toBe("none");
  });
});

describe("twilio status — owner-notify dedupe", () => {
  it("processedSmsSids unique-key claim succeeds once and is rejected on retry", async () => {
    const { db } = await import("@/lib/db");
    const schema = await import("@/lib/db/schema");
    const first = await db
      .insert(schema.processedSmsSids)
      .values({ sid: `status-notify:${SID}` })
      .onConflictDoNothing();
    const second = await db
      .insert(schema.processedSmsSids)
      .values({ sid: `status-notify:${SID}` })
      .onConflictDoNothing();
    expect(first.rowCount).toBe(1);
    expect(second.rowCount).toBe(0);
  });
});
