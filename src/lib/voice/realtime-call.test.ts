import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "crypto";
import { verifyRealtimeWebhook } from "./realtime-call";

function headers(map: Record<string, string>) {
  return {
    get: (name: string) => map[name.toLowerCase()] ?? null,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("verifyRealtimeWebhook", () => {
  it("rejects everything when no secret is configured", () => {
    vi.stubEnv("OPENAI_REALTIME_WEBHOOK_SECRET", "");
    expect(verifyRealtimeWebhook("{}", headers({ "x-realtime-webhook-secret": "" }))).toBe(false);
  });

  it("accepts the plain shared-secret header (local testing path)", () => {
    vi.stubEnv("OPENAI_REALTIME_WEBHOOK_SECRET", "local-secret");
    expect(verifyRealtimeWebhook("{}", headers({ "x-realtime-webhook-secret": "local-secret" }))).toBe(true);
    expect(verifyRealtimeWebhook("{}", headers({ "x-realtime-webhook-secret": "wrong" }))).toBe(false);
  });

  it("verifies a standard-webhooks HMAC signature", () => {
    const rawSecret = Buffer.from("test-signing-key");
    vi.stubEnv("OPENAI_REALTIME_WEBHOOK_SECRET", `whsec_${rawSecret.toString("base64")}`);
    const body = JSON.stringify({ type: "realtime.call.incoming", data: { call_id: "c1" } });
    const id = "msg_123";
    const ts = "1720000000";
    const sig = createHmac("sha256", rawSecret).update(`${id}.${ts}.${body}`).digest("base64");

    expect(
      verifyRealtimeWebhook(
        body,
        headers({ "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` }),
      ),
    ).toBe(true);

    expect(
      verifyRealtimeWebhook(
        body,
        headers({ "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": "v1,bogus" }),
      ),
    ).toBe(false);

    // Tampered body must fail.
    expect(
      verifyRealtimeWebhook(
        body + " ",
        headers({ "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` }),
      ),
    ).toBe(false);
  });

  it("rejects when signature headers are missing", () => {
    vi.stubEnv("OPENAI_REALTIME_WEBHOOK_SECRET", "whsec_YWJj");
    expect(verifyRealtimeWebhook("{}", headers({}))).toBe(false);
  });
});
