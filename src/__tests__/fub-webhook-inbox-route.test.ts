import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  brokerageSecret: "broker-secret" as string | null,
  connection: {
    id: "connection-1",
    status: "connected",
    config: {},
  } as { id: string; status: string; config: Record<string, unknown> } | null,
  enqueue: vi.fn(),
}));

vi.mock("@/lib/db/schema", () => {
  const table = (name: string) => ({
    __name: name,
    id: { name: "id" },
    webhookSecret: { name: "webhookSecret" },
    status: { name: "status" },
    config: { name: "config" },
    brokerageId: { name: "brokerageId" },
    provider: { name: "provider" },
  });
  return {
    brokerages: table("brokerages"),
    crmConnections: table("crmConnections"),
  };
});

vi.mock("drizzle-orm", () => ({
  eq: (...args: unknown[]) => ({ op: "eq", args }),
  and: (...args: unknown[]) => ({ op: "and", args }),
}));

vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: (table: { __name: string }) => ({
        where: () => ({
          limit: async () => {
            if (table.__name === "brokerages") {
              return mocks.brokerageSecret ? [{ webhookSecret: mocks.brokerageSecret }] : [];
            }
            return mocks.connection ? [mocks.connection] : [];
          },
        }),
      }),
    }),
  },
}));

vi.mock("@/lib/inbound/jobs", () => ({
  enqueueInboundJob: (...args: unknown[]) => mocks.enqueue(...args),
}));

import { POST } from "@/app/api/integrations/followupboss/webhook/route";

const BROKERAGE_ID = "11111111-1111-4111-8111-111111111111";
const originalSystemKey = process.env.FUB_SYSTEM_KEY;

function signedRequest(body: string, overrides?: { signature?: string; secret?: string }) {
  const systemKey = process.env.FUB_SYSTEM_KEY ?? "";
  const signature = overrides?.signature ?? createHmac("sha256", systemKey)
    .update(Buffer.from(body).toString("base64"))
    .digest("hex");
  return new NextRequest(
    `https://leadhandler.ai/api/integrations/followupboss/webhook?brokerageId=${BROKERAGE_ID}&secret=${encodeURIComponent(overrides?.secret ?? "broker-secret")}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "fub-signature": signature },
      body,
    },
  );
}

beforeEach(() => {
  process.env.FUB_SYSTEM_KEY = "system-key";
  mocks.brokerageSecret = "broker-secret";
  mocks.connection = { id: "connection-1", status: "connected", config: {} };
  mocks.enqueue.mockReset().mockResolvedValue({ outcome: "claimed", jobId: "job-1" });
});

afterAll(() => {
  if (originalSystemKey === undefined) delete process.env.FUB_SYSTEM_KEY;
  else process.env.FUB_SYSTEM_KEY = originalSystemKey;
});

describe("Follow Up Boss webhook durable inbox", () => {
  it("fails closed and persists nothing when signature verification is not configured", async () => {
    delete process.env.FUB_SYSTEM_KEY;
    const response = await POST(signedRequest('{"event":"peopleCreated","resourceIds":[123]}'));
    expect(response.status).toBe(503);
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("fails closed when the brokerage secret is missing", async () => {
    mocks.brokerageSecret = null;
    const response = await POST(signedRequest('{"event":"peopleCreated","resourceIds":[123]}'));
    expect(response.status).toBe(503);
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("rejects a bad provider signature before inbox persistence", async () => {
    const response = await POST(signedRequest(
      '{"event":"peopleCreated","resourceIds":[123]}',
      { signature: "bad-signature" },
    ));
    expect(response.status).toBe(401);
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("durably enqueues and acknowledges without calling the provider", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const rawBody = '{"event":"peopleCreated","resourceIds":[123]}';
    const response = await POST(signedRequest(rawBody));
    const body = await response.json();

    expect(response.status).toBe(202);
    expect(body).toEqual({ ok: true, accepted: true, duplicate: false });
    expect(mocks.enqueue).toHaveBeenCalledTimes(1);
    expect(mocks.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      channel: "followupboss",
      brokerageId: BROKERAGE_ID,
      messageSid: expect.stringMatching(/^fub:[a-f0-9]{64}$/),
      payload: expect.objectContaining({
        version: 1,
        brokerageId: BROKERAGE_ID,
        event: "peopleCreated",
        notification: { event: "peopleCreated", resourceIds: [123] },
      }),
    }));
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("acknowledges an exact redelivery as a deduplicated durable event", async () => {
    mocks.enqueue.mockResolvedValue({ outcome: "duplicate" });
    const response = await POST(signedRequest('{"event":"peopleUpdated","resourceIds":[123]}'));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true, accepted: true, duplicate: true });
  });

  it("does not acknowledge when durable persistence fails", async () => {
    mocks.enqueue.mockRejectedValue(new Error("database unavailable"));
    const response = await POST(signedRequest('{"event":"peopleUpdated","resourceIds":[123]}'));
    expect(response.status).toBe(503);
  });
});
