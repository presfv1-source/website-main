import { NextRequest, NextResponse } from "next/server";
import {
  verifyFubEmbeddedContext,
  extractFubAccountId,
  extractFubUserId,
  findAuthorizedFubEmbeddedUser,
  findBrokerageByFubAccountId,
  signFubEmbeddedCookie,
  getFubEmbeddedCookieName,
  FUB_EMBEDDED_COOKIE_MAX_AGE,
} from "@/lib/integrations/fub-embedded";

export const dynamic = "force-dynamic";

function errorHtml(title: string, message: string, helpUrl?: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    html, body { margin: 0; padding: 0; background: #f6f7f9; color: #111; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .wrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .card { max-width: 480px; background: #fff; border: 1px solid #e6e7eb; border-radius: 14px; padding: 28px 28px 24px; box-shadow: 0 1px 2px rgba(0,0,0,0.04); }
    h1 { font-size: 17px; margin: 0 0 8px; font-weight: 600; }
    p { font-size: 14px; line-height: 1.5; color: #4b5563; margin: 0 0 12px; }
    .badge { display: inline-block; font-size: 11px; padding: 3px 8px; border-radius: 999px; background: #fef3c7; color: #92400e; margin-bottom: 12px; letter-spacing: .02em; text-transform: uppercase; font-weight: 600; }
    a.btn { display: inline-block; margin-top: 8px; padding: 8px 14px; background: #111; color: #fff; border-radius: 8px; text-decoration: none; font-size: 13px; font-weight: 500; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="badge">LeadHandler</div>
      <h1>${title}</h1>
      <p>${message}</p>
      ${helpUrl ? `<a class="btn" href="${helpUrl}" target="_blank" rel="noreferrer">Open LeadHandler</a>` : ""}
    </div>
  </div>
</body>
</html>`;
}

function htmlResponse(status: number, body: string): NextResponse {
  const res = new NextResponse(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
  // Allow the FUB iframe to render this response.
  res.headers.delete("x-frame-options");
  return res;
}

interface EmbeddedRequestParams {
  context: string | null;
  signature: string | null;
}

async function readEmbeddedParams(request: NextRequest): Promise<EmbeddedRequestParams> {
  const queryContext = request.nextUrl.searchParams.get("context");
  const querySignature = request.nextUrl.searchParams.get("signature");
  if (queryContext || querySignature) {
    return { context: queryContext, signature: querySignature };
  }
  const ct = request.headers.get("content-type") || "";
  if (request.method === "POST") {
    try {
      if (ct.includes("application/json")) {
        const body = (await request.json()) as { context?: unknown; signature?: unknown };
        return {
          context: typeof body?.context === "string" ? body.context : null,
          signature: typeof body?.signature === "string" ? body.signature : null,
        };
      } else if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
        const form = await request.formData();
        const context = form.get("context");
        const signature = form.get("signature");
        return {
          context: typeof context === "string" ? context : null,
          signature: typeof signature === "string" ? signature : null,
        };
      }
    } catch {
      return { context: null, signature: null };
    }
  }
  return { context: null, signature: null };
}

async function handle(request: NextRequest): Promise<NextResponse> {
  const params = await readEmbeddedParams(request);
  const verified = verifyFubEmbeddedContext(params.context, params.signature);

  if (!verified.ok) {
    if (verified.reason === "not_configured") {
      return htmlResponse(
        500,
        errorHtml(
          "Embedded app not configured",
          "Your Follow Up Boss embedded app secret hasn't been set in LeadHandler yet. Ask your administrator to finish the embedded-app setup.",
        ),
      );
    }
    if (verified.reason === "missing") {
      return htmlResponse(
        400,
        errorHtml(
          "Open this app from Follow Up Boss",
          "This page only loads when launched from inside Follow Up Boss. Sign in to LeadHandler directly to use the app outside the FUB iframe.",
          "/login",
        ),
      );
    }
    return htmlResponse(
      401,
      errorHtml(
        "Couldn't verify Follow Up Boss",
        "Your session from Follow Up Boss expired or didn't pass verification. Reload the tab inside FUB to try again.",
      ),
    );
  }

  const fubAccountId = extractFubAccountId(verified.payload);
  if (!fubAccountId) {
    return htmlResponse(
      400,
      errorHtml(
        "Missing account info",
        "Follow Up Boss didn't send an account identifier with this request, so we can't match it to a LeadHandler brokerage.",
      ),
    );
  }

  const fubUserId = extractFubUserId(verified.payload);
  if (!fubUserId) {
    return htmlResponse(
      400,
      errorHtml(
        "Missing user info",
        "Follow Up Boss didn't send a user identifier with this request, so we can't open the app for the right person.",
      ),
    );
  }

  const match = await findBrokerageByFubAccountId(fubAccountId);
  if (!match) {
    return htmlResponse(
      404,
      errorHtml(
        "Connect Follow Up Boss in LeadHandler first",
        "We couldn't find a LeadHandler brokerage connected to this Follow Up Boss account. Sign in to LeadHandler and connect Follow Up Boss under Settings → Integrations, then reload this tab.",
        "/login",
      ),
    );
  }

  const embeddedUser = await findAuthorizedFubEmbeddedUser(match.brokerageId, fubUserId);
  if (!embeddedUser) {
    return htmlResponse(
      403,
      errorHtml(
        "User access not connected",
        "Your Follow Up Boss user is not mapped to an active LeadHandler team member for this brokerage. Ask the broker to sync the Follow Up Boss team roster, then reload this panel.",
      ),
    );
  }

  const cookieValue = signFubEmbeddedCookie(match.brokerageId, fubUserId);

  // Redirect into the dashboard; the FUB embedded cookie carries the session.
  const dest = request.nextUrl.clone();
  dest.pathname = "/app/dashboard";
  dest.search = "";
  const redirect = NextResponse.redirect(dest, { status: 303 });
  redirect.cookies.set({
    name: getFubEmbeddedCookieName(),
    value: cookieValue,
    httpOnly: true,
    secure: true,
    sameSite: "none",
    path: "/",
    maxAge: FUB_EMBEDDED_COOKIE_MAX_AGE,
  });
  // Be explicit: do not block the FUB iframe from rendering us.
  redirect.headers.delete("x-frame-options");
  return redirect;
}

export async function GET(request: NextRequest) {
  return handle(request);
}

export async function POST(request: NextRequest) {
  return handle(request);
}
