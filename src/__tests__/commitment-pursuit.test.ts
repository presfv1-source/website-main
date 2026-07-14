import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------- mocks ----------
const mockSendSms = vi.fn().mockResolvedValue({ sid: "SM_mock" });
const mockInsertMessage = vi.fn().mockResolvedValue({ id: "msg-1" });
const mockRefreshProposedSlotsForLead = vi
  .fn()
  .mockResolvedValue("Here are a few other windows that could work: Tue 3pm, or Wed 9am?");
const mockRunPostQualificationDownstream = vi.fn().mockResolvedValue({ routedAgentId: null, nbaAction: null });
const mockRecordLeadEvent = vi.fn().mockResolvedValue(undefined);
const mockCreateInAppNotificationForBrokerage = vi.fn().mockResolvedValue(undefined);
const mockCanSendOutbound = vi.fn().mockResolvedValue({ allowed: true, reason: "ok" });

vi.mock("@/lib/cron-auth", () => ({ validateCronSecret: vi.fn().mockReturnValue(null) }));
vi.mock("@/lib/cron-heartbeat", () => ({
  withCronHeartbeat: async (_job: string, work: () => Promise<unknown>) => work(),
  isCronOverlapSkipped: () => false,
}));
vi.mock("@/lib/twilio", () => ({ sendSms: (...a: unknown[]) => mockSendSms(...a) }));
vi.mock("@/lib/sms/can-send-outbound", () => ({
  canSendOutbound: (...a: unknown[]) => mockCanSendOutbound(...a),
}));
vi.mock("@/lib/db/queries", () => ({
  insertMessage: (...a: unknown[]) => mockInsertMessage(...a),
}));
vi.mock("@/lib/commitment/confirmation-sms", () => ({
  refreshProposedSlotsForLead: (...a: unknown[]) => mockRefreshProposedSlotsForLead(...a),
}));
vi.mock("@/lib/pipeline/downstream", () => ({
  runPostQualificationDownstream: (...a: unknown[]) => mockRunPostQualificationDownstream(...a),
}));
vi.mock("@/lib/events/lead-events", () => ({
  recordLeadEvent: (...a: unknown[]) => mockRecordLeadEvent(...a),
}));
vi.mock("@/lib/notifications/in-app", () => ({
  createInAppNotificationForBrokerage: (...a: unknown[]) => mockCreateInAppNotificationForBrokerage(...a),
}));

// Drizzle table refs are referenced by identity in the production code's
// `from(table)` calls. Declared inside vi.hoisted so they're initialized
// before vi.mock factories run (vi.mock is hoisted to the top of the file).
const { BROKERAGES_TABLE, LEADS_TABLE, MESSAGES_TABLE, USERS_TABLE } = vi.hoisted(() => ({
  BROKERAGES_TABLE: { __tag: "brokerages" },
  LEADS_TABLE: { __tag: "leads" },
  MESSAGES_TABLE: { __tag: "messages" },
  USERS_TABLE: { __tag: "users" },
}));

vi.mock("@/lib/db/schema", () => ({
  brokerages: BROKERAGES_TABLE,
  leads: LEADS_TABLE,
  messages: MESSAGES_TABLE,
  users: USERS_TABLE,
}));

// db mock — chainable select() that resolves with a different row set
// based on which table the caller asked `from()` for. update() captures
// the .set payload so assertions can inspect the metadata we wrote.
type Row = Record<string, unknown>;
interface DbState {
  brokerages: Row[];
  leads: Row[];
  messagesByLead: Record<string, Row[]>;
  users: Row[];
  // Last update().set(...) payload, keyed by table tag.
  lastUpdate: Record<string, Row | undefined>;
  // All update payloads, in order, for sequence assertions.
  updates: Array<{ table: string; payload: Row }>;
}
const dbState: DbState = {
  brokerages: [],
  leads: [],
  messagesByLead: {},
  users: [],
  lastUpdate: {},
  updates: [],
};

function makeSelectChain(rows: Row[]) {
  // Supports: select().from(t), .where(), .orderBy(), .limit() — all awaitable.
  const thenable = (extra: Record<string, unknown>) => ({
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(rows).then(resolve),
    ...extra,
  });
  const limit = vi.fn().mockResolvedValue(rows);
  const orderBy = vi.fn((..._a: unknown[]) => thenable({ limit }));
  const where = vi.fn((..._a: unknown[]) => thenable({ limit, orderBy }));
  const from = vi.fn((..._a: unknown[]) => thenable({ where, limit, orderBy }));
  return { from };
}

vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn((_fields?: unknown) => {
      // We can't tell which table is being read until `.from(t)` is called.
      // Return a chain whose `from()` picks rows based on the table identity.
      const fromFn = vi.fn((table: { __tag: string }) => {
        if (table === BROKERAGES_TABLE) {
          const chain = makeSelectChain(dbState.brokerages);
          return chain.from(table);
        }
        if (table === LEADS_TABLE) {
          const chain = makeSelectChain(dbState.leads);
          return chain.from(table);
        }
        if (table === USERS_TABLE) {
          const chain = makeSelectChain(dbState.users);
          return chain.from(table);
        }
        if (table === MESSAGES_TABLE) {
          // For messages we need direction-aware behavior. Default to flattened
          // list ordered by createdAt DESC; the production code calls .where()
          // + .orderBy(desc).limit(1) so we just return the most recent of
          // direction "outbound" or "inbound" depending on filter.
          // Heuristic: track per-call alternation isn't reliable, so instead
          // expose the helper via a global var queue.
          const next = MESSAGE_SELECT_QUEUE.shift() ?? [];
          const chain = makeSelectChain(next);
          return chain.from(table);
        }
        return makeSelectChain([]).from(table);
      });
      return { from: fromFn };
    }),
    update: vi.fn((table: { __tag: string }) => {
      // Support both `.set(...).where(...)` (resolves undefined) and
      // `.set(...).where(...).returning(...)` (resolves a stub row array)
      // since the pursuit cron uses conditional `.returning()` for race-safe
      // step-5 escalation.
      const returning = vi.fn().mockResolvedValue([{ id: "stub-id" }]);
      const where = vi.fn((..._a: unknown[]) => {
        const p: Promise<undefined> & { returning?: typeof returning } = Promise.resolve(undefined);
        p.returning = returning;
        return p;
      });
      const set = vi.fn((payload: Row) => {
        dbState.lastUpdate[table.__tag] = payload;
        dbState.updates.push({ table: table.__tag, payload });
        return { where };
      });
      return { set };
    }),
  },
}));

// The cron makes two messages selects per lead (outbound, then inbound).
// We queue rowsets to return in order.
let MESSAGE_SELECT_QUEUE: Row[][] = [];

// ---------- import under test (after mocks) ----------
import { GET } from "@/app/api/cron/commitment-pursuit/route";

function resetState() {
  dbState.brokerages = [];
  dbState.leads = [];
  dbState.users = [];
  dbState.lastUpdate = {};
  dbState.updates = [];
  MESSAGE_SELECT_QUEUE = [];
  mockSendSms.mockClear();
  mockInsertMessage.mockClear();
  mockRefreshProposedSlotsForLead.mockClear();
  mockRunPostQualificationDownstream.mockClear();
  mockRecordLeadEvent.mockClear();
  mockCreateInAppNotificationForBrokerage.mockClear();
  mockCanSendOutbound.mockClear();
  mockCanSendOutbound.mockResolvedValue({ allowed: true, reason: "ok" });
}

function fakeRequest(): Request {
  return new Request("https://example.com/api/cron/commitment-pursuit", {
    headers: { Authorization: "Bearer test" },
  });
}

beforeEach(() => {
  resetState();
});

