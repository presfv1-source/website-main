export const FUB_OAUTH_AUTHORIZE_URL = "https://app.followupboss.com/oauth/authorize";
export const FUB_OAUTH_TOKEN_URL = "https://app.followupboss.com/oauth/token";

function clientAuthorization(clientId: string, clientSecret: string): string {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
}

export function buildFubOAuthAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(FUB_OAUTH_AUTHORIZE_URL);
  url.searchParams.set("response_type", "auth_code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("prompt", "login");
  return url.toString();
}

export function requestFubAuthorizationToken(input: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  state: string;
}): Promise<Response> {
  return fetch(FUB_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: clientAuthorization(input.clientId, input.clientSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      state: input.state,
    }),
  });
}

export function requestFubRefreshToken(input: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<Response> {
  return fetch(FUB_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: clientAuthorization(input.clientId, input.clientSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
    }),
  });
}

export function normalizeFubTokenResponse(value: unknown): {
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
} {
  const top = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const legacy = top.data && typeof top.data === "object" ? top.data as Record<string, unknown> : {};
  const accessToken = typeof top.access_token === "string"
    ? top.access_token
    : typeof legacy.access_token === "string"
      ? legacy.access_token
      : undefined;
  const refreshToken = typeof top.refresh_token === "string"
    ? top.refresh_token
    : typeof legacy.refresh_token === "string"
      ? legacy.refresh_token
      : undefined;
  const rawExpires = top.expires_in ?? legacy.expires_in;
  const expiresIn = typeof rawExpires === "number" && Number.isFinite(rawExpires) ? rawExpires : undefined;
  return { accessToken, refreshToken, expiresIn };
}
