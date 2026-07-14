/**
 * Task #172 — Integration test for `POST /api/v2/leads/[id]/ai-follow-up`.
 *
 * Verifies that an opted-out lead is refused at the route layer with the
 * exact user-facing reason and `reasonCode: "opted_out"`. The actual SMS
 * pipeline is mocked at the boundary; everything above it (route → guards
 * → `runAiFollowUp`) runs for real.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const leadRow = {
  id: "lead_optout",
  brokerageId: "brk_route",
  name: "Sam Lead",
  phone: "+15125550111",
  email: "sam@example.com",
  status: "contacted",
  conversationState: "ai_conversing",
  ownershipState: null,
  assignedAgentId: null,
  optedOut: true,
  consentStatus: "opted_out",
  consentedAt: new Date(),
  nbaAction: null,
  metadata: {},
  propertyInterest: null,
  budget: null,
  timeline: null,
  source: "web",
  aiSummary: null,
  lastContactAt: null,
};

const brokerageRow = {
  id: "brk_route",
  name: "Route Test Brokerage",
  twilioFromNumber: "+15555550100",
  twilioMessagingServiceSid: null,
  messagingPaused: false,
  aiProvider: "openai",
  aiModel: "gpt-4",
  aiSystemPrompt: null,
  qualificationPrompt: null,
  marketArea: null,
  cta: null,
  businessHours: null,
  specialties: null,
  timezone: "UTC",
  conversationStyle: "conversational",
};

vi.mock("@/lib/auth", () => ({
  getSession: async () => ({
    userId: "u1",
    dbUserId: "u1",
    agentId: null,
    role: "owner",
    effectiveRole: "owner",
    brokerageId: "brk_route",
    platformRole: null,
    email: "owner@example.com",
  }),
}));

vi.mock("@/lib/db/queries", () => ({
  getLeadById: async (id: string) => (id === leadRow.id ? leadRow : null),
  getBrokerageById: async (id: string) => (id === brokerageRow.id ? brokerageRow : null),
  insertMessage: async () => {},
  updateLead: async () => {},
  getAgentsForBrokerage: async () => [],
}));

vi.mock("@/lib/db", () => ({
  db: {
    select: () => {
      const c: Record<string, unknown> = {};
      c.from = () => c;
      c.where = () => c;
      c.orderBy = () => c;
      c.limit = () => Promise.resolve([]);
      return c;
    },
  },
}));

vi.mock("@/lib/sms", () => ({
  sendSms: async () => ({ sid: "SM_test" }),
}));

vi.mock("@/lib/sms/can-send-outbound", () => ({
  canSendOutbound: async () => ({ allowed: true, reason: null }),
}));

vi.mock("@/lib/llm", () => ({
  generateReplyAndExtract: async () => ({ replyText: "hi" }),
}));

vi.mock("@/lib/agentNotify", () => ({ notifyAgent: async () => true }));

import { POST } from "@/app/api/v2/leads/[id]/ai-follow-up/route";

function makeReq(): import("next/server").NextRequest {
  return new Request("http://localhost/api/v2/leads/lead_optout/ai-follow-up", {
    method: "POST",
  }) as unknown as import("next/server").NextRequest;
}

beforeEach(() => {
  leadRow.optedOut = true;
});

describe("POST /api/v2/leads/[id]/ai-follow-up", () => {
  it("returns opted_out reason for an opted-out lead", async () => {
    const res = await POST(makeReq(), {
      params: Promise.resolve({ id: leadRow.id }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.sent).toBe(false);
    expect(body.data.reasonCode).toBe("opted_out");
    expect(body.data.reason).toMatch(/opted out/i);
  });

  it("returns 404 for an unknown lead", async () => {
    const res = await POST(
      new Request("http://localhost/api/v2/leads/nope/ai-follow-up", {
        method: "POST",
      }) as unknown as import("next/server").NextRequest,
      { params: Promise.resolve({ id: "nope" }) },
    );
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.success).toBe(false);
  });
});
