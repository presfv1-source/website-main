import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getAppRouteAccess, isRoleAllowedFor } from "@/lib/guards";
import { normalizeRole } from "@/lib/roles";
import {
  getFubEmbeddedCookieName,
  verifyFubEmbeddedCookie,
  isFubEmbeddedAllowedPath,
} from "@/lib/integrations/fub-embedded";

// Also set redirect URLs in Clerk Dashboard → Settings → Paths

const isProtectedRoute = createRouteMatcher(["/app(.*)"]);
// Entry point for the FUB embedded iframe. Context HMAC verification happens in the
// route handler itself, so we bypass Clerk auth here.
const isFubEmbeddedEntry = createRouteMatcher(["/app/embedded/fub(.*)"]);

// Local-dev harness: allow booting without real Clerk keys (run-local.bat /
// dummy env). Never active in production — auth fails closed there.
const allowClerklessLocalDev =
  process.env.NODE_ENV !== "production" &&
  (!process.env.CLERK_SECRET_KEY ||
    !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

const bypassClerkForLocalDev = (req: NextRequest) => {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-pathname", req.nextUrl.pathname);
  requestHeaders.set("x-method", req.method);
  return NextResponse.next({ request: { headers: requestHeaders } });
};

const clerkGuard = clerkMiddleware(
  async (auth, req) => {
    // Forward the pathname so server components/layouts can read it via headers().
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-pathname", req.nextUrl.pathname);
    requestHeaders.set("x-method", req.method);
    const passthrough = NextResponse.next({ request: { headers: requestHeaders } });

    if (!isProtectedRoute(req)) return passthrough;

    // The FUB embedded entry route verifies its own base64 context + HMAC signature.
    if (isFubEmbeddedEntry(req)) return passthrough;

    const pathnameForFub = req.nextUrl.pathname;

    // FUB launches the embedded app via the dashboard URL with `context` and
    // `signature` query params. Forward those loads to the entry route so the
    // HMAC gets verified before anything else runs.
    //
    // Always rewrite when `context` is present — even if a previous embedded
    // cookie exists. Otherwise a stale cookie for brokerage A could let an
    // operator from brokerage B see A's dashboard data.
    if (
      pathnameForFub === "/app/dashboard" &&
      (req.nextUrl.searchParams.has("context") || req.nextUrl.searchParams.has("signature"))
    ) {
      const rewritten = req.nextUrl.clone();
      rewritten.pathname = "/app/embedded/fub";
      return NextResponse.rewrite(rewritten);
    }

    // If the request arrives with a valid FUB embedded-session cookie AND the
    // path is on the narrow embedded-allowed list (dashboard only), let it
    // through. Every other /app/* path still requires a real Clerk session.
    const fubCookie = req.cookies.get(getFubEmbeddedCookieName())?.value;
    if (
      fubCookie &&
      isFubEmbeddedAllowedPath(pathnameForFub) &&
      verifyFubEmbeddedCookie(fubCookie)
    ) {
      return passthrough;
    }

    const { sessionClaims } = await auth.protect();
    // Defense-in-depth pre-filter: redirect role-restricted prefixes before
    // the layout guard runs. Layouts remain the source of truth (they
    // honor the View-As cookie); this just blocks the obvious cases fast.
    const pathname = req.nextUrl.pathname;
    const access = getAppRouteAccess(pathname);
    if (access === "any") return passthrough;
    const meta = (sessionClaims?.publicMetadata ?? {}) as {
      role?: unknown;
      platform_role?: unknown;
    };
    // If the token doesn't carry publicMetadata.role (e.g. JWT template
    // not configured), skip the pre-filter and let the layout guard decide.
    if (typeof meta.role !== "string" || meta.role.length === 0) return passthrough;
    const role = normalizeRole(meta.role);
    const platformRole =
      meta.platform_role === "super_admin" ? "super_admin" : null;
    if (!isRoleAllowedFor(access, role, platformRole)) {
      const dest = req.nextUrl.clone();
      dest.pathname = "/app/dashboard";
      dest.search = "";
      return NextResponse.redirect(dest);
    }
    return passthrough;
  },
  {
    signInUrl: "/login",
    signUpUrl: "/signup",
  }
);

export default allowClerklessLocalDev ? bypassClerkForLocalDev : clerkGuard;

export const config = {
  // Proxy always runs on the Node.js runtime, so node:crypto (HMAC) used to
  // verify the FUB embedded-session cookie is available without an explicit
  // runtime segment (Next.js disallows route segment config in proxy files).
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
