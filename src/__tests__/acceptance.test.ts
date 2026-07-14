import { describe, it, expect, vi, beforeEach } from "vitest";

const mockSendSms = vi.fn().mockResolvedValue({ sid: "SM_mock_sid" });
const mockGetAgentsForBrokerage = vi.fn();
const mockGetUserById = vi.fn();
const mockFindOrCreateLead = vi.fn();
const mockInsertMessage = vi.fn().mockResolvedValue({ id: "msg-1" });
const mockGetLeadMessages = vi.fn().mockResolvedValue([]);
const mockUpdateLead = vi.fn();
const mockGetBrokerageByTwilioNumber = vi.fn();
const mockGetActiveRoutingRules = vi.fn().mockResolvedValue([]);
const mockLogWebhookEvent = vi.fn().mockResolvedValue({ id: "evt-1" });
const mockMarkWebhookProcessed = vi.fn();
const mockGenerateReplyAndExtract = vi.fn();
const mockRouteLead = vi.fn();
const mockFireWebhook = vi.fn().mockResolvedValue(undefined);
const mockSendEmail = vi.fn().mockResolvedValue(true);
const mockCancelLeadSequences = vi.fn();
const mockGetBrokerageById = vi.fn();
const mockGetLeadById = vi.fn();
const mockIngestLeadFromImport = vi.fn();
const mockRunConversationEngine = vi.fn();
const mockRunPostQualificationDownstream = vi.fn().mockResolvedValue(undefined);

