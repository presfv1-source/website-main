import { describe, it, expect, vi, beforeEach } from "vitest";

interface BrokerageRow {
  id: string;
  messagingPaused: boolean;
  importConsentOverride: boolean;
  assumeConsentForCrmImports: boolean;
  subscriptionStatus?: string | null;
  twilioFromNumber?: string | null;
  twilioMessagingServiceSid?: string | null;
}
interface LeadRow {
  id: string;
  brokerageId: string;
  phone: string;
  source: string;
  optedOut: boolean;
  consentStatus: string | null;
  isTest?: boolean;
}
interface OptOutRow {
  id: string;
  brokerageId: string;
  leadPhone: string;
  sendingNumber: string | null;
  channel: "sms" | "voice";
}

const state = {
  brokerage: null as BrokerageRow | null,
  lead: null as LeadRow | null,
  optOuts: [] as OptOutRow[],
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

  function makeBuilder(table: string, columnsSelected?: string[]) {
    const builder: any = {
      _filters: new Map<string, unknown>(),
      from() { return builder; },
      where(node: any) {
        builder._filters = whereExtract(node);
        return builder;
      },
      limit() { return builder; },
      then(resolve: (rows: any[]) => any) {
        const rows = runSelect(table, builder._filters);
        const projected = columnsSelected
          ? rows.map((r) => {
              const o: Record<string, unknown> = {};
              for (const c of columnsSelected) o[c] = r[c];
              return o;
            })
          : rows;
        return Promise.resolve(projected).then(resolve);
      },
    };
    return builder;
  }

  function runSelect(table: string, filters: Map<string, unknown>): any[] {
    if (table === "brokerages") {
      const id = filters.get("id");
      if (state.brokerage && state.brokerage.id === id) return [state.brokerage];
      return [];
    }
    if (table === "leads") {
      const id = filters.get("id");
      const brokerageId = filters.get("brokerageId");
      if (state.lead && state.lead.id === id && state.lead.brokerageId === brokerageId) {
        return [state.lead];
      }
      return [];
    }
    if (table === "opt_outs") {
      const brokerageId = filters.get("brokerageId");
      const leadPhone = filters.get("leadPhone");
      const channel = filters.get("channel");
      const sendingNumber = filters.get("sendingNumber");
      const sendingNumberIsNull = filters.has("sendingNumber.isNull");
      return state.optOuts.filter((o) => {
        if (o.brokerageId !== brokerageId) return false;
        if (o.leadPhone !== leadPhone) return false;
        if (o.channel !== channel) return false;
        if (sendingNumber != null && o.sendingNumber === sendingNumber) return true;
        if (sendingNumberIsNull && o.sendingNumber == null) return true;
        if (sendingNumber == null && !sendingNumberIsNull) return o.sendingNumber == null;
        return false;
      });
    }
    return [];
  }

  return {
    db: {
      select(cols?: Record<string, { name?: string }>) {
        const columnsSelected = cols ? Object.keys(cols) : undefined;
        let table = "";
        return {
          from(t: any) {
            table = t.__name ?? "";
            return makeBuilder(table, columnsSelected);
          },
        };
      },
      insert: () => ({ values: () => ({ onConflictDoNothing: () => Promise.resolve({ rowCount: 1 }) }) }),
      delete: () => ({ where: () => Promise.resolve() }),
    },
  };
});

vi.mock("@/lib/db/schema", () => {
  const col = (table: string, col: string) => ({ __col: col, __table: table });
  const mkTable = (name: string, cols: string[]) => {
    const t: Record<string, unknown> = { __name: name };
    for (const c of cols) t[c] = col(name, c);
    return t;
  };
  return {
    brokerages: mkTable("brokerages", [
      "id", "messagingPaused", "importConsentOverride", "assumeConsentForCrmImports",
      "subscriptionStatus", "twilioFromNumber", "twilioMessagingServiceSid",
      "timezone", "messagingHoursStart", "messagingHoursEnd",
    ]),
    leads: mkTable("leads", [
      "id", "brokerageId", "phone", "source", "optedOut", "consentStatus", "isTest",
    ]),
    optOuts: mkTable("opt_outs", [
      "id", "brokerageId", "leadPhone", "sendingNumber", "channel", "createdAt", "source",
    ]),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...parts: any[]) => ({ __op: "and", parts }),
  or: (...parts: any[]) => ({ __op: "or", parts }),
  eq: (col: any, val: any) => ({ __op: "eq", col: col?.__col, val }),
  isNull: (col: any) => ({ __op: "isNull", col: col?.__col }),
  sql: { raw: (s: string) => s },
}));

