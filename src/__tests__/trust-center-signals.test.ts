import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { buildTrustCenterReport } from "@/lib/trust-center/signals";

vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(() => Promise.resolve([])) })) })) })),
    insert: vi.fn(() => ({ values: vi.fn(() => ({ returning: vi.fn(() => Promise.resolve([])), onConflictDoNothing: vi.fn(() => Promise.resolve({ rowCount: 0 })) })) })),
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn(() => Promise.resolve({ rowCount: 0 })) })) })),
    delete: vi.fn(() => ({ where: vi.fn(() => Promise.resolve({ rowCount: 0 })) })),
  },
}));

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/pipeline", () => ({
  processInboundSms: vi.fn().mockResolvedValue({ success: true, leadId: "sim-lead-1" }),
}));

vi.mock("@/lib/pipeline/ingest", () => ({
  ingestLeadFromImport: vi.fn().mockResolvedValue({ leadId: "sim-lead-1", created: true, duplicate: false }),
}));

vi.mock("@/lib/db/queries", () => ({
  updateLead: vi.fn().mockResolvedValue(undefined),
  getLeadById: vi.fn().mockResolvedValue(null),
  insertMessage: vi.fn().mockResolvedValue({ id: "msg-1" }),
  logWebhookEvent: vi.fn().mockResolvedValue({ id: "evt-1" }),
  markWebhookProcessed: vi.fn().mockResolvedValue(undefined),
  getAgentsForBrokerage: vi.fn().mockResolvedValue([]),
}));

const baseBrokerage = {
  id: "00000000-0000-0000-0000-000000000001",
  name: "Test Brokerage",
};
const emptyActivity = {
  lastLeadAt: null,
  lastOutboundAt: null,
  failedSendsLast24h: 0,
  testLeadId: null,
  testLeadCreatedAt: null,
  crmConnected: false,
  crmProvider: null,
  crmLastSyncAt: null,
};
const defaultA2p = {
  liveStatus: "inferred" as const,
  approved: false,
};