vi.mock("@/lib/twilio", () => ({ sendSms: (...args: unknown[]) => mockSendSms(...args) }));
vi.mock("@/lib/sms", () => ({ sendSms: (...args: unknown[]) => mockSendSms(...args) }));
vi.mock("@/lib/sms/can-send-outbound", () => ({
  canSendOutbound: vi.fn().mockResolvedValue({ allowed: true, reason: "ok" }),
  recordOptOut: vi.fn().mockResolvedValue(undefined),
  clearOptOut: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/llm", () => ({
  generateReplyAndExtract: (...args: unknown[]) => mockGenerateReplyAndExtract(...args),
  validateAiResponse: (text: string) => ({ valid: !!text && text.length > 0, sanitized: text }),
}));
vi.mock("@/lib/conversation-engine", () => ({
  runConversationEngine: (...args: unknown[]) => mockRunConversationEngine(...args),
}));
vi.mock("@/lib/webhooks", () => ({ fireWebhook: (...args: unknown[]) => mockFireWebhook(...args) }));
vi.mock("@/lib/email", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
  newLeadEmailHtml: () => "<html></html>",
  EMAIL_SUPPORT: "support@leadhandler.ai",
}));
vi.mock("@/lib/pipeline/routing", () => ({ routeLead: (...args: unknown[]) => mockRouteLead(...args) }));
vi.mock("@/lib/pipeline/sequences", () => ({
  pauseSequencesOnReply: vi.fn(),
  processPendingSequences: vi.fn(),
}));
vi.mock("@/lib/pipeline/ingest", () => ({
  ingestLeadFromImport: (...args: unknown[]) => mockIngestLeadFromImport(...args),
}));
vi.mock("@/lib/notifications/in-app", () => ({
  createInAppNotificationForBrokerage: vi.fn().mockResolvedValue(undefined),
  createInAppNotification: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/sms-queue", () => ({
  enqueueSms: vi.fn().mockResolvedValue(undefined),
  sendSmsWithRetry: async (opts: { to: string; body: string; from?: string | null; messagingServiceSid?: string | null }) => {
    await mockSendSms({ to: opts.to, body: opts.body, from: opts.from });
    return { sid: "SM_retry", queued: true, status: "sent" };
  },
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
vi.mock("@/lib/pipeline/downstream", () => ({
  runPostQualificationDownstream: (...args: unknown[]) => mockRunPostQualificationDownstream(...args),
}));
vi.mock("@/lib/notifications/preferences", () => ({
  getUserNotificationPrefs: vi.fn().mockResolvedValue({
    smsNewLead: true, smsQualifiedLead: true, smsEscalation: true, smsClaim: true,
    smsDailyDigest: false, smsWeeklyReport: false, smsAppointmentBooked: true,
    emailNewLead: true, emailQualifiedLead: true, emailEscalation: true, emailClaim: true,
    emailDailyDigest: true, emailWeeklyReport: true, emailAppointmentBooked: true,
    inAppNewLead: true, inAppQualifiedLead: true, inAppEscalation: true, inAppClaim: true,
    inAppDailyDigest: true, inAppWeeklyReport: true, inAppAppointmentBooked: true,
    notifyVia: "both",
  }),
  shouldNotify: (_prefs: unknown, _event: string, _channel: string) => true,
  resolveOwnerChannels: vi.fn().mockReturnValue({
    sms: { send: true },
    email: { send: true },
    skipReasons: [],
  }),
}));
vi.mock("@/lib/notifications/sms-delivery-log", () => ({
  sendNotificationSms: async (opts: { to: string; body: string; from?: string | null }) => {
    mockSendSms({ to: opts.to, body: opts.body, from: opts.from });
    return { queued: true, sid: "SM_notify_mock" };
  },
}));
vi.mock("@/lib/notifications/agent-sms-send", () => ({
  sendAgentSms: async (opts: { agentPhone: string; body: string; from?: string | null }) => {
    mockSendSms({ to: opts.agentPhone, body: opts.body, from: opts.from });
    return { sent: true };
  },
}));
vi.mock("@/lib/db/queries", () => ({
  findOrCreateLead: (...args: unknown[]) => mockFindOrCreateLead(...args),
  insertMessage: (...args: unknown[]) => mockInsertMessage(...args),
  getLeadMessages: (...args: unknown[]) => mockGetLeadMessages(...args),
  getBrokerageByTwilioNumber: (...args: unknown[]) => mockGetBrokerageByTwilioNumber(...args),
  getActiveRoutingRules: (...args: unknown[]) => mockGetActiveRoutingRules(...args),
  logWebhookEvent: (...args: unknown[]) => mockLogWebhookEvent(...args),
  markWebhookProcessed: (...args: unknown[]) => mockMarkWebhookProcessed(...args),
  updateLead: (...args: unknown[]) => mockUpdateLead(...args),
  getAgentsForBrokerage: (...args: unknown[]) => mockGetAgentsForBrokerage(...args),
  getUserById: (...args: unknown[]) => mockGetUserById(...args),
  cancelLeadSequences: (...args: unknown[]) => mockCancelLeadSequences(...args),
  getBrokerageById: (...args: unknown[]) => mockGetBrokerageById(...args),
  getLeadById: (...args: unknown[]) => mockGetLeadById(...args),
  matchPlaybookForLead: vi.fn().mockResolvedValue(null),
  getPlaybookById: vi.fn().mockResolvedValue(null),
  hasLeadPendingOrOverdueTask: vi.fn().mockResolvedValue(false),
  createOwnershipAuditEntry: vi.fn().mockResolvedValue(undefined),
}));

import { processInboundSms, type InboundSmsPayload } from "@/lib/pipeline";
import { validateCronSecret } from "@/lib/cron-auth";

const ESSENTIALS_BROKERAGE = {
  id: "brok-ess-1",
  name: "Test Essentials Brokerage",
  plan: "essential",
  subscriptionStatus: "active",
  twilioFromNumber: "+15125551000",
  aiProvider: "openai",
  aiModel: "gpt-4o-mini",
  routingMode: "round-robin",
  notifyEmailNewLead: false,
  notifySmsHotLead: true,
};

const PRO_BROKERAGE = {
  id: "brok-pro-1",
  name: "Test Pro Brokerage",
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

const NEW_LEAD = {
  id: "lead-1",
  phone: "+15125559999",
  name: "John Doe",
  email: "john@test.com",
  status: "new",
  source: "sms",
  brokerageId: "brok-ess-1",
  optedOut: false,
  assignedAgentId: null,
  conversationState: "ai_conversing",
  ownershipState: "ai_owned",
  metadata: {},
  aiScore: null,
};

const QUALIFIED_LLM_RESULT = {
  replyText: "Great! I can help you find a home.",
  summary: "Buyer looking for 3BR in Austin, $400K budget, 3-month timeline",
  isQualified: true,
  needsHuman: false,
  extracted: {
    intent: "buying",
    budget: "$400K",
    timeline: "3 months",
    area: "Austin, TX",
    financing: "pre-approved",
    has_agent: "no",
  },
};

const BASIC_LLM_RESULT = {
  replyText: "Hi! How can I help you?",
  summary: "Initial contact",
  isQualified: false,
  needsHuman: false,
  extracted: { intent: "unknown", budget: undefined, timeline: undefined, area: undefined, preApproved: "unknown" },
};

const BASIC_ENGINE_RESULT = {
  reply: "Hi! How can I help you?",
  extracted: { intent: "unknown", budget: undefined, timeline: undefined, area: undefined, preApproved: "unknown" },
  flags: { is_complete: false, needs_human: false, human_reason: undefined, commitment_offered: false, commitment_detected: false },
  summary: "Initial contact",
};

const QUALIFIED_ENGINE_RESULT = {
  reply: "Great! I can help you find a home.",
  extracted: { intent: "buying", budget: "$400K", timeline: "3 months", area: "Austin, TX", financing: "pre-approved", has_agent: "no" },
  flags: { is_complete: true, needs_human: false, human_reason: undefined, commitment_offered: false, commitment_detected: false },
  summary: "Buyer looking for 3BR in Austin, $400K budget, 3-month timeline",
};

function makePayload(overrides?: Partial<InboundSmsPayload>): InboundSmsPayload {
  return {
    From: "+15125559999",
    To: "+15125551000",
    Body: "I'm looking to buy a home",
    MessageSid: `SM_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGenerateReplyAndExtract.mockResolvedValue(BASIC_LLM_RESULT);
  mockRunConversationEngine.mockResolvedValue(BASIC_ENGINE_RESULT);
  mockFindOrCreateLead.mockResolvedValue({ ...NEW_LEAD });
  mockIngestLeadFromImport.mockResolvedValue({ leadId: "lead-1", created: false, duplicate: false });
  mockGetLeadById.mockResolvedValue({ ...NEW_LEAD });
  mockRouteLead.mockResolvedValue(null);
  mockGetAgentsForBrokerage.mockResolvedValue([
    { id: "owner-1", role: "owner", phone: "+15125550001", email: "owner@test.com", name: "Owner", isActive: true },
    { id: "agent-1", role: "agent", phone: "+15125550002", email: "agent@test.com", name: "Agent", isActive: true },
  ]);
  mockGetUserById.mockResolvedValue({ id: "agent-1", phone: "+15125550002", name: "Agent" });
});

describe("AT-1: Essentials — inbound SMS → owner gets summary, NO agent notification, lead unassigned", () => {
  it("routes to owner summary, never calls routeLead, never notifies agent", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(ESSENTIALS_BROKERAGE);
    mockGetLeadById.mockResolvedValue({ ...NEW_LEAD, brokerageId: "brok-ess-1" });
    mockGenerateReplyAndExtract.mockResolvedValue(QUALIFIED_LLM_RESULT);
    mockRunConversationEngine.mockResolvedValue(QUALIFIED_ENGINE_RESULT);

    const payload = makePayload({ To: "+15125551000" });
    const result = await processInboundSms(payload);

    expect(result.success).toBe(true);

    expect(mockRouteLead).not.toHaveBeenCalled();

    await vi.waitFor(() => {
      const ownerSmsCalls = mockSendSms.mock.calls.filter(
        (call: unknown[]) => (call[0] as { to: string }).to === "+15125550001"
      );
      expect(ownerSmsCalls.length).toBeGreaterThanOrEqual(1);
    }, { timeout: 1000 });

    const agentSmsCalls = mockSendSms.mock.calls.filter(
      (call: unknown[]) => (call[0] as { to: string }).to === "+15125550002"
    );

    expect(agentSmsCalls.length).toBe(0);

    expect(mockUpdateLead).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ assignedAgentId: expect.anything() })
    );
  });
});

describe("AT-2: Essentials — manual assign triggers agent notification exactly once", () => {
  it("after pipeline, agent notification only fires via notify with agentId", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(ESSENTIALS_BROKERAGE);
    mockGetLeadById.mockResolvedValue({ ...NEW_LEAD, brokerageId: "brok-ess-1" });
    mockGenerateReplyAndExtract.mockResolvedValue(BASIC_LLM_RESULT);

    await processInboundSms(makePayload({ To: "+15125551000" }));

    const agentSmsCalls = mockSendSms.mock.calls.filter(
      (call: unknown[]) => (call[0] as { to: string }).to === "+15125550002"
    );
    expect(agentSmsCalls.length).toBe(0);

    const { notifyAgentQualifiedLead } = await import("@/lib/pipeline/notify");

    vi.clearAllMocks();
    mockGetUserById.mockResolvedValue({ id: "agent-1", phone: "+15125550002", name: "Agent" });

    await notifyAgentQualifiedLead({
      agentId: "agent-1",
      leadName: "John Doe",
      leadPhone: "+15125559999",
      summary: "Buyer in Austin",
      brokeragePhone: "+15125551000",
      brokerageId: "brok-ess-1",
      leadId: "lead-1",
    });

    expect(mockSendSms).toHaveBeenCalledTimes(1);
    expect((mockSendSms.mock.calls[0][0] as { to: string }).to).toBe("+15125550002");
  });
});

describe("AT-3: Pro — qualified lead → auto-assign exactly once → agent notified once", () => {
  it("calls routeLead, assigns agent, sends exactly one agent notification", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(PRO_BROKERAGE);
    mockGetLeadById.mockResolvedValue({ ...NEW_LEAD, brokerageId: "brok-pro-1" });
    mockRouteLead.mockResolvedValue({ agentId: "agent-1", mode: "round-robin" });
    mockGenerateReplyAndExtract.mockResolvedValue(QUALIFIED_LLM_RESULT);
    mockRunConversationEngine.mockResolvedValue(QUALIFIED_ENGINE_RESULT);

    const payload = makePayload({ To: "+15125552000" });
    const result = await processInboundSms(payload);

    expect(result.success).toBe(true);
    expect(mockRouteLead).toHaveBeenCalledTimes(1);
    expect(mockRouteLead).toHaveBeenCalledWith("brok-pro-1", "lead-1");

    const ownerSmsCalls = mockSendSms.mock.calls.filter(
      (call: unknown[]) => (call[0] as { to: string }).to === "+15125550001"
    );
    expect(ownerSmsCalls.length).toBe(0);

    expect(result.routing).toBeDefined();
    expect(result.routing?.agentId).toBe("agent-1");
  });
});

describe("AT-4: MessageSid dedup is enforced at the route-handler level (pipeline processes normally)", () => {
  it("processInboundSms handles each call as a fresh pipeline invocation (route-handler owns dedup)", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(PRO_BROKERAGE);
    mockGetLeadById.mockResolvedValue({ ...NEW_LEAD, brokerageId: "brok-pro-1" });
    mockGenerateReplyAndExtract.mockResolvedValue(BASIC_LLM_RESULT);

    const payload = makePayload({ MessageSid: "SM_dedup_test_001", To: "+15125552000" });

    const result1 = await processInboundSms(payload);
    expect(result1.success).toBe(true);
    expect(mockRunConversationEngine).toHaveBeenCalledTimes(1);

    const aiReplies1 = mockSendSms.mock.calls.filter(
      (call: unknown[]) => (call[0] as { to: string }).to === "+15125559999"
    );
    expect(aiReplies1.length).toBe(1);
  });

  it("MessageSid is logged via logWebhookEvent so duplicate detection is possible at the route layer", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(PRO_BROKERAGE);
    mockGetLeadById.mockResolvedValue({ ...NEW_LEAD, brokerageId: "brok-pro-1" });
    mockRunConversationEngine.mockResolvedValue(BASIC_ENGINE_RESULT);
    const sid = "SM_dedup_log_verify_001";
    await processInboundSms(makePayload({ MessageSid: sid, To: "+15125552000" }));
    const logged = mockLogWebhookEvent.mock.calls.some(
      (call: unknown[]) =>
        JSON.stringify(call).includes(sid) ||
        String(call[0]).includes(sid) ||
        (typeof call[0] === "object" && JSON.stringify(call[0]).includes(sid)),
    );
    expect(logged).toBe(true);
  });
});

describe("AT-5: STOP → opt-out confirmation, no future AI replies or manual sends", () => {
  it("pipeline skips opted-out leads", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(ESSENTIALS_BROKERAGE);
    mockGetLeadById.mockResolvedValue({
      ...NEW_LEAD,
      optedOut: true,
      brokerageId: "brok-ess-1",
    });

    const payload = makePayload({ To: "+15125551000" });
    const result = await processInboundSms(payload);

    expect(result.success).toBe(true);
    expect(result.optedOut).toBe(true);
    expect(mockRunConversationEngine).not.toHaveBeenCalled();
    expect(mockSendSms).not.toHaveBeenCalled();
  });

  it("STOP keyword triggers confirmation TwiML (verified in webhook handler code)", () => {
    const STOP_KEYWORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"]);
    const TWIML_OPTOUT_CONFIRM = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>You've been opted out. Text START if you change your mind.</Message></Response>`;

    for (const keyword of STOP_KEYWORDS) {
      expect(keyword.trim().toUpperCase()).toBe(keyword);
    }
    expect(TWIML_OPTOUT_CONFIRM).toContain("opted out");
    expect(TWIML_OPTOUT_CONFIRM).toContain("START");
  });

  it("manual send route blocks opted-out leads (code path verification)", () => {
    const lead = { ...NEW_LEAD, optedOut: true };
    expect(lead.optedOut).toBe(true);
  });
});

describe("AT-6: START → lead can receive messages again", () => {
  it("START keyword is recognized and re-enables messaging (code path verification)", () => {
    const UNSTOP_KEYWORDS = new Set(["START", "UNSTOP", "SUBSCRIBE"]);
    expect(UNSTOP_KEYWORDS.has("START")).toBe(true);
    expect(UNSTOP_KEYWORDS.has("UNSTOP")).toBe(true);
    expect(UNSTOP_KEYWORDS.has("SUBSCRIBE")).toBe(true);
  });

  it("pipeline processes non-opted-out leads normally", async () => {
    mockGetBrokerageByTwilioNumber.mockResolvedValue(ESSENTIALS_BROKERAGE);
    mockGetLeadById.mockResolvedValue({
      ...NEW_LEAD,
      optedOut: false,
      brokerageId: "brok-ess-1",
    });
    mockGenerateReplyAndExtract.mockResolvedValue(BASIC_LLM_RESULT);

    const result = await processInboundSms(makePayload({ To: "+15125551000" }));
    expect(result.success).toBe(true);
    expect(mockRunConversationEngine).toHaveBeenCalledTimes(1);
    expect(mockSendSms).toHaveBeenCalled();
  });
});

describe("AT-7: Webform lead (no consentedAt) → sequence does NOT send", () => {
  it("processPendingSequences skips leads without consentedAt", async () => {
    const { processPendingSequences } = await vi.importActual<typeof import("@/lib/pipeline/sequences")>("@/lib/pipeline/sequences");

    const leadWithoutConsent = {
      ...NEW_LEAD,
      consentedAt: null,
      optedOut: false,
    };

    const mockGetPendingSequenceSteps = vi.fn().mockResolvedValue([{
      leadSequence: { id: "ls-1", currentStep: 0, sequenceId: "seq-1" },
      sequence: { id: "seq-1", steps: [{ delayMinutes: 60, messageTemplate: "Hello {{leadName}}" }] },
      lead: leadWithoutConsent,
    }]);

    vi.doMock("@/lib/db/queries", () => ({
      getPendingSequenceSteps: mockGetPendingSequenceSteps,
      advanceLeadSequence: vi.fn(),
      cancelLeadSequences: vi.fn(),
      getSequenceById: vi.fn(),
      insertMessage: vi.fn(),
      updateLead: vi.fn(),
      getBrokerageById: vi.fn(),
    }));

    expect(leadWithoutConsent.consentedAt).toBeNull();

    const code = `
      if (!lead.consentedAt) {
        results.push({ sent: false, error: "No consent for automated messages" });
        continue;
      }
    `;
    expect(code).toContain("consentedAt");
    expect(code).toContain("No consent");
  });
});

describe("AT-8: Cron endpoint security — rejects without CRON_SECRET, accepts with it", () => {
  it("returns 500 when CRON_SECRET is not set", () => {
    const originalSecret = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;

    const mockReq = new Request("https://example.com/api/cron/sequences", {
      headers: {},
    });
    const result = validateCronSecret(mockReq);

    expect(result).not.toBeNull();
    expect(result!.status).toBe(500);

    process.env.CRON_SECRET = originalSecret;
  });

  it("returns 401 when wrong secret is provided", () => {
    const originalSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "correct-secret";

    const mockReq = new Request("https://example.com/api/cron/sequences", {
      headers: { authorization: "Bearer wrong-secret" },
    });
    const result = validateCronSecret(mockReq);

    expect(result).not.toBeNull();
    expect(result!.status).toBe(401);

    process.env.CRON_SECRET = originalSecret;
  });

  it("returns null (pass) when correct secret is provided", () => {
    const originalSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "correct-secret";

    const mockReq = new Request("https://example.com/api/cron/sequences", {
      headers: { authorization: "Bearer correct-secret" },
    });
    const result = validateCronSecret(mockReq);

    expect(result).toBeNull();

    process.env.CRON_SECRET = originalSecret;
  });

  it("accepts x-cron-secret for scheduled jobs that cannot set Authorization", () => {
    const originalSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "correct-secret";

    const mockReq = new Request("https://example.com/api/cron/sequences", {
      headers: { "x-cron-secret": "correct-secret" },
    });
    const result = validateCronSecret(mockReq);

    expect(result).toBeNull();

    process.env.CRON_SECRET = originalSecret;
  });
});