// This suite covers the consent/opt-out gate. The messaging-hours window is a
// separate feature (covered elsewhere); force it open here so the time-of-day
// the test runs at can never flip an "ok" expectation into
// `outside_messaging_hours`.
vi.mock("@/lib/messaging-hours", () => ({
  isWithinMessagingHours: () => true,
}));

import { canSendOutbound } from "@/lib/sms/can-send-outbound";

const BROK_ID = "brok-1";
const LEAD_ID = "lead-1";
const PHONE = "+15555550100";
const SENDER = "+15125550000";

beforeEach(() => {
  state.brokerage = {
    id: BROK_ID,
    messagingPaused: false,
    importConsentOverride: false,
    assumeConsentForCrmImports: false,
    subscriptionStatus: "active",
    twilioFromNumber: SENDER,
    twilioMessagingServiceSid: null,
  };
  state.lead = {
    id: LEAD_ID,
    brokerageId: BROK_ID,
    phone: PHONE,
    source: "sms",
    optedOut: false,
    consentStatus: "opted_in",
    isTest: false,
  };
  state.optOuts = [];
});

describe("canSendOutbound", () => {
  it("allows when everything is healthy", async () => {
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID, sendingNumber: SENDER });
    expect(r.allowed).toBe(true);
    expect(r.reason).toBe("ok");
  });

  it("blocks when brokerage is missing", async () => {
    state.brokerage = null;
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID });
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe("brokerage_not_found");
  });

  it("blocks when messaging is paused", async () => {
    state.brokerage!.messagingPaused = true;
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID });
    expect(r.reason).toBe("messaging_paused");
  });

  it("blocks when lead.optedOut is true", async () => {
    state.lead!.optedOut = true;
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID });
    expect(r.reason).toBe("lead_opted_out");
  });

  it("blocks when a tenant-scoped opt_outs row exists for this sender", async () => {
    state.optOuts.push({
      id: "o1", brokerageId: BROK_ID, leadPhone: PHONE, sendingNumber: SENDER, channel: "sms",
    });
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID, sendingNumber: SENDER });
    expect(r.reason).toBe("tenant_opted_out");
  });

  it("does NOT block when an opt_out is for a DIFFERENT sender", async () => {
    state.optOuts.push({
      id: "o1", brokerageId: BROK_ID, leadPhone: PHONE, sendingNumber: "+19999999999", channel: "sms",
    });
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID, sendingNumber: SENDER });
    expect(r.allowed).toBe(true);
  });

  it("blocks when consentStatus is opted_out", async () => {
    state.lead!.consentStatus = "opted_out";
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID });
    expect(r.reason).toBe("consent_opted_out");
  });

  it("blocks imported lead with unknown consent and override OFF", async () => {
    state.lead!.source = "crm_import";
    state.lead!.consentStatus = "unknown";
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID });
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe("consent_unknown_no_override");
  });

  it("allows imported lead with unknown consent when importConsentOverride is ON", async () => {
    state.lead!.source = "followupboss";
    state.lead!.consentStatus = "unknown";
    state.brokerage!.importConsentOverride = true;
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID });
    expect(r.allowed).toBe(true);
  });

  it("respects legacy assumeConsentForCrmImports flag as override", async () => {
    state.lead!.source = "kvcore";
    state.lead!.consentStatus = "unknown";
    state.brokerage!.assumeConsentForCrmImports = true;
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID });
    expect(r.allowed).toBe(true);
  });

  it("allows non-import sources with unknown consent (e.g. inbound webform)", async () => {
    state.lead!.source = "webform";
    state.lead!.consentStatus = "unknown";
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID });
    expect(r.allowed).toBe(true);
  });

  it("blocks when subscription is canceled", async () => {
    state.brokerage!.subscriptionStatus = "canceled";
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID, sendingNumber: SENDER });
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe("subscription_inactive");
  });

  it("blocks when subscription is past_due", async () => {
    state.brokerage!.subscriptionStatus = "past_due";
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID, sendingNumber: SENDER });
    expect(r.reason).toBe("subscription_inactive");
  });

  it("allows inactive subscription when internalTest is set", async () => {
    state.brokerage!.subscriptionStatus = "inactive";
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID, sendingNumber: SENDER, internalTest: true });
    expect(r.allowed).toBe(true);
  });

  it("allows inactive subscription when the lead is a test lead", async () => {
    state.brokerage!.subscriptionStatus = "canceled";
    state.lead!.isTest = true;
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID, sendingNumber: SENDER });
    expect(r.allowed).toBe(true);
  });

  it("does NOT block when subscription status is blank/unknown", async () => {
    state.brokerage!.subscriptionStatus = null;
    const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID, sendingNumber: SENDER });
    expect(r.allowed).toBe(true);
  });

  it("blocks in production only when A2P is explicitly disabled (kill-switch)", async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevA2p = process.env.A2P_READY;
    const prevMsgSvc = process.env.TWILIO_MESSAGING_SERVICE_SID;
    const prevFrom = process.env.TWILIO_FROM_NUMBER;
    try {
      (process.env as Record<string, string>).NODE_ENV = "production";
      process.env.A2P_READY = "false";
      const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID, sendingNumber: SENDER });
      expect(r.allowed).toBe(false);
      expect(r.reason).toBe("a2p_not_ready");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      if (prevA2p === undefined) delete process.env.A2P_READY; else process.env.A2P_READY = prevA2p;
      if (prevMsgSvc === undefined) delete process.env.TWILIO_MESSAGING_SERVICE_SID; else process.env.TWILIO_MESSAGING_SERVICE_SID = prevMsgSvc;
      if (prevFrom === undefined) delete process.env.TWILIO_FROM_NUMBER; else process.env.TWILIO_FROM_NUMBER = prevFrom;
    }
  });

  it("allows in production when A2P_READY is unset (defaults ON)", async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevA2p = process.env.A2P_READY;
    try {
      (process.env as Record<string, string>).NODE_ENV = "production";
      delete process.env.A2P_READY;
      const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID, sendingNumber: SENDER });
      expect(r.allowed).toBe(true);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      if (prevA2p === undefined) delete process.env.A2P_READY; else process.env.A2P_READY = prevA2p;
    }
  });

  it("blocks when there is no valid sender (no brokerage number/service and no env fallback)", async () => {
    const prevMsgSvc = process.env.TWILIO_MESSAGING_SERVICE_SID;
    const prevFrom = process.env.TWILIO_FROM_NUMBER;
    try {
      delete process.env.TWILIO_MESSAGING_SERVICE_SID;
      delete process.env.TWILIO_FROM_NUMBER;
      state.brokerage!.twilioFromNumber = null;
      state.brokerage!.twilioMessagingServiceSid = null;
      const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID });
      expect(r.allowed).toBe(false);
      expect(r.reason).toBe("no_valid_sender");
    } finally {
      if (prevMsgSvc === undefined) delete process.env.TWILIO_MESSAGING_SERVICE_SID; else process.env.TWILIO_MESSAGING_SERVICE_SID = prevMsgSvc;
      if (prevFrom === undefined) delete process.env.TWILIO_FROM_NUMBER; else process.env.TWILIO_FROM_NUMBER = prevFrom;
    }
  });

  it("opt-out (compliance) wins over no_valid_sender (operational)", async () => {
    const prevMsgSvc = process.env.TWILIO_MESSAGING_SERVICE_SID;
    const prevFrom = process.env.TWILIO_FROM_NUMBER;
    try {
      delete process.env.TWILIO_MESSAGING_SERVICE_SID;
      delete process.env.TWILIO_FROM_NUMBER;
      state.brokerage!.twilioFromNumber = null;
      state.brokerage!.twilioMessagingServiceSid = null;
      state.lead!.optedOut = true;
      const r = await canSendOutbound({ leadId: LEAD_ID, brokerageId: BROK_ID });
      expect(r.reason).toBe("lead_opted_out");
    } finally {
      if (prevMsgSvc === undefined) delete process.env.TWILIO_MESSAGING_SERVICE_SID; else process.env.TWILIO_MESSAGING_SERVICE_SID = prevMsgSvc;
      if (prevFrom === undefined) delete process.env.TWILIO_FROM_NUMBER; else process.env.TWILIO_FROM_NUMBER = prevFrom;
    }
  });
});