describe("cron/commitment-pursuit", () => {
  it("fires step 1 soft-check SMS when proposedSlotsAt is 31 minutes old and step is 0", async () => {
    const proposedAt = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    dbState.brokerages = [
      {
        id: "brok-1",
        twilioFromNumber: "+15125550001",
        twilioMessagingServiceSid: null,
        timezone: "America/Chicago",
      },
    ];
    dbState.leads = [
      {
        id: "lead-1",
        brokerageId: "brok-1",
        phone: "+15125559999",
        name: "Test Lead",
        conversationState: "reschedule_requested",
        optedOut: false,
        consentedAt: new Date(),
        assignedAgentId: null,
        aiSummary: null,
        metadata: {
          proposedSlotsAt: proposedAt,
          proposedSlots: [
            { iso: new Date(Date.now() + 60 * 60_000).toISOString(), label: "Tue 3pm CT" },
          ],
        },
      },
    ];
    // No prior messages — both queries return [] so the inbound-newer check skips.
    MESSAGE_SELECT_QUEUE.push([]);
    MESSAGE_SELECT_QUEUE.push([]);

    const res = await GET(fakeRequest() as never);
    const json = (await res.json()) as Record<string, unknown>;

    expect(json.success).toBe(true);
    expect(json.sent).toBe(1);
    expect(json.escalated).toBe(0);
    expect(mockSendSms).toHaveBeenCalledTimes(1);
    const smsArgs = mockSendSms.mock.calls[0]![0] as { body: string; to: string };
    expect(smsArgs.to).toBe("+15125559999");
    expect(smsArgs.body.toLowerCase()).toContain("making sure those times");
    expect(mockInsertMessage).toHaveBeenCalledTimes(1);

    // Persisted metadata must bump the new counter — never reuse ghostRecoveryStep.
    const leadUpdates = dbState.updates.filter((u) => u.table === "leads");
    const lastLeadPayload = leadUpdates[leadUpdates.length - 1]!.payload;
    const meta = lastLeadPayload.metadata as Record<string, unknown>;
    expect(meta.commitmentPursuitStep).toBe(1);
    expect(typeof meta.commitmentPursuitLastSentAt).toBe("string");
    expect(meta.ghostRecoveryStep).toBeUndefined();
  });

  it("skips and resets the pursuit counter when the lead replied after the last outbound", async () => {
    const proposedAt = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    dbState.brokerages = [
      { id: "brok-1", twilioFromNumber: "+15125550001", twilioMessagingServiceSid: null, timezone: "UTC" },
    ];
    dbState.leads = [
      {
        id: "lead-2",
        brokerageId: "brok-1",
        phone: "+15125559998",
        name: "Replier",
        conversationState: "awaiting_commitment",
        optedOut: false,
        consentedAt: new Date(),
        assignedAgentId: null,
        aiSummary: null,
        metadata: { proposedSlotsAt: proposedAt, commitmentPursuitStep: 1 },
      },
    ];
    // Outbound at t-2h, inbound at t-1h (newer). Cron must skip + reset to 0.
    MESSAGE_SELECT_QUEUE.push([{ createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) }]);
    MESSAGE_SELECT_QUEUE.push([{ createdAt: new Date(Date.now() - 1 * 60 * 60 * 1000) }]);

    const res = await GET(fakeRequest() as never);
    const json = (await res.json()) as Record<string, unknown>;

    expect(json.sent).toBe(0);
    expect(json.skipped).toBe(1);
    expect(json.reset).toBe(1);
    expect(mockSendSms).not.toHaveBeenCalled();
    expect(mockInsertMessage).not.toHaveBeenCalled();

    const leadUpdates = dbState.updates.filter((u) => u.table === "leads");
    expect(leadUpdates.length).toBe(1);
    const meta = leadUpdates[0]!.payload.metadata as Record<string, unknown>;
    expect(meta.commitmentPursuitStep).toBe(0);
  });

  it("step 5 final: flips status to needs_action, notifies owner, sends NO 6th SMS", async () => {
    const proposedAt = new Date(Date.now() - 73 * 60 * 60 * 1000).toISOString();
    dbState.brokerages = [
      { id: "brok-1", twilioFromNumber: "+15125550001", twilioMessagingServiceSid: null, timezone: "UTC" },
    ];
    dbState.leads = [
      {
        id: "lead-3",
        brokerageId: "brok-1",
        phone: "+15125559997",
        name: "Ghost",
        conversationState: "awaiting_commitment",
        optedOut: false,
        consentedAt: new Date(),
        assignedAgentId: null,
        aiSummary: "Buying in Austin, 400k.",
        metadata: { proposedSlotsAt: proposedAt, commitmentPursuitStep: 4 },
      },
    ];
    MESSAGE_SELECT_QUEUE.push([{ createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000) }]);
    MESSAGE_SELECT_QUEUE.push([]);

    const res = await GET(fakeRequest() as never);
    const json = (await res.json()) as Record<string, unknown>;

    expect(json.sent).toBe(0);
    expect(json.escalated).toBe(1);

    // No 6th SMS.
    expect(mockSendSms).not.toHaveBeenCalled();
    expect(mockInsertMessage).not.toHaveBeenCalled();

    // Status + needsActionReason flipped on the lead row.
    const leadUpdates = dbState.updates.filter((u) => u.table === "leads");
    expect(leadUpdates.length).toBe(1);
    const payload = leadUpdates[0]!.payload;
    expect(payload.status).toBe("needs_action");
    expect(payload.needsActionReason).toBe("no_lead_response");
    const meta = payload.metadata as Record<string, unknown>;
    expect(meta.commitmentPursuitStep).toBe(5);

    // Owner notification + event + downstream all fired exactly once.
    expect(mockCreateInAppNotificationForBrokerage).toHaveBeenCalledTimes(1);
    const notifyArgs = mockCreateInAppNotificationForBrokerage.mock.calls[0]![0] as {
      roles: string[];
      type: string;
      leadId: string;
    };
    expect(notifyArgs.roles).toEqual(["owner"]);
    expect(notifyArgs.type).toBe("escalation");
    expect(notifyArgs.leadId).toBe("lead-3");

    expect(mockRecordLeadEvent).toHaveBeenCalledTimes(1);
    const eventArgs = mockRecordLeadEvent.mock.calls[0]![0] as { type: string; metadata: Record<string, unknown> };
    expect(eventArgs.type).toBe("owner.escalated");
    expect(eventArgs.metadata.reason).toBe("commitment_pursuit_exhausted");

    expect(mockRunPostQualificationDownstream).toHaveBeenCalledTimes(1);
    const dsArgs = mockRunPostQualificationDownstream.mock.calls[0]![0] as { escalated: boolean };
    expect(dsArgs.escalated).toBe(true);
  });
});
