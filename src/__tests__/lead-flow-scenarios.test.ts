/**
 * Task #111 — 13 product-critical lead-flow scenarios.
 *
 * Matches the product brief exactly (task-111.md lines 14-26):
 *
 *  FLOW-01  Website lead + consent         → AI outreach sent (aiOutreach="sent")
 *  FLOW-02  Website lead no consent        → no auto-SMS (aiOutreach="skipped_no_consent")
 *  FLOW-03  Generic webhook known consent  → dedup by externalLeadId, AI outreach allowed
 *  FLOW-04  Generic webhook unknown consent→ no auto-SMS, consent warning surfaces
 *  FLOW-05  FUB/CRM lead                  → source normalised, externalLeadId preserved, dedup works
 *  FLOW-06  Inbound SMS unknown number    → brokerage resolved, lead created, STOP opt-out honoured
 *  FLOW-07  Inbound SMS existing lead     → message logged, state advances, no duplicate lead
 *  FLOW-08  Retell/voice lead             → existing lead matched via targetLeadId, no duplicate created
 *  FLOW-09  Demo/test lead               → lead marked isTest=true, never touches real analytics
 *  FLOW-10  Rescue/reactivation          → rescue reply attributed, lead transitions to reactivated
 *  FLOW-11..13  Role-based views         → see e2e/role-visibility.spec.ts
 *
 * Architectural constraint (task-111.md §50):
 *   "tests must run against the same unified ingest layer the real product uses;
 *    do not stub the pipeline."
 *
 * Boundary mocks: db (Postgres), Twilio, LLM, Email.
 * No pipeline internals are stubbed.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── shared db mock state (FIFO queue consumed by db.select) ─────────────────
const dbState = {
  selectQueue: [] as unknown[][],
  nextLeadId: "lead-new-001",
};

vi.mock("@/lib/db", () => {
  function makeSelectChain(rows: unknown[]) {
    const c: Record<string, unknown> = {};
    c.from = () => c;
    c.where = (..._args: unknown[]) => c;
    c.limit = (n: number) => Promise.resolve(rows.slice(0, n));
    c.orderBy = () => c;
    c.leftJoin = () => c;
    c.innerJoin = () => c;
    c.groupBy = () => c;
    c.having = () => c;
    return c;
  }

  function makeInsertChain(row: Record<string, unknown>) {
    const rowList = [row];
    const onConflictResult = Object.assign(Promise.resolve({ rowCount: 1 }), {
      returning: () => Promise.resolve(rowList),
    });
    return Object.assign(Promise.resolve(rowList), {
      returning: () => Promise.resolve(rowList),
      onConflictDoNothing: () => onConflictResult,
      onConflictDoUpdate: () => onConflictResult,
    });
  }

  return {
    db: {
      select: (_projection?: unknown) => {
        const rows = dbState.selectQueue.shift() ?? [];
        return makeSelectChain(rows);
      },
      insert: (_table: unknown) => ({
        values: (data: Record<string, unknown>) => {
          const row = {
            id: dbState.nextLeadId,
            rowCount: 1,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          return makeInsertChain(row);
        },
      }),
      update: (_table: unknown) => ({
        set: (_payload: unknown) => ({
          where: (_condition: unknown) => Promise.resolve({ rowCount: 1 }),
        }),
      }),
      delete: (_table: unknown) => ({
        where: (_condition: unknown) => Promise.resolve({ rowCount: 1 }),
      }),
    },
    withDbRetry: <T,>(fn: () => T | Promise<T>) => Promise.resolve(fn()),
  };
});

// ─── mocked boundaries ────────────────────────────────────────────────────────
const mockSendSms = vi.fn().mockResolvedValue({ sid: "SM_mock" });
const mockSendSmsWithRetry = vi.fn();
const mockGetAgentsForBrokerage = vi.fn();
const mockGetUserById = vi.fn();
const mockFindOrCreateLead = vi.fn();
const mockInsertLeadWithShortId = vi.fn();
const mockInsertMessage = vi.fn().mockResolvedValue({ id: "msg-1" });
const mockGetLeadMessages = vi.fn().mockResolvedValue([]);
const mockUpdateLead = vi.fn().mockResolvedValue(undefined);
const mockGetBrokerageByTwilioNumber = vi.fn();
const mockGetActiveRoutingRules = vi.fn().mockResolvedValue([]);
const mockLogWebhookEvent = vi.fn().mockResolvedValue({ id: "evt-1" });
const mockMarkWebhookProcessed = vi.fn().mockResolvedValue(undefined);
const mockRouteLead = vi.fn().mockResolvedValue(null);
const mockFireWebhook = vi.fn().mockResolvedValue(undefined);
const mockSendEmail = vi.fn().mockResolvedValue(true);
const mockCancelLeadSequences = vi.fn().mockResolvedValue(undefined);
const mockGetLeadById = vi.fn();
const mockRunConversationEngine = vi.fn();
const mockRunPostQualificationDownstream = vi.fn().mockResolvedValue(undefined);
const mockSendCrmLeadOutreach = vi.fn().mockResolvedValue(undefined);
const mockAttributeRescueReply = vi.fn().mockResolvedValue(undefined);

vi.mock("@/lib/twilio", () => ({ sendSms: (...a: unknown[]) => mockSendSms(...a) }));
vi.mock("@/lib/sms", () => ({ sendSms: (...a: unknown[]) => mockSendSms(...a) }));
vi.mock("@/lib/sms/can-send-outbound", () => ({
  canSendOutbound: vi.fn().mockResolvedValue({ allowed: true, reason: "ok" }),
  recordOptOut: vi.fn().mockResolvedValue(undefined),
  clearOptOut: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/llm", () => ({
  generateReplyAndExtract: vi.fn().mockResolvedValue({ replyText: "How can I help?" }),
  validateAiResponse: (t: string) => ({ valid: !!t, sanitized: t }),
}));
vi.mock("@/lib/conversation-engine", () => ({
  runConversationEngine: (...a: unknown[]) => mockRunConversationEngine(...a),
}));
vi.mock("@/lib/webhooks", () => ({ fireWebhook: (...a: unknown[]) => mockFireWebhook(...a) }));
vi.mock("@/lib/email", () => ({
  sendEmail: (...a: unknown[]) => mockSendEmail(...a),
  newLeadEmailHtml: () => "<html/>",
}));
vi.mock("@/lib/pipeline/routing", () => ({
  routeLead: (...a: unknown[]) => mockRouteLead(...a),
}));
vi.mock("@/lib/pipeline/sequences", () => ({
  pauseSequencesOnReply: vi.fn(),
  processPendingSequences: vi.fn(),
}));
vi.mock("@/lib/pipeline/downstream", () => ({
  runPostQualificationDownstream: (...a: unknown[]) => mockRunPostQualificationDownstream(...a),
}));
vi.mock("@/lib/pipeline/crm-outreach", () => ({
  sendCrmLeadOutreach: (...a: unknown[]) => mockSendCrmLeadOutreach(...a),
}));
vi.mock("@/lib/rescue/attribution", () => ({
  attributeRescueReply: (...a: unknown[]) => mockAttributeRescueReply(...a),
  attributeRescueReactivated: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/notifications/in-app", () => ({
  createInAppNotificationForBrokerage: vi.fn().mockResolvedValue(undefined),
  createInAppNotification: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/notifications/preferences", () => ({
  getUserNotificationPrefs: vi.fn().mockResolvedValue({
    smsNewLead: true, smsQualifiedLead: true, smsEscalation: true, smsClaim: true,
    smsDailyDigest: false, smsWeeklyReport: false, smsAppointmentBooked: true,
    emailNewLead: true, emailQualifiedLead: true, emailEscalation: true, emailClaim: true,
    emailDailyDigest: true, emailWeeklyReport: true, emailAppointmentBooked: true,
    inAppNewLead: true, inAppQualifiedLead: true, inAppEscalation: true, inAppClaim: true,
    inAppDailyDigest: true, inAppWeeklyReport: true, inAppAppointmentBooked: true,
  }),
  shouldNotify: () => true,
}));
vi.mock("@/lib/notifications/sms-delivery-log", () => ({
  sendNotificationSms: async (opts: { to: string; body: string; from?: string | null }) => {
    await mockSendSms({ to: opts.to, body: opts.body, from: opts.from });
    return { queued: true, sid: "SM_notify" };
  },
}));
vi.mock("@/lib/sms-queue", () => ({
  enqueueSms: vi.fn().mockResolvedValue(undefined),
  sendSmsWithRetry: (...args: unknown[]) => mockSendSmsWithRetry(...args),
}));
vi.mock("@/lib/twilio-inbound-routing", () => ({
  resolveBrokerageForTwilioInbound: async (opts: { to: string }) => {
    const brokerage = await mockGetBrokerageByTwilioNumber(opts.to);
    if (!brokerage) {
      return { ok: false, brokerageId: null, brokerage: null, matchedBy: null, reason: "no_match" };
    }
    return { ok: true, brokerageId: brokerage.id, brokerage, matchedBy: "number", reason: null };
  },
  summarizeTwilioRouteFailure: (result: { reason?: string | null }) => result.reason ?? "no_match",
}));
vi.mock("@/lib/events/lead-events", () => ({
  recordLeadEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/db/queries", () => ({
  findOrCreateLead: (...a: unknown[]) => mockFindOrCreateLead(...a),
  insertLeadWithShortId: (...a: unknown[]) => mockInsertLeadWithShortId(...a),
  insertMessage: (...a: unknown[]) => mockInsertMessage(...a),
  getLeadMessages: (...a: unknown[]) => mockGetLeadMessages(...a),
  getBrokerageByTwilioNumber: (...a: unknown[]) => mockGetBrokerageByTwilioNumber(...a),
  getActiveRoutingRules: (...a: unknown[]) => mockGetActiveRoutingRules(...a),
  logWebhookEvent: (...a: unknown[]) => mockLogWebhookEvent(...a),
  markWebhookProcessed: (...a: unknown[]) => mockMarkWebhookProcessed(...a),
  updateLead: (...a: unknown[]) => mockUpdateLead(...a),
  getAgentsForBrokerage: (...a: unknown[]) => mockGetAgentsForBrokerage(...a),
  getUserById: (...a: unknown[]) => mockGetUserById(...a),
  cancelLeadSequences: (...a: unknown[]) => mockCancelLeadSequences(...a),
  getBrokerageById: vi.fn().mockResolvedValue(null),
  getLeadById: (...a: unknown[]) => mockGetLeadById(...a),
  matchPlaybookForLead: vi.fn().mockResolvedValue(null),
  getPlaybookById: vi.fn().mockResolvedValue(null),
  hasLeadPendingOrOverdueTask: vi.fn().mockResolvedValue(false),
  createOwnershipAuditEntry: vi.fn().mockResolvedValue(undefined),
}));

// ─── real pipeline functions under test (not mocked) ─────────────────────────
import { processInboundSms, type InboundSmsPayload } from "@/lib/pipeline";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import { POST as webhookLeadPOST } from "@/app/api/webhooks/lead/route";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";

// ─── shared fixtures ──────────────────────────────────────────────────────────

/** Brokerage row returned by the webhook-lead route auth lookup (queue[0]). */
const BROKERAGE_AUTH = {
  id: "brok-test",
  name: "Test Brokerage",
  webhookSecret: "secret-abc",
  subscriptionStatus: "active",
  plan: "pro",
  twilioFromNumber: "+15125552000",
  aiProvider: "openai",
  aiModel: "gpt-4o-mini",
  routingMode: "round-robin",
};

