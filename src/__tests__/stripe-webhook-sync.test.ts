import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHmac } from "crypto";

(process.env as Record<string, string>).NODE_ENV = "production";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret_value";

// Empty Stripe secret + hasStripe:false so best-effort skips slow Stripe
// lookups; these tests focus on the awaited critical DB sync.
vi.mock("@/lib/env.mjs", () => ({
  env: {
    server: { STRIPE_WEBHOOK_SECRET: "whsec_test_secret_value", STRIPE_SECRET_KEY: "" },
    client: {},
  },
}));
vi.mock("@/lib/config", () => ({ hasStripe: false }));

vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({
    users: { getUserList: vi.fn(async () => ({ data: [] })), updateUser: vi.fn(async () => ({})) },
  }),
}));

vi.mock("stripe", () => {
  class FakeStripe {
    customers = { retrieve: vi.fn(async () => ({ email: null })) };
    subscriptions = { retrieve: vi.fn(async () => ({ status: "active", items: { data: [] } })) };
  }
  return { default: FakeStripe };
});

const mocks = vi.hoisted(() => ({
  getByCustomer: vi.fn(async (_id: string): Promise<any> => null),
  getByEmail: vi.fn(async (): Promise<any> => null),
  getForClerk: vi.fn(async (): Promise<any> => null),
  update: vi.fn(async (): Promise<any> => null),
  del: vi.fn(async () => ({ rowCount: 1 })),
  claim: vi.fn(async () => ({ rowCount: 1 })),
  alert: vi.fn(async () => undefined),
}));

vi.mock("@/lib/db", () => ({
  db: {
    insert: () => ({ values: () => ({ onConflictDoNothing: () => mocks.claim() }) }),
    delete: () => ({ where: () => mocks.del() }),
  },
}));
vi.mock("@/lib/db/schema", () => ({ processedStripeEvents: { eventId: "eventId" } }));
vi.mock("drizzle-orm", () => ({ eq: () => ({}) }));
vi.mock("@/lib/db/queries", () => ({
  getBrokerageByUserEmail: (...a: any[]) => mocks.getByEmail(...(a as [])),
  getBrokerageByStripeCustomerId: (...a: any[]) => mocks.getByCustomer(...(a as [string])),
  getBrokerageForClerkUser: (...a: any[]) => mocks.getForClerk(...(a as [])),
  updateBrokerage: (...a: any[]) => mocks.update(...(a as [])),
}));
vi.mock("@/lib/email", () => ({ sendInternalAlert: (...a: any[]) => mocks.alert(...(a as [])) }));

import { POST } from "@/app/api/webhooks/stripe/route";

let evtCounter = 0;
function signedRequest(payload: object): Request {
  const raw = JSON.stringify(payload);
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", "whsec_test_secret_value").update(`${t}.${raw}`).digest("hex");
  return new Request("http://test.local/api/webhooks/stripe", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": `t=${t},v1=${v1}` },
    body: raw,
  });
}

function event(type: string, object: Record<string, unknown>) {
  return signedRequest({ id: `evt_${++evtCounter}`, type, data: { object } });
}

describe("POST /api/webhooks/stripe — critical DB sync", () => {
  beforeEach(() => {
    mocks.getByCustomer.mockReset().mockResolvedValue(null);
    mocks.getByEmail.mockReset().mockResolvedValue(null);
    mocks.getForClerk.mockReset().mockResolvedValue(null);
    mocks.update.mockReset().mockResolvedValue(null);
    mocks.del.mockReset().mockResolvedValue({ rowCount: 1 });
    mocks.claim.mockReset().mockResolvedValue({ rowCount: 1 });
    mocks.alert.mockReset().mockResolvedValue(undefined);
  });

  it("marks the brokerage active on invoice.payment_succeeded", async () => {
    mocks.getByCustomer.mockResolvedValue({ id: "brk_1", subscriptionStatus: "past_due", subscriptionPastDueSince: new Date() });
    const res = await POST(event("invoice.payment_succeeded", { customer: "cus_1", subscription: "sub_1", lines: { data: [] } }) as any);
    expect(res.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    const [id, data] = mocks.update.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(id).toBe("brk_1");
    expect(data.subscriptionStatus).toBe("active");
    // Prior past-due state is cleared on successful payment.
    expect(data.subscriptionPastDueSince).toBeNull();
  });

  it("marks the brokerage past_due and stamps the grace clock on invoice.payment_failed", async () => {
    mocks.getByCustomer.mockResolvedValue({ id: "brk_2", subscriptionStatus: "active", subscriptionPastDueSince: null });
    const res = await POST(event("invoice.payment_failed", { customer: "cus_2", attempt_count: 1 }) as any);
    expect(res.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    const [id, data] = mocks.update.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(id).toBe("brk_2");
    expect(data.subscriptionStatus).toBe("past_due");
    expect(data.subscriptionPastDueSince).toBeInstanceOf(Date);
  });

  it("maps subscription status and seat quantity on customer.subscription.updated", async () => {
    mocks.getByCustomer.mockResolvedValue({ id: "brk_3", subscriptionStatus: "active", subscriptionPastDueSince: null });
    const res = await POST(
      event("customer.subscription.updated", {
        id: "sub_3",
        customer: "cus_3",
        status: "past_due",
        items: { data: [{ price: { id: "price_x" }, quantity: 7 }] },
      }) as any,
    );
    expect(res.status).toBe(200);
    const [, data] = mocks.update.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(data.subscriptionStatus).toBe("past_due");
    expect(data.paidSeatQuantity).toBe(7);
    expect(data.subscriptionPastDueSince).toBeInstanceOf(Date);
  });

  it("is a no-op 200 when no brokerage matches the customer (unmatched)", async () => {
    mocks.getByCustomer.mockResolvedValue(null);
    const res = await POST(event("invoice.payment_failed", { customer: "cus_missing" }) as any);
    expect(res.status).toBe(200);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns 500 and unclaims the event when the critical DB sync throws (Stripe will retry)", async () => {
    mocks.getByCustomer.mockResolvedValue({ id: "brk_4", subscriptionStatus: "active", subscriptionPastDueSince: null });
    mocks.update.mockRejectedValue(new Error("db write failed"));
    const res = await POST(event("invoice.payment_succeeded", { customer: "cus_4", lines: { data: [] } }) as any);
    expect(res.status).toBe(500);
    // The event row must be unclaimed so the Stripe retry isn't deduped away.
    expect(mocks.del).toHaveBeenCalled();
  });
});