describe("buildTrustCenterReport", () => {
  const originalOpenAi = process.env.OPENAI_API_KEY;
  const originalAnthropic = process.env.ANTHROPIC_API_KEY;
  const originalRetell = process.env.RETELL_API_KEY;
  const originalRetellAgent = process.env.RETELL_AGENT_ID;

  beforeEach(() => {
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.RETELL_API_KEY;
    delete process.env.RETELL_AGENT_ID;
  });

  afterEach(() => {
    if (originalOpenAi !== undefined) process.env.OPENAI_API_KEY = originalOpenAi;
    if (originalAnthropic !== undefined) process.env.ANTHROPIC_API_KEY = originalAnthropic;
    if (originalRetell !== undefined) process.env.RETELL_API_KEY = originalRetell;
    if (originalRetellAgent !== undefined) process.env.RETELL_AGENT_ID = originalRetellAgent;
  });

  it("returns needs_setup with low score for an empty brokerage", () => {
    const report = buildTrustCenterReport(baseBrokerage, emptyActivity, defaultA2p);
    expect(report.score).toBeLessThan(50);
    expect(report.status).toBe("needs_setup");
    const failingIds = report.items.filter((i) => i.status === "needs_setup").map((i) => i.id);
    expect(failingIds).toContain("twilio_number");
    expect(failingIds).toContain("consent");
    expect(failingIds).toContain("ai_provider");
    expect(failingIds).toContain("escalation");
    expect(report.summary).toMatch(/Launch readiness/);
  });

  it("awards full credit when all critical items are configured", () => {
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.RETELL_API_KEY = "rk-test";
    process.env.RETELL_AGENT_ID = "agent-1";
    const now = new Date("2026-04-28T12:00:00Z");
    const report = buildTrustCenterReport(
      {
        ...baseBrokerage,
        twilioFromNumber: "+15125551212",
        twilioMessagingServiceSid: "MG123",
        numberProvisionedAt: new Date("2026-01-01T00:00:00Z"),
        escalationMinutes: 15,
        escalationTarget: "+15125559999",
        importConsentSource: "form",
        smsConsentAgreedAt: new Date("2026-01-01T00:00:00Z"),
        aiProvider: "openai",
        aiModel: "gpt-4o",
      },
      {
        ...emptyActivity,
        lastLeadAt: new Date(now.getTime() - 60 * 60 * 1000),
        lastOutboundAt: new Date(now.getTime() - 30 * 60 * 1000),
        crmConnected: true,
        crmProvider: "follow_up_boss",
        crmLastSyncAt: new Date(now.getTime() - 5 * 60 * 1000),
        testLeadId: "lead-1",
        testLeadCreatedAt: new Date(now.getTime() - 60 * 1000),
      },
      { liveStatus: "live", approved: true },
      now,
    );
    expect(report.itemsFailing).toBe(0);
    expect(report.score).toBeGreaterThanOrEqual(90);
    expect(report.status).toBe("ready");
  });

  it("reports failed sends as 'needs_setup' once over the threshold", () => {
    process.env.OPENAI_API_KEY = "sk-test";
    const report = buildTrustCenterReport(
      { ...baseBrokerage, twilioFromNumber: "+15125551212" },
      { ...emptyActivity, failedSendsLast24h: 7 },
      defaultA2p,
    );
    const failed = report.items.find((i) => i.id === "failed_sms");
    expect(failed).toBeDefined();
    expect(failed!.status).toBe("needs_setup");
  });

  it("test_lead item flips to test_mode once a test lead exists", () => {
    const without = buildTrustCenterReport(baseBrokerage, emptyActivity, defaultA2p);
    const with_ = buildTrustCenterReport(
      baseBrokerage,
      {
        ...emptyActivity,
        testLeadId: "abc",
        testLeadCreatedAt: new Date(),
      },
      defaultA2p,
    );
    expect(without.items.find((i) => i.id === "test_lead")!.status).toBe("needs_attention");
    expect(with_.items.find((i) => i.id === "test_lead")!.status).toBe("test_mode");
    expect(with_.score).toBeGreaterThan(without.score);
  });

  it("summary mentions the number of items needing fixes", () => {
    const r = buildTrustCenterReport(baseBrokerage, emptyActivity, defaultA2p);
    expect(r.summary).toMatch(/fix \d+ item/);
  });

  it("report contains exactly 7 sections in the correct order", () => {
    const report = buildTrustCenterReport(baseBrokerage, emptyActivity, defaultA2p);
    expect(report.sections).toHaveLength(7);
    const ids = report.sections.map((s) => s.id);
    expect(ids).toEqual([
      "lead_sources",
      "text_messaging",
      "voice_assistant",
      "team_assignment",
      "follow_up_protection",
      "texting_permission",
      "reports",
    ]);
  });

  it("live A2P approved flips texting_permission section to ready-ish", () => {
    process.env.OPENAI_API_KEY = "sk-test";
    const report = buildTrustCenterReport(
      {
        ...baseBrokerage,
        twilioFromNumber: "+15125551212",
        twilioMessagingServiceSid: "MG123",
        importConsentSource: "form",
        smsConsentAgreedAt: new Date("2026-01-01"),
      },
      emptyActivity,
      { liveStatus: "live", approved: true },
    );
    const a2pItem = report.items.find((i) => i.id === "a2p_registration");
    expect(a2pItem!.status).toBe("ready");
    expect(report.a2pLiveStatus).toBe("live");
  });

  it("degraded A2P check falls back to inferred-ready when local fields are present", () => {
    const report = buildTrustCenterReport(
      {
        ...baseBrokerage,
        twilioFromNumber: "+15125551212",
        twilioMessagingServiceSid: "MG123",
        numberProvisionedAt: new Date("2026-01-01"),
      },
      emptyActivity,
      { liveStatus: "degraded", approved: false, degradedReason: "timeout" },
    );
    expect(report.a2pLiveStatus).toBe("degraded");
    const a2pItem = report.items.find((i) => i.id === "a2p_registration");
    expect(a2pItem).toBeDefined();
    expect(a2pItem!.status).toBe("ready");
    expect(a2pItem!.detail).toMatch(/couldn't send that text|marked it for follow-up/i);
  });

  it("degraded A2P check resolves to needs_attention when SID or provisioned date is missing", () => {
    const report = buildTrustCenterReport(
      {
        ...baseBrokerage,
        twilioFromNumber: "+15125551212",
      },
      emptyActivity,
      { liveStatus: "degraded", approved: false, degradedReason: "timeout" },
    );
    const a2pItem = report.items.find((i) => i.id === "a2p_registration");
    expect(a2pItem!.status).toBe("needs_attention");
  });
});

describe("canRunSimulator", () => {
  it("allows owners regardless of plan", async () => {
    const { canRunSimulator } = await import("@/lib/simulator/test-lead-access");
    expect(canRunSimulator({ role: "owner" }, { plan: "essential" })).toBe(true);
    expect(canRunSimulator({ role: "owner" }, { plan: "pro" })).toBe(true);
    expect(canRunSimulator({ role: "owner" }, null)).toBe(true);
  });

  it("allows brokers only on pro/enterprise plans", async () => {
    const { canRunSimulator } = await import("@/lib/simulator/test-lead-access");
    expect(canRunSimulator({ role: "broker" }, { plan: "pro" })).toBe(true);
    expect(canRunSimulator({ role: "broker" }, { plan: "enterprise" })).toBe(true);
    expect(canRunSimulator({ role: "broker" }, { plan: "essential" })).toBe(false);
    expect(canRunSimulator({ role: "broker" }, { plan: null })).toBe(false);
  });

  it("never allows agents or unauthenticated callers", async () => {
    const { canRunSimulator } = await import("@/lib/simulator/test-lead-access");
    expect(canRunSimulator({ role: "agent" }, { plan: "pro" })).toBe(false);
    expect(canRunSimulator(null, { plan: "pro" })).toBe(false);
    expect(canRunSimulator(undefined, { plan: "pro" })).toBe(false);
  });
});

describe("isSimulatedDestination", () => {
  it("matches +1500555XXXX sandbox numbers and rejects real ones", async () => {
    const { isSimulatedDestination } = await import("@/lib/twilio");
    expect(isSimulatedDestination("+15005550123")).toBe(true);
    expect(isSimulatedDestination("+15005559999")).toBe(true);
    expect(isSimulatedDestination("+14155551234")).toBe(false);
    expect(isSimulatedDestination("+12025550100")).toBe(false);
    expect(isSimulatedDestination("")).toBe(false);
  });
});

describe("makeTestPhone compatibility with isSimulatedDestination", () => {
  it("every generated phone is recognized as simulated", async () => {
    const { makeTestPhone } = await import("@/lib/simulator/test-lead-access");
    const { isSimulatedDestination } = await import("@/lib/twilio");
    for (let i = 0; i < 50; i++) {
      const phone = makeTestPhone();
      expect(phone, `generated phone "${phone}" must be 12 chars (E.164 NANP)`).toHaveLength(12);
      expect(isSimulatedDestination(phone), `generated phone "${phone}" must be in sandbox range`).toBe(true);
    }
  });
});
