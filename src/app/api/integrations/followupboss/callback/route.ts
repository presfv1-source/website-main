import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { encrypt } from "@/lib/encryption";
import { registerFubWebhooks } from "@/lib/integrations/fub-webhooks";

function getAppUrl(): string {
  const url = process.env.NEXT_PUBLIC_APP_URL;
  if (!url) throw new Error("NEXT_PUBLIC_APP_URL is not set");
  return url.replace(/\/$/, "");
}

function redirectAndClearCsrf(url: string) {
  const response = NextResponse.redirect(url);
  response.cookies.delete("fub_oauth_csrf");
  return response;
}

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session?.brokerageId) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (session.role !== "owner" && session.role !== "broker") {
    return redirectAndClearCsrf(new URL("/app/dashboard", request.url).toString());
  }

  const code = request.nextUrl.searchParams.get("code");
  const stateParam = request.nextUrl.searchParams.get("state");
  const error = request.nextUrl.searchParams.get("error");

  const appUrl = getAppUrl();
  const onboardingUrl = `${appUrl}/app/onboarding?step=4`;

  if (error || !code) {
    const errorUrl = new URL(onboardingUrl);
    errorUrl.searchParams.set("crm_error", error ?? "no_code");
    return redirectAndClearCsrf(errorUrl.toString());
  }

  let brokerageId = session.brokerageId;
  try {
    if (!stateParam) throw new Error("missing_state");
    const decoded = JSON.parse(Buffer.from(stateParam, "base64url").toString()) as {
      brokerageId?: string;
      csrf?: string;
    };
    const csrfCookie = request.cookies.get("fub_oauth_csrf")?.value;
    if (!decoded.csrf || !csrfCookie || decoded.csrf !== csrfCookie) {
      throw new Error("csrf_mismatch");
    }
    if (!decoded.brokerageId || decoded.brokerageId !== session.brokerageId) {
      throw new Error("brokerage_mismatch");
    }
    brokerageId = decoded.brokerageId;
  } catch (e) {
    console.warn("[fub/callback] OAuth state rejected:", e instanceof Error ? e.message : e);
    return redirectAndClearCsrf(`${onboardingUrl}&crm_error=state_mismatch`);
  }

  const clientId = process.env.FUB_CLIENT_ID;
  const clientSecret = process.env.FUB_CLIENT_SECRET;
  const redirectUri = process.env.FUB_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    return redirectAndClearCsrf(`${onboardingUrl}&crm_error=not_configured`);
  }

  try {
    const tokenRes = await fetch("https://app.followupboss.com/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text().catch(() => "");
      console.error("[fub/callback] Token exchange failed:", tokenRes.status, errText);
      return redirectAndClearCsrf(`${onboardingUrl}&crm_error=token_failed`);
    }

    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;
    const refreshToken = tokenData.refresh_token ?? null;
    const expiresIn = tokenData.expires_in ?? null;

    if (!accessToken) {
      return redirectAndClearCsrf(`${onboardingUrl}&crm_error=no_token`);
    }

    // Capture the FUB account id so the embedded-app iframe can match
    // signed-context loads back to this brokerage.
    let fubAccountId: string | null = null;
    try {
      const idRes = await fetch("https://api.followupboss.com/v1/identity", {
        method: "GET",
        headers: { "Authorization": `Bearer ${accessToken}`, "Content-Type": "application/json" },
      });
      if (idRes.ok) {
        const idData = await idRes.json();
        const raw =
          idData?.account?.id ??
          idData?.accountId ??
          idData?.account ??
          idData?.account?.anchorId;
        if (raw != null) fubAccountId = String(raw);
      }
    } catch (e) {
      console.warn("[fub/callback] Identity lookup failed (non-blocking):", e);
    }

    const encAccessToken = encrypt(accessToken);
    const encRefreshToken = refreshToken ? encrypt(refreshToken) : null;

    const [existing] = await db
      .select()
      .from(crmConnections)
      .where(and(eq(crmConnections.brokerageId, brokerageId), eq(crmConnections.provider, "followupboss")))
      .limit(1);

    const baseConfig = (existing?.config as Record<string, unknown>) || {};
    const mergedConfig = fubAccountId ? { ...baseConfig, fubAccountId } : baseConfig;

    if (existing) {
      await db
        .update(crmConnections)
        .set({
          status: "connected",
          accessTokenEnc: encAccessToken,
          refreshTokenEnc: encRefreshToken,
          tokenExpiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null,
          lastError: null,
          lastSyncAt: new Date(),
          config: mergedConfig,
          updatedAt: new Date(),
        })
        .where(eq(crmConnections.id, existing.id));
    } else {
      await db.insert(crmConnections).values({
        brokerageId,
        provider: "followupboss",
        status: "connected",
        accessTokenEnc: encAccessToken,
        refreshTokenEnc: encRefreshToken,
        tokenExpiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null,
        lastSyncAt: new Date(),
        config: mergedConfig,
      });
    }

    try {
      const wh = await registerFubWebhooks(brokerageId, appUrl);
      for (const registration of wh.registered) {
        if (registration.error) {
          console.warn(`[fub/callback] webhook (${registration.event}) failed (non-blocking):`, registration.error);
        }
      }
    } catch (whErr) {
      console.warn("[fub/callback] Webhook registration error:", whErr);
    }

    return redirectAndClearCsrf(`${onboardingUrl}&crm_success=followupboss`);
  } catch (e) {
    console.error("[fub/callback] Error:", e);
    return redirectAndClearCsrf(`${onboardingUrl}&crm_error=server_error`);
  }
}