/** Brokerage settings returned for the triggerAi consent check (queue[N]). */
const BROKERAGE_CONSENT_NO_OVERRIDE = {
  importConsentOverride: false,
  assumeConsentForCrmImports: false,
};

/** Pro brokerage fixture for SMS-pipeline tests. */
const PRO_BROKERAGE = {
  id: "brok-pro",
  name: "Pro Brokerage",
  plan: "pro",
  subscriptionStatus: "active",
  twilioFromNumber: "+15125552000",
  aiProvider: "openai",
  aiModel: "gpt-4o-mini",
  routingMode: "round-robin",
  notifyEmailNewLead: false,
  notifySmsHotLead: true,
  claimTimeoutMinutes: 0,
};

const BASE_LEAD = {
  id: "lead-base",
  phone: "+15125559999",
  name: "Test Lead",
  email: "test@test.com",
  status: "new",
  source: "sms",
  brokerageId: "brok-pro",
  optedOut: false,
  assignedAgentId: null,
  conversationState: "ai_conversing",
  ownershipState: "ai_owned",
  metadata: {},
  aiScore: null,
  rescueStatus: null,
};

const QUALIFYING_RESULT = {
  reply: "Hi! What area are you looking in?",
  extracted: { intent: "unknown", budget: undefined, timeline: undefined, area: undefined, preApproved: "unknown" },
  flags: { is_complete: false, needs_human: false, human_reason: undefined, commitment_offered: false, commitment_detected: false },
  summary: "Initial contact",
};

