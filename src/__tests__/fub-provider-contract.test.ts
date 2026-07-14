import { afterEach, describe, expect, it, vi } from "vitest";
import { brokerSafeFubError, redactFubError } from "@/lib/integrations/fub-errors";
import { followUpBossProvider, fubFetch } from "@/lib/integrations/providers/followupboss";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Follow Up Boss provider boundary", () => {
  it("uses Basic auth for API keys and Bearer auth for OAuth credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await fubFetch("api-key-value", "/users");
    await fubFetch("Bearer oauth-access-token", "/users");

    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      Authorization: `Basic ${Buffer.from("api-key-value:").toString("base64")}`,
    });
    expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({
      Authorization: "Bearer oauth-access-token",
    });
  });

  it("retries a bounded 429 and succeeds without duplicating unsafe POST failures", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "retry-after": "0" } }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }))
      .mockResolvedValueOnce(new Response("provider body", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    expect((await fubFetch("key", "/users")).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    expect((await fubFetch("key", "/events", { method: "POST", body: { firstName: "Test" } })).status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never exposes provider response bodies or credentials in broker-facing failures", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ token: "secret-token", email: "person@example.com" }), { status: 503 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await followUpBossProvider.validateCredentials("api-key-value");
    expect(result.success).toBe(false);
    expect(result.error).toContain("temporarily unavailable");
    expect(result.error).not.toContain("secret-token");
    expect(result.error).not.toContain("person@example.com");

    const redacted = redactFubError(
      "Bearer abc.def Basic YWJjOjEyMw== https://example.test?secret=shh&access_token=also-shh",
    );
    expect(redacted).not.toContain("abc.def");
    expect(redacted).not.toContain("YWJjOjEyMw==");
    expect(redacted).not.toContain("also-shh");
    expect(brokerSafeFubError("FUB 429 rate limit")).toContain("retry automatically");
  });

  it("fetches a lead page without an N+1 notes request per person", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      people: [
        { id: 1, firstName: "One", phones: [{ value: "+15550000001" }] },
        { id: 2, firstName: "Two", phones: [{ value: "+15550000002" }] },
      ],
      _metadata: { total: 2 },
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await followUpBossProvider.fetchLeads("api-key-value", {
      limit: 50,
      since: "2026-07-14T16:00:00.000Z",
    });
    expect(result.success).toBe(true);
    expect(result.data?.leads).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/people?");
    expect(String(fetchMock.mock.calls[0][0])).toContain("updatedAfter=2026-07-14T16%3A00%3A00.000Z");
  });

  it("uses FUB's opaque next link instead of synthesizing reconciliation offsets", async () => {
    const nextLink = "https://api.followupboss.com/v1/people?cursor=provider-token&limit=1";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        people: [{ id: 1, phones: [{ value: "+15550000001" }] }],
        _metadata: { total: 2, nextLink },
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        people: [{ id: 2, phones: [{ value: "+15550000002" }] }],
        _metadata: { total: 2 },
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await followUpBossProvider.fetchLeads("key", { limit: 1, since: "2026-07-14T00:00:00Z" });
    expect(first.data).toMatchObject({ nextCursor: "/people?cursor=provider-token&limit=1", hasMore: true });

    const second = await followUpBossProvider.fetchLeads("key", {
      limit: 1,
      cursor: first.data?.nextCursor ?? undefined,
    });
    expect(second.success).toBe(true);
    expect(second.data?.hasMore).toBe(false);
    expect(String(fetchMock.mock.calls[1][0])).toBe("https://api.followupboss.com/v1/people?cursor=provider-token&limit=1");
  });

  it("does not treat an untrusted next link as a usable cursor", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      people: [{ id: 1 }],
      _metadata: { total: 2, nextLink: "https://attacker.example/people?cursor=stolen" },
    }), { status: 200 })));

    const result = await followUpBossProvider.fetchLeads("key", { limit: 1 });
    expect(result.data).toMatchObject({ nextCursor: null, hasMore: true });
  });

  it("paginates the complete agent roster beyond FUB's default page", async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      id: index + 1,
      email: `agent${index + 1}@example.com`,
      firstName: `Agent${index + 1}`,
    }));
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ users: firstPage, _metadata: { total: 101 } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        users: [{ id: 101, email: "agent101@example.com", firstName: "Agent101" }],
        _metadata: { total: 101 },
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await followUpBossProvider.fetchAgents("api-key-value");
    expect(result.success).toBe(true);
    expect(result.data).toHaveLength(101);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("offset=100");
  });
});
