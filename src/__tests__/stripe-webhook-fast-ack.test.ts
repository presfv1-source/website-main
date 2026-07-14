import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHmac } from "crypto";

(process.env as Record<string, string>).NODE_ENV = "production";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret_value";

vi.mock("@/lib/env.mjs", () => ({
  env: {
    server: {
      STRIPE_WEBHOOK_SECRET: "whsec_test_secret_value",
      STRIPE_SECRET_KEY: "sk_test_fake",
    },
    client: {},
  },
}));

vi.mock("@/lib/config", () => ({ hasStripe: true }));

// Stripe + Clerk SDKs would each add ~1s of latency in production; simulate
// that delay so the test proves the route returns 200 *before* event
// processing completes.
const slow = (ms: number) => new Promise((r) => setTimeout(r, ms));

vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({
    users: {
      getUserList: vi.fn(async () => {
        await slow(2000);
        return { data: [] };
      }),
      updateUser: vi.fn(async () => {
        await slow(2000);
        return {};
      }),
    },
  }),
}));

vi.mock("stripe", () => {
  class FakeStripe {
    customers = {
      retrieve: vi.fn(async () => {
        await slow(2000);
        return { email: "x@example.com" };
      }),
    };
    subscriptions = {
      retrieve: vi.fn(async () => {
        await slow(2000);
        return { status: "active", items: { data: [] } };
      }),
    };
  }
  return { default: FakeStripe };
});

const dbState = { processed: new Set<string>() };
vi.mock("@/lib/db", () => ({
  db: {
    insert: () => ({
      values: (v: { eventId: string }) => ({
        onConflictDoNothing: async () => {
          if (dbState.processed.has(v.eventId)) return { rowCount: 0 };
          dbState.processed.add(v.eventId);
          return { rowCount: 1 };
        },
      }),
    }),
    delete: () => ({ where: async () => ({ rowCount: 0 }) }),
  },
}));

vi.mock("@/lib/db/schema", () => ({ processedStripeEvents: { eventId: "eventId" } }));

vi.mock("@/lib/db/queries", () => ({
  getBrokerageByUserEmail: vi.fn(async () => null),
  getBrokerageByStripeCustomerId: vi.fn(async () => null),
  getBrokerageForClerkUser: vi.fn(async () => null),
  updateBrokerage: vi.fn(async () => null),
}));

vi.mock("drizzle-orm", () => ({ eq: () => ({}) }));

vi.mock("@/lib/email", () => ({
  sendInternalAlert: vi.fn(async () => undefined),
}));

import { POST } from "@/app/api/webhooks/stripe/route";

function signedRequest(payload: object): Request {
  const raw = JSON.stringify(payload);
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", "whsec_test_secret_value")
    .update(`${t}.${raw}`)
    .digest("hex");
  return new Request("http://test.local/api/webhooks/stripe", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "stripe-signature": `t=${t},v1=${v1}`,
    },
    body: raw,
  });
}

describe("POST /api/webhooks/stripe — fast ack", () => {
  beforeEach(() => {
    dbState.processed.clear();
  });

  it("returns 200 within Stripe's deadline even when downstream APIs are slow", async () => {
    const req = signedRequest({
      id: "evt_test_1",
      type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_1",
          customer: "cus_1",
          status: "active",
          items: { data: [{ price: { id: "price_x" }, quantity: 5 }] },
        },
      },
    });

    const start = Date.now();
    const res = await POST(req as any);
    const elapsed = Date.now() - start;

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(true);
    // Stripe disables endpoints whose responses exceed ~10s. We aim for <2s
    // here to leave plenty of headroom on cold starts. Downstream mocks each
    // sleep 2s, so a synchronous handler would take 4s+ and fail this bound.
    expect(elapsed).toBeLessThan(2000);
  });

  it("rejects invalid signatures with 400 (security not loosened)", async () => {
    const raw = JSON.stringify({ id: "evt_bad", type: "x" });
    const req = new Request("http://test.local/api/webhooks/stripe", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": "t=1,v1=deadbeef",
      },
      body: raw,
    });
    const res = await POST(req as any);
    expect(res.status).toBe(400);
  });

  it("dedups duplicate event ids", async () => {
    const make = () =>
      signedRequest({
        id: "evt_dup",
        type: "invoice.payment_succeeded",
        data: { object: { customer: "cus_x" } },
      });
    const first = await POST(make() as any);
    expect(first.status).toBe(200);
    const second = await POST(make() as any);
    expect(second.status).toBe(200);
    const body = await second.json();
    expect(body.duplicate).toBe(true);
  });
});
