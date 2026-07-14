import { describe, expect, it } from "vitest";
import {
  buildFubWebhookUrl,
  fubWebhookEventKey,
  fubPeopleResourcePath,
  fubPeopleResourcePaths,
  fubWebhookSecretFingerprint,
  verifyFubWebhookSignature,
} from "@/lib/integrations/fub-webhook-contract";
import { createHmac } from "node:crypto";

describe("Follow Up Boss webhook contract", () => {
  it("always builds a secret-bearing, encoded brokerage callback", () => {
    const url = new URL(buildFubWebhookUrl("https://leadhandler.ai/", "broker / one", "secret+value"));
    expect(url.origin + url.pathname).toBe("https://leadhandler.ai/api/integrations/followupboss/webhook");
    expect(url.searchParams.get("brokerageId")).toBe("broker / one");
    expect(url.searchParams.get("secret")).toBe("secret+value");
  });

  it("fingerprints secret rotation without storing the raw secret", () => {
    const first = fubWebhookSecretFingerprint("secret-one");
    const second = fubWebhookSecretFingerprint("secret-two");
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(first).not.toContain("secret-one");
    expect(first).not.toBe(second);
  });

  it("creates a tenant-scoped stable inbox id for exact-delivery dedupe", () => {
    const body = '{"event":"peopleUpdated","resourceIds":[123]}';
    const first = fubWebhookEventKey("brokerage-one", body);
    expect(first).toMatch(/^fub:[a-f0-9]{64}$/);
    expect(fubWebhookEventKey("brokerage-one", body)).toBe(first);
    expect(fubWebhookEventKey("brokerage-two", body)).not.toBe(first);
    expect(fubWebhookEventKey("brokerage-one", `${body} `)).not.toBe(first);
  });

  it("verifies the official FUB-Signature over the exact raw body", () => {
    const rawBody = '{"event":"peopleCreated","resourceIds":[123]}';
    const signature = createHmac("sha256", "system-key")
      .update(Buffer.from(rawBody).toString("base64"))
      .digest("hex");
    expect(verifyFubWebhookSignature(rawBody, signature, "system-key")).toBe(true);
    expect(verifyFubWebhookSignature(`${rawBody} `, signature, "system-key")).toBe(false);
    expect(verifyFubWebhookSignature(rawBody, "wrong", "system-key")).toBe(false);
  });

  it("resolves official batch resource IDs and rejects untrusted resource URIs", () => {
    expect(fubPeopleResourcePath({ resourceIds: [123, 456] }))
      .toBe("/people?id=123%2C456&limit=2");
    expect(fubPeopleResourcePath({ uri: "https://api.followupboss.com/v1/people?id=123" }))
      .toBe("/people?id=123");
    expect(fubPeopleResourcePath({ uri: "https://attacker.example/v1/people?id=123" })).toBeNull();
    expect(fubPeopleResourcePaths({ resourceIds: Array.from({ length: 205 }, (_, index) => index + 1) }))
      .toHaveLength(3);
  });
});
