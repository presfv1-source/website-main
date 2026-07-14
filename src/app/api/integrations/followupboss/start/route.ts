import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import crypto from "crypto";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session?.brokerageId || (session.role !== "owner" && session.role !== "broker")) {
    return NextResponse.redirect(new URL("/app/dashboard", request.url));
  }

  const clientId = process.env.FUB_CLIENT_ID;
  const redirectUri = process.env.FUB_REDIRECT_URI;

  if (!clientId || !redirectUri) {
    return NextResponse.json({ error: "Follow Up Boss integration is not configured" }, { status: 500 });
  }

  const csrf = crypto.randomBytes(16).toString("hex");
  const statePayload = JSON.stringify({ brokerageId: session.brokerageId, csrf });
  const state = Buffer.from(statePayload).toString("base64url");

  const authUrl = new URL("https://app.followupboss.com/oauth2/authorize");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("state", state);

  const response = NextResponse.redirect(authUrl.toString());
  response.cookies.set("fub_oauth_csrf", csrf, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 10 * 60,
  });
  return response;
}
