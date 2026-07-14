import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildFubOAuthAuthorizeUrl,
  FUB_OAUTH_TOKEN_URL,
  normalizeFubTokenResponse,
  requestFubAuthorizationToken,
  requestFubRefreshToken,
} from "@/lib/integrations/fub-oauth";

afterEach(() => vi.unstubAllGlobals());

describe("Follow Up Boss OAuth contract", () => {
  it("builds the current authorization request", () => {
    const url = new URL(buildFubOAuthAuthorizeUrl({
      clientId: "client-id",
      redirectUri: "https://leadhandler.ai/api/integrations/followupboss/callback",
      state: "opaque-state",
    }));
    expect(url.origin + url.pathname).toBe("https://app.followupboss.com/oauth/authorize");
    expect(url.searchParams.get("response_type")).toBe("auth_code");
    expect(url.searchParams.get("state")).toBe("opaque-state");
    expect(url.searchParams.get("prompt")).toBe("login");
  });

  it("uses client Basic auth for code exchange and refresh without putting the secret in the body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await requestFubAuthorizationToken({
      clientId: "client-id",
      clientSecret: "client-secret",
      code: "auth-code",
      redirectUri: "https://leadhandler.ai/callback",
      state: "opaque-state",
    });
    await requestFubRefreshToken({
      clientId: "client-id",
      clientSecret: "client-secret",
      refreshToken: "refresh-token",
    });

    for (const call of fetchMock.mock.calls) {
      expect(call[0]).toBe(FUB_OAUTH_TOKEN_URL);
      expect(call[1]?.headers).toMatchObject({
        Authorization: `Basic ${Buffer.from("client-id:client-secret").toString("base64")}`,
      });
      expect(String(call[1]?.body)).not.toContain("client-secret");
    }
    expect(String(fetchMock.mock.calls[0][1]?.body)).toContain("grant_type=authorization_code");
    expect(String(fetchMock.mock.calls[1][1]?.body)).toContain("grant_type=refresh_token");
  });

  it("accepts current and legacy token response shapes", () => {
    expect(normalizeFubTokenResponse({ access_token: "a", refresh_token: "r", expires_in: 3600 }))
      .toEqual({ accessToken: "a", refreshToken: "r", expiresIn: 3600 });
    expect(normalizeFubTokenResponse({ data: { access_token: "old-a", refresh_token: "old-r" } }))
      .toEqual({ accessToken: "old-a", refreshToken: "old-r", expiresIn: undefined });
  });
});