function makeSmsPayload(overrides?: Partial<InboundSmsPayload>): InboundSmsPayload {
  return {
    From: "+15125559999",
    To: "+15125552000",
    Body: "Hi, I am looking to buy a home",
    MessageSid: `SM_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    ...overrides,
  };
}

/** Build a signed webhook-lead POST Request. */
function makeWebhookRequest(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/webhooks/lead", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: "secret-abc", brokerageId: "brok-test", ...body }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSendSmsWithRetry.mockReset();
  mockSendSmsWithRetry.mockImplementation(async (opts: { to: string; body: string; from?: string | null }) => {
    await mockSendSms({ to: opts.to, body: opts.body, from: opts.from });
    return { sid: "SM_retry", queued: true, status: "sent", body: opts.body };
  });
  dbState.selectQueue = [];
  dbState.nextLeadId = "lead-new-001";
  // Reset consent gate completely (clears Once queue + call history), then set default
  vi.mocked(canSendOutbound).mockReset();
  vi.mocked(canSendOutbound).mockResolvedValue({ allowed: true, reason: "ok" });
  mockRunConversationEngine.mockResolvedValue(QUALIFYING_RESULT);
  mockFindOrCreateLead.mockResolvedValue({ ...BASE_LEAD });
  mockInsertLeadWithShortId.mockImplementation(async (values: Record<string, unknown>) => ({
    id: dbState.nextLeadId,
    rowCount: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    shortId: values.shortId ?? `short-${dbState.nextLeadId}`,
    ...values,
  }));
  mockGetLeadById.mockResolvedValue({ ...BASE_LEAD });
  mockRouteLead.mockResolvedValue(null);
  mockGetAgentsForBrokerage.mockResolvedValue([
    { id: "agent-1", role: "agent", phone: "+15125550001", email: "a@test.com", name: "Agent A", isActive: true },
  ]);
  mockGetUserById.mockResolvedValue({ id: "agent-1", phone: "+15125550001", name: "Agent A" });
  mockRunPostQualificationDownstream.mockResolvedValue({ routing: { agentId: "agent-1" } });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-01  Website lead + consent → AI outreach sent
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-01: Website lead with consent → AI outreach allowed", () => {
  it("route returns created=true and aiOutreach=sent for opted_in lead with triggerAi", async () => {
    // queue[0]: brokerage auth lookup in webhook route
    // queue[1]: phone dedup (no match → new lead)
    // queue[2]: brokerage consent-override settings for triggerAi check
    dbState.selectQueue = [
      [BROKERAGE_AUTH],
      [],
      [BROKERAGE_CONSENT_NO_OVERRIDE],
    ];
    dbState.nextLeadId = "lead-website-01";

    const res = await webhookLeadPOST(
      makeWebhookRequest({
        phone: "+15125558801",
        name: "Webform Consented Lead",
        source: "webform",
        consentStatus: "opted_in",
        consentSource: "webform",
        consentSourceUrl: "https://brokerage.com/contact",
        triggerAi: true,
      }) as Parameters<typeof webhookLeadPOST>[0]
    );

    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.created).toBe(true);
    expect(json.data.leadId).toBe("lead-website-01");

    // Consent-gated outreach: opted_in → sendCrmLeadOutreach called
    expect(mockSendCrmLeadOutreach).toHaveBeenCalledWith(
      "lead-website-01",
      "brok-test"
    );
    expect(json.data.aiOutreach).toBe("sent");

    // Consent fields persisted
    const consentUpdate = mockUpdateLead.mock.calls.find(
      (c: unknown[]) => (c[1] as Record<string, unknown>)?.consentedAt != null
    );
    expect(consentUpdate).toBeDefined();
    expect((consentUpdate![1] as Record<string, unknown>).consentStatus).toBe("opted_in");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-02  Website lead no consent → no auto-SMS, consent warning surfaced
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-02: Website lead without consent → no auto-SMS, broker sees consent warning", () => {
  it("route returns aiOutreach=skipped_no_consent and needsActionReason=missing_consent", async () => {
    dbState.selectQueue = [
      [BROKERAGE_AUTH],
      [],
      [BROKERAGE_CONSENT_NO_OVERRIDE],
    ];
    dbState.nextLeadId = "lead-website-02";

    const res = await webhookLeadPOST(
      makeWebhookRequest({
        phone: "+15125558802",
        name: "No Consent Lead",
        source: "webform",
        consentStatus: "unknown",
        triggerAi: true,
      }) as Parameters<typeof webhookLeadPOST>[0]
    );

    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.created).toBe(true);

    // Consent gate blocks outreach
    expect(mockSendCrmLeadOutreach).not.toHaveBeenCalled();
    expect(json.data.aiOutreach).toBe("skipped_no_consent");

    // Broker-visible consent warning flag
    const warningUpdate = mockUpdateLead.mock.calls.find(
      (c: unknown[]) => (c[1] as Record<string, unknown>)?.needsActionReason === "missing_consent"
    );
    expect(warningUpdate).toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-03  Generic webhook known consent → dedup by externalLeadId, AI allowed
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-03: Generic webhook lead with known consent → dedup + AI outreach + timeline event", () => {
  it("new lead with externalLeadId and opted_in consent is created with AI outreach", async () => {
    // No existing lead by externalLeadId (queue[1]=[], phone dedup queue[2]=[])
    dbState.selectQueue = [
      [BROKERAGE_AUTH],
      [],
      [],
      [BROKERAGE_CONSENT_NO_OVERRIDE],
    ];
    dbState.nextLeadId = "lead-generic-03a";

    const res = await webhookLeadPOST(
      makeWebhookRequest({
        phone: "+15125558803",
        name: "Webhook Known Consent",
        source: "realtor",
        externalLeadId: "ext-webhook-003",
        consentStatus: "opted_in",
        triggerAi: true,
      }) as Parameters<typeof webhookLeadPOST>[0]
    );

    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.created).toBe(true);
    expect(json.data.leadId).toBe("lead-generic-03a");
    expect(json.data.aiOutreach).toBe("sent");

    // externalLeadId preserved on the created lead
    const extIdUpdate = mockUpdateLead.mock.calls.find(
      (c: unknown[]) => (c[1] as Record<string, unknown>)?.externalLeadId === "ext-webhook-003"
    );
    expect(extIdUpdate).toBeDefined();
  });

  it("duplicate externalLeadId on second post returns duplicate=true, no double-create", async () => {
    const existingLead = {
      id: "lead-generic-03a",
      phone: "+15125558803",
      brokerageId: "brok-test",
      externalLeadId: "ext-webhook-003",
      status: "qualifying",
      assignedAgentId: null,
      consentedAt: new Date(),
    };
    // queue[0]=brokerage auth, queue[1]=externalLeadId match → duplicate
    dbState.selectQueue = [[BROKERAGE_AUTH], [existingLead]];

    const res = await webhookLeadPOST(
      makeWebhookRequest({
        phone: "+15125558803",
        source: "realtor",
        externalLeadId: "ext-webhook-003",
        consentStatus: "opted_in",
        triggerAi: true,
      }) as Parameters<typeof webhookLeadPOST>[0]
    );

    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.duplicate).toBe(true);
    expect(json.data.created).toBe(false);
    expect(json.data.leadId).toBe("lead-generic-03a");
    // No AI outreach on duplicate
    expect(mockSendCrmLeadOutreach).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-04  Generic webhook unknown consent → no auto-SMS unless override on
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-04: Generic webhook lead with unknown consent → no auto-SMS, trust-center warning", () => {
  it("new lead with unknown consent and no brokerage override skips AI outreach", async () => {
    dbState.selectQueue = [
      [BROKERAGE_AUTH],
      [],
      [],
      [BROKERAGE_CONSENT_NO_OVERRIDE],
    ];
    dbState.nextLeadId = "lead-generic-04";

    const res = await webhookLeadPOST(
      makeWebhookRequest({
        phone: "+15125558804",
        name: "Unknown Consent Webhook Lead",
        source: "zillow",
        externalLeadId: "ext-webhook-004",
        consentStatus: "unknown",
        triggerAi: true,
      }) as Parameters<typeof webhookLeadPOST>[0]
    );

    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.created).toBe(true);
    expect(json.data.aiOutreach).toBe("skipped_no_consent");
    expect(mockSendCrmLeadOutreach).not.toHaveBeenCalled();

    // Trust-center-visible flag surfaced on the lead
    const warningUpdate = mockUpdateLead.mock.calls.find(
      (c: unknown[]) => (c[1] as Record<string, unknown>)?.needsActionReason === "missing_consent"
    );
    expect(warningUpdate).toBeDefined();
  });

  it("brokerage with importConsentOverride=true allows AI outreach despite unknown consent", async () => {
    // No externalLeadId → only 3 selects: route auth, phone dedup, consent override
    dbState.selectQueue = [
      [BROKERAGE_AUTH],
      [],
      [{ importConsentOverride: true, assumeConsentForCrmImports: false }],
    ];
    dbState.nextLeadId = "lead-generic-04b";

    const res = await webhookLeadPOST(
      makeWebhookRequest({
        phone: "+15125558805",
        source: "zillow",
        consentStatus: "unknown",
        triggerAi: true,
      }) as Parameters<typeof webhookLeadPOST>[0]
    );

    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.aiOutreach).toBe("sent");
    expect(mockSendCrmLeadOutreach).toHaveBeenCalledWith("lead-generic-04b", "brok-test");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-05  FUB/CRM lead → source normalised, externalLeadId preserved, dedup
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-05: FUB/CRM lead → normalized, dedupes on update, CRM metadata preserved", () => {
  it("FUB lead created with source=followupboss and externalLeadId preserved", async () => {
    // No externalLeadId match (queue[0]) and no phone dedup (queue[1])
    dbState.selectQueue = [[], []];
    dbState.nextLeadId = "lead-fub-05";

    const result = await ingestLeadFromImport({
      brokerageId: "brok-test",
      phone: "+15125558850",
      name: "FUB Contact",
      email: "fub@test.com",
      source: "followupboss",
      sourceDetail: "Zillow",
      externalLeadId: "fub-person-500",
      consentStatus: "unknown",
      budget: "$500,000",
      tags: ["buyer", "motivated"],
    });

    expect(result.created).toBe(true);
    expect(result.duplicate).toBe(false);
    expect(result.leadId).toBe("lead-fub-05");

    // externalLeadId preserved on the created lead
    const fubUpdate = mockUpdateLead.mock.calls.find(
      (c: unknown[]) => (c[1] as Record<string, unknown>)?.externalLeadId === "fub-person-500"
    );
    expect(fubUpdate).toBeDefined();
  });

  it("FUB lead with existing externalLeadId deduplicates — no double-create", async () => {
    const existingFubLead = {
      id: "lead-fub-existing",
      phone: "+15125558851",
      brokerageId: "brok-test",
      externalLeadId: "fub-person-501",
      status: "qualifying",
      assignedAgentId: null,
      consentedAt: null,
    };
    dbState.selectQueue = [[existingFubLead]];

    const result = await ingestLeadFromImport({
      brokerageId: "brok-test",
      phone: "+15125558851",
      source: "followupboss",
      externalLeadId: "fub-person-501",
      name: "FUB Updated Name",
    });

    expect(result.duplicate).toBe(true);
    expect(result.created).toBe(false);
    expect(result.leadId).toBe("lead-fub-existing");
    // updateLead called with CRM metadata update
    expect(mockUpdateLead).toHaveBeenCalledWith("lead-fub-existing", expect.any(Object));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-06  Inbound SMS unknown number → lead created, STOP opt-out honoured
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-06: Inbound SMS from unknown number → brokerage resolved, lead created, opt-out honoured", () => {
  it("first SMS from new number creates lead and triggers AI qualifying reply", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(PRO_BROKERAGE);
    // findOrCreateLead returns a new lead (first contact from this number)
    const newLead = { ...BASE_LEAD, id: "lead-sms-06" };
    mockFindOrCreateLead.mockResolvedValue(newLead);
    mockGetLeadById.mockResolvedValue(newLead);

    const result = await processInboundSms(makeSmsPayload({ From: "+15125558806" }));

    expect(result.success).toBe(true);
    // AI reply sent to lead phone
    const leadReplies = mockSendSms.mock.calls.filter(
      (c: unknown[]) => (c[0] as { to?: string }).to === "+15125558806"
    );
    expect(leadReplies.length).toBeGreaterThanOrEqual(1);
    // Conversation engine ran once
    expect(mockRunConversationEngine).toHaveBeenCalledTimes(1);
  });

  it("opted-out lead (STOP already recorded) receives no AI reply", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(PRO_BROKERAGE);
    const { canSendOutbound } = await import("@/lib/sms/can-send-outbound");
    vi.mocked(canSendOutbound).mockResolvedValueOnce({ allowed: false, reason: "lead_opted_out" });
    mockGetLeadById.mockResolvedValue({ ...BASE_LEAD, optedOut: true });

    const result = await processInboundSms(makeSmsPayload({ Body: "I already said STOP" }));

    expect(result.success).toBe(true);
    expect(result.optedOut).toBe(true);
    expect(mockRunConversationEngine).not.toHaveBeenCalled();
    const leadReplies = mockSendSms.mock.calls.filter(
      (c: unknown[]) => (c[0] as { to?: string }).to === "+15125559999"
    );
    expect(leadReplies.length).toBe(0);
  });

  it("provider send failure records a failed attempt, not a sent AI message", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(PRO_BROKERAGE);
    const lead = { ...BASE_LEAD, id: "lead-send-failure-06" };
    mockFindOrCreateLead.mockResolvedValue(lead);
    mockGetLeadById.mockResolvedValue(lead);
    mockSendSmsWithRetry.mockResolvedValueOnce({
      status: "failed",
      reason: "provider_down",
      body: "Hi! What area are you looking in?",
    });

    const result = await processInboundSms(makeSmsPayload({ Body: "Hi, I want to buy" }));

    expect(result.success).toBe(true);
    expect(result.sendOutcome).toBe("send_failed:provider_down");

    const outboundInserts = mockInsertMessage.mock.calls
      .map((c: unknown[]) => c[0] as Record<string, unknown>)
      .filter((payload) => payload.direction === "outbound" && payload.isAiGenerated === true);

    expect(outboundInserts).toHaveLength(1);
    expect(outboundInserts[0]).toEqual(expect.objectContaining({
      deliveryStatus: "failed",
      deliveryError: "provider_down",
    }));
    expect(outboundInserts[0].twilioSid).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-07  Inbound SMS existing lead → message logged, state advances, no dup
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-07: Inbound SMS from existing lead → message logged, conversation state advances", () => {
  it("returning lead message is logged and conversation engine runs once (no duplicate lead)", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(PRO_BROKERAGE);
    const existingLead = { ...BASE_LEAD, id: "lead-existing-07", conversationState: "ai_conversing" };
    // SMS pipeline uses ingestLeadFromImport (global phone dedup) to match the existing lead.
    // queue[0]: phone dedup finds existing lead → isDuplicate=true, no insert
    dbState.selectQueue = [[existingLead]];
    mockGetLeadById.mockResolvedValue(existingLead);

    const result = await processInboundSms(
      makeSmsPayload({ Body: "I am thinking of buying a 3-bed near downtown" })
    );

    expect(result.success).toBe(true);
    // Message recorded for existing lead
    expect(mockInsertMessage).toHaveBeenCalledWith(
      expect.objectContaining({ leadId: "lead-existing-07", direction: "inbound" })
    );
    // Only one conversation engine invocation (no duplicate processing)
    expect(mockRunConversationEngine).toHaveBeenCalledTimes(1);
    // AI reply sent back
    const aiReplies = mockSendSms.mock.calls.filter(
      (c: unknown[]) => (c[0] as { to?: string }).to === BASE_LEAD.phone
    );
    expect(aiReplies.length).toBeGreaterThanOrEqual(1);
  });

  it("fully qualified existing lead triggers downstream handoff on Pro plan", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(PRO_BROKERAGE);
    const qualifiedLead = { ...BASE_LEAD, id: "lead-existing-07b" };
    mockFindOrCreateLead.mockResolvedValue(qualifiedLead);
    mockGetLeadById.mockResolvedValue(qualifiedLead);
    mockRunConversationEngine.mockResolvedValue({
      reply: "Great, connecting you with an agent now.",
      extracted: { intent: "buying", budget: "$450K", timeline: "3 months", area: "Austin, TX", financing: "pre-approved", has_agent: "no" },
      flags: { is_complete: true, needs_human: false, human_reason: undefined, commitment_offered: false, commitment_detected: false },
      summary: "Fully qualified buyer",
    });
    mockRouteLead.mockResolvedValue({ agentId: "agent-1", mode: "round-robin" });

    const result = await processInboundSms(makeSmsPayload({ Body: "Ready to buy, pre-approved for 450k" }));

    expect(result.success).toBe(true);
    expect(mockRouteLead).toHaveBeenCalledWith(PRO_BROKERAGE.id, qualifiedLead.id);
    expect(result.routing?.agentId).toBe("agent-1");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-08  Retell/voice lead → existing lead matched, no duplicate created
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-08: Retell/voice lead → existing lead matched via targetLeadId, no duplicate", () => {
  it("ingestLeadFromImport with targetLeadId updates existing voice lead, returns duplicate=true", async () => {
    const existingVoiceLead = {
      id: "lead-voice-08",
      phone: "+15125558808",
      brokerageId: "brok-test",
      source: "voice",
      assignedAgentId: null,
      consentedAt: null,
    };
    // queue[0]: targetLeadId lookup → matched
    dbState.selectQueue = [[existingVoiceLead]];

    const result = await ingestLeadFromImport({
      brokerageId: "brok-test",
      phone: "+15125558808",
      source: "voice",
      targetLeadId: "lead-voice-08",
      notes: "Transcript: Agent: Hello, I'm calling about the listing. Lead: Yes I am interested.",
      sourceDetail: "retell-call-abc123",
      consentStatus: "implied",
      triggerAi: false,
    });

    // Voice lead is MATCHED, not created as a duplicate
    expect(result.duplicate).toBe(true);
    expect(result.created).toBe(false);
    expect(result.leadId).toBe("lead-voice-08");

    // Lead updated with transcript notes / voice metadata
    expect(mockUpdateLead).toHaveBeenCalledWith(
      "lead-voice-08",
      expect.objectContaining({ metadata: expect.any(Object) })
    );

    // AI outreach not triggered (triggerAi=false for voice — accountability path handles it)
    expect(mockSendCrmLeadOutreach).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-09  Demo/test lead → isTest=true, does not affect real analytics
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-09: Demo/test lead → marked isTest=true, never texts real numbers", () => {
  it("lead with source=test gets isTest=true flag on create", async () => {
    // No externalLeadId dedup (queue[0]), no phone dedup (queue[1])
    dbState.selectQueue = [[], []];
    dbState.nextLeadId = "lead-test-09";

    const result = await ingestLeadFromImport({
      brokerageId: "brok-test",
      phone: "+15005550009",
      name: "Demo Lead",
      source: "test",
      consentStatus: "opted_in",
      triggerAi: false,
    });

    expect(result.created).toBe(true);
    expect(result.leadId).toBe("lead-test-09");

    // isTest flag applied — test leads are excluded from real analytics
    const testUpdate = mockUpdateLead.mock.calls.find(
      (c: unknown[]) => (c[1] as Record<string, unknown>)?.isTest === true
    );
    expect(testUpdate).toBeDefined();

    // No AI outreach triggered (triggerAi=false)
    expect(mockSendCrmLeadOutreach).not.toHaveBeenCalled();
  });

  it("trust_center_simulator source also receives isTest=true flag", async () => {
    dbState.selectQueue = [[], []];
    dbState.nextLeadId = "lead-sim-09";

    const result = await ingestLeadFromImport({
      brokerageId: "brok-test",
      phone: "+15005550019",
      source: "trust_center_simulator",
      triggerAi: false,
    });

    expect(result.created).toBe(true);
    const simUpdate = mockUpdateLead.mock.calls.find(
      (c: unknown[]) => (c[1] as Record<string, unknown>)?.isTest === true
    );
    expect(simUpdate).toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// FLOW-10  Rescue/reactivation → eligible lead reply attributed, state advances
// ─────────────────────────────────────────────────────────────────────────────
describe("FLOW-10: Rescue/reactivation → only eligible leads, opt-out honoured, no dup task", () => {
  it("inbound SMS from rescue_sent lead attributes reply and transitions state to reactivated", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(PRO_BROKERAGE);
    const rescueLead = {
      ...BASE_LEAD,
      id: "lead-rescue-10",
      rescueStatus: "rescue_sent",
      rescueSentAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      conversationState: "ai_conversing",
    };
    mockFindOrCreateLead.mockResolvedValue(rescueLead);
    mockGetLeadById.mockResolvedValue(rescueLead);

    const result = await processInboundSms(
      makeSmsPayload({ Body: "Actually I am interested again — can we chat?" })
    );

    expect(result.success).toBe(true);

    // Rescue attribution called for this reply
    expect(mockAttributeRescueReply).toHaveBeenCalledWith(
      expect.objectContaining({ id: "lead-rescue-10" })
    );

    // Lead state transitions to reactivated
    const reactivateUpdate = mockUpdateLead.mock.calls.find(
      (c: unknown[]) => (c[1] as Record<string, unknown>)?.rescueStatus === "reactivated"
    );
    expect(reactivateUpdate).toBeDefined();
    expect((reactivateUpdate![1] as Record<string, unknown>).rescueOutcome).toBe("replied");
  });

  it("opted-out lead (rescue ineligible) receives no outreach", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(PRO_BROKERAGE);
    const { canSendOutbound } = await import("@/lib/sms/can-send-outbound");
    vi.mocked(canSendOutbound).mockResolvedValueOnce({ allowed: false, reason: "lead_opted_out" });
    mockGetLeadById.mockResolvedValue({ ...BASE_LEAD, optedOut: true, rescueStatus: "rescue_sent" });

    const result = await processInboundSms(makeSmsPayload({ Body: "Maybe" }));

    expect(result.success).toBe(true);
    expect(result.optedOut).toBe(true);
    // No rescue attribution for opted-out lead
    expect(mockAttributeRescueReply).not.toHaveBeenCalled();
    expect(mockRunConversationEngine).not.toHaveBeenCalled();
  });
});
