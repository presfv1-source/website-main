import { beforeEach, describe, expect, it, vi } from "vitest";

const { applyDisclosure } = vi.hoisted(() => ({
  applyDisclosure: vi.fn(async ({ body }: { body: string }) => ({
    body: `${body} I’m the AI assistant for Acme Realty. Reply STOP anytime to opt out.`,
    claimedFirst: true,
  })),
}));

vi.mock("@/lib/sms/first-message-disclosure", () => ({
  applyFirstMessageDisclosure: applyDisclosure,
  rollbackFirstMessageClaim: vi.fn(),
}));
vi.mock("@/lib/config", () => ({ hasTwilio: false }));
vi.mock("@/lib/env.mjs", () => ({ env: { server: {} } }));
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => [] }),
      }),
    }),
  },
}));
vi.mock("@/lib/db/schema", () => ({ leads: { id: "id", optedOut: "optedOut" } }));
vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));

import { sendSms as sendFetchSms } from "@/lib/twilio";
import { sendSms as sendSdkSms } from "@/lib/sms";

beforeEach(() => {
  applyDisclosure.mockClear();
});

describe("simulated first-message parity", () => {
  it("applies the production disclosure in the fetch sender", async () => {
    const result = await sendFetchSms({
      to: "+15005550001",
      body: "Hi Preston",
      leadId: "lead-1",
      isTestLead: true,
    });
    expect(result.body).toMatch(/AI assistant.*Reply STOP/i);
    expect(applyDisclosure).toHaveBeenCalledWith({ leadId: "lead-1", body: "Hi Preston" });
  });

  it("applies the production disclosure in the SDK sender", async () => {
    const result = await sendSdkSms({
      to: "+15005550001",
      body: "Hi Preston",
      leadId: "lead-1",
      isTestLead: true,
    });
    expect(result?.body).toMatch(/AI assistant.*Reply STOP/i);
    expect(applyDisclosure).toHaveBeenCalledWith({ leadId: "lead-1", body: "Hi Preston" });
  });
});
