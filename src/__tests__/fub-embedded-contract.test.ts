import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  extractFubAccountId,
  extractFubUserId,
  isFubEmbeddedAllowedPath,
  signFubEmbeddedCookie,
  verifyFubEmbeddedContext,
  verifyFubEmbeddedCookie,
} from "@/lib/integrations/fub-embedded";

const SECRET = "official-fub-embedded-secret";

function signedContext(payload: Record<string, unknown>) {
  const context = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", SECRET).update(context).digest("hex");
  return { context, signature };
}

describe("Follow Up Boss embedded-app request contract", () => {
  it("verifies FUB's base64 context plus separate hex HMAC signature", () => {
    const signed = signedContext({
      context: "person",
      account: { id: 123456789, domain: "example" },
      user: { id: 42, name: "Mapped Agent" },
      person: { id: 9001 },
    });

    const result = verifyFubEmbeddedContext(signed.context, signed.signature, SECRET);

    expect(result).toEqual(expect.objectContaining({ ok: true }));
    if (result.ok) {
      expect(extractFubAccountId(result.payload)).toBe("123456789");
      expect(extractFubUserId(result.payload)).toBe("42");
    }
  });

  it("fails closed for a missing signature, a JWT-shaped value, or mutated context", () => {
    const signed = signedContext({ account: { id: 1 }, user: { id: 2 } });

    expect(verifyFubEmbeddedContext(signed.context, null, SECRET)).toEqual({ ok: false, reason: "missing" });
    expect(verifyFubEmbeddedContext("header.payload.signature", signed.signature, SECRET)).toEqual({ ok: false, reason: "malformed" });
    expect(verifyFubEmbeddedContext(`${signed.context}A`, signed.signature, SECRET)).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("parses nested account and user identity without stringifying objects", () => {
    expect(extractFubAccountId({ account: { id: " account-7 " } })).toBe("account-7");
    expect(extractFubUserId({ user: { id: " user-9 " } })).toBe("user-9");
    expect(extractFubAccountId({ account: { domain: "example" } })).toBeNull();
    expect(extractFubUserId({ user: { email: "agent@example.com" } })).toBeNull();
  });

  it("never treats the lead/person id as the authenticated FUB user", () => {
    expect(extractFubUserId({ person: { id: 44 }, personId: 55 })).toBeNull();
  });

  it("round-trips exact signed cookie identity and rejects tampering", () => {
    const cookie = signFubEmbeddedCookie("11111111-1111-1111-1111-111111111111", "user.with:punctuation");
    expect(verifyFubEmbeddedCookie(cookie)).toEqual(expect.objectContaining({
      brokerageId: "11111111-1111-1111-1111-111111111111",
      fubUserId: "user.with:punctuation",
    }));
    expect(verifyFubEmbeddedCookie(`${cookie.slice(0, -1)}x`)).toBeNull();
  });

  it("limits the embedded cookie to dashboard read surfaces", () => {
    expect(isFubEmbeddedAllowedPath("/app/dashboard")).toBe(true);
    expect(isFubEmbeddedAllowedPath("/api/overview")).toBe(true);
    expect(isFubEmbeddedAllowedPath("/api/v2/dashboard/agent")).toBe(true);
    expect(isFubEmbeddedAllowedPath("/api/pilot-readiness")).toBe(true);
    expect(isFubEmbeddedAllowedPath("/api/v2/leads/lead-1")).toBe(false);
    expect(isFubEmbeddedAllowedPath("/api/leads/lead-1/export")).toBe(false);
    expect(isFubEmbeddedAllowedPath("/api/trust-center")).toBe(false);
  });
});

describe("Follow Up Boss embedded authorization contract", () => {
  const source = (relative: string) => readFileSync(path.join(process.cwd(), relative), "utf8");

  it("requires an active tenant-scoped FUB user mapping before issuing a cookie", () => {
    const embedded = source("src/lib/integrations/fub-embedded.ts");
    const route = source("src/app/app/embedded/fub/route.ts");

    expect(embedded).toContain('eq(crmAgentMappings.provider, "followupboss")');
    expect(embedded).toContain("eq(crmAgentMappings.externalAgentId, fubUserId)");
    expect(embedded).toContain("eq(crmAgentMappings.isActive, true)");
    expect(embedded).toContain("eq(users.brokerageId, brokerageId)");
    expect(embedded).toContain("eq(users.isActive, true)");
    expect(embedded).toContain("isNull(users.deletedAt)");
    expect(route).toContain("findAuthorizedFubEmbeddedUser(match.brokerageId, fubUserId)");
  });

  it("hydrates the mapped user's real local role instead of defaulting to broker", () => {
    const auth = source("src/lib/auth.ts");
    const embeddedSession = auth.slice(
      auth.indexOf("async function getFubEmbeddedSession"),
      auth.indexOf("export async function getSession"),
    );

    expect(embeddedSession).toContain("findAuthorizedFubEmbeddedUser");
    expect(embeddedSession).toContain("const role = embeddedUser.role");
    expect(embeddedSession).toContain("dbUserId: embeddedUser.id");
    expect(embeddedSession).not.toContain('role: "broker"');
  });
});
