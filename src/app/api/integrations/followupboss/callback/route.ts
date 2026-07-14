import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { encrypt } from "@/lib/encryption";
import { registerFubWebhooks, removeRegisteredFubWebhooks } from "@/lib/integrations/fub-webhooks";
import { redactFubError } from "@/lib/integrations/fub-errors";
import { normalizeFubTokenResponse, requestFubAuthorizationToken } from "@/lib/integrations/fub-oauth";
import { extractFubAccountId } from "@/lib/integrations/fub-identity";
import { fubFetch } from "@/lib/integrations/providers/followupboss";
import {
  assertFubAccountAvailable,
  isFubAccountAffinityError,
} from "@/lib/integrations/fub-account-affinity";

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
  const authorizationResponse = request.nextUrl.searchParams.get("response");

  const appUrl = getAppUrl();
  const onboardingUrl = `${appUrl}/app/onboarding?step=4`;

  if (error || authorizationResponse === "denied" || !code) {
    const errorUrl = new URL(onboardingUrl);
    errorUrl.searchParams.set("crm_error", error ?? (authorizationResponse === "denied" ? "access_denied" : "no_code"));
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
    const tokenRes = await requestFubAuthorizationToken({
      clientId,
      clientSecret,
      code,
      redirectUri,
      state: stateParam!,
    });

    if (!tokenRes.ok) {
      console.error("[fub/callback] Token exchange failed with status", tokenRes.status);
      return redirectAndClearCsrf(`${onboardingUrl}&crm_error=token_failed`);
    }

    const tokenData = normalizeFubTokenResponse(await tokenRes.json());
    const accessToken = tokenData.accessToken;
    const refreshToken = tokenData.refreshToken ?? null;
    const expiresIn = tokenData.expiresIn ?? null;

    if (!accessToken) {
      return redirectAndClearCsrf(`${onboardingUrl}&crm_error=no_token`);
    }

    // Capture the FUB account id so the embedded-app iframe can match
    // signed-context loads back to this brokerage.
    let fubAccountId: string | null = null;
    try {
      const idRes = await fubFetch(`Bearer ${accessToken}`, "/identity");
      if (!idRes.ok) throw new Error(`identity_http_${idRes.status}`);
      fubAccountId = extractFubAccountId(await idRes.json());
    } catch (e) {
      console.warn("[fub/callback] Identity lookup failed; existing connection was left unchanged:", e);
    }
    if (!fubAccountId) {
      return redirectAndClearCsrf(`${onboardingUrl}&crm_error=identity_failed`);
    }
    await assertFubAccountAvailable(brokerageId, fubAccountId);

    const encAccessToken = encrypt(accessToken);
    const encRefreshToken = refreshToken ? encrypt(refreshToken) : null;

    const [existing] = await db
      .select()
      .from(crmConnections)
      .where(and(eq(crmConnections.brokerageId, brokerageId), eq(crmConnections.provider, "followupboss")))
      .limit(1);

    const baseConfig = (existing?.config as Record<string, unknown>) || {};
    const accountChanged = !!(
      existing &&
      fubAccountId &&
      (existing.externalAccountId || baseConfig.fubAccountId) &&
      String(existing.externalAccountId || baseConfig.fubAccountId) !== fubAccountId
    );
    const resetWebhookContract = accountChanged;
    if (existing && resetWebhookContract) {
      const cleanup = await removeRegisteredFubWebhooks(existing).catch(() => null);
      if (cleanup?.failed.length) {
        console.warn(`[fub/callback] ${cleanup.failed.length} old-account webhook(s) could not be removed`);
      }
    }
    const mergedConfig = { ...baseConfig };
    if (resetWebhookContract) {
      delete mergedConfig.fubWebhookIds;
      delete mergedConfig.webhookReady;
      delete mergedConfig.lastWebhookRegistrationError;
      delete mergedConfig.fubAccountId;
    }
    mergedConfig.lastCredentialCheckAt = new Date().toISOString();
    mergedConfig.lastCredentialCheckStatus = "verified";
    mergedConfig.fubAuthKind = "oauth";
    if (typeof mergedConfig.fubReconciliationCursor !== "string") {
      mergedConfig.fubReconciliationCursor = new Date().toISOString();
    }
    if (fubAccountId) mergedConfig.fubAccountId = fubAccountId;

    if (existing) {
      await db
        .update(crmConnections)
        .set({
          status: "connected",
          accessTokenEnc: encAccessToken,
          refreshTokenEnc: encRefreshToken,
          tokenExpiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null,
          externalAccountId: fubAccountId,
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
        externalAccountId: fubAccountId,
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
    if (isFubAccountAffinityError(e)) {
      return redirectAndClearCsrf(`${onboardingUrl}&crm_error=account_in_use`);
    }
    console.error("[fub/callback] Error:", redactFubError(e));
    return redirectAndClearCsrf(`${onboardingUrl}&crm_error=server_error`);
  }
}
