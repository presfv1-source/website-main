import type { Metadata } from "next";
import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession, getDemoEnabled } from "@/lib/auth";
import { getBrokerageByUserEmail, getBrokerageById } from "@/lib/db/queries";
import { isA2PReady } from "@/lib/config";
import { isOwner, isBrokerOrAbove } from "@/lib/roles";
import { AppShell } from "@/components/app/AppShell";
import { Skeleton } from "@/components/ui/skeleton";
import { AuditProvider } from "@/lib/auditContext";
import { NO_INDEX_ROBOTS } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "LeadHandler App",
    template: "%s | LeadHandler App",
  },
  robots: NO_INDEX_ROBOTS,
};

const PAST_DUE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

// Paths inside /app/* that must remain reachable without an active subscription.
const GATE_EXEMPT_PATHS = [
  "/app/onboarding",
  "/app/choose-plan",
  "/app/billing",
  "/app/account",
];

function isGateExempt(pathname: string | null): boolean {
  if (!pathname) return false;
  return GATE_EXEMPT_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

async function AppLayoutInner({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  const demoEnabled = await getDemoEnabled(session);
  const hdrs = await headers();
  const pathname = hdrs.get("x-pathname");
  const bypassOnboardingRedirect = session?.userId === "dev-bypass-user";

  let subscriptionStatus = session?.subscriptionStatus;
  let trialEndDate: string | null = null;
  let pastDueSince: Date | null = null;
  let a2pApproved = false;
  let brokerageLaunchedAt: Date | null = null;
  if (session && !session.isDemo) {
    try {
      const brokerage = session.email
        ? await getBrokerageByUserEmail(session.email)
        : session.brokerageId
        ? await getBrokerageById(session.brokerageId)
        : null;
      if (brokerage?.subscriptionStatus) subscriptionStatus = brokerage.subscriptionStatus;
      if (brokerage?.trialEndDate) trialEndDate = brokerage.trialEndDate.toISOString();
      if (brokerage?.subscriptionPastDueSince) pastDueSince = brokerage.subscriptionPastDueSince;
      if (brokerage?.twilioMessagingServiceSid && brokerage?.twilioFromNumber) a2pApproved = true;
      brokerageLaunchedAt = brokerage?.launchedAt ?? null;
    } catch (error) {
      // Local/dev resilience: do not hard-crash the entire app shell if
      // brokerage hydration times out. Keep rendering with session defaults.
      console.warn("[app/layout] Failed to hydrate brokerage context:", error);
    }
  }
  const sessionWithStatus = session
    ? { ...session, subscriptionStatus, trialEndDate }
    : null;

  // Funnel any owner/broker (including super_admin) into /app/onboarding when
  // their brokerage has an active subscription but hasn't been launched yet.
  // Exempt the onboarding/billing/account/owner routes so they can still get
  // around if they need to.
  if (
    session &&
    !session.isDemo &&
    !bypassOnboardingRedirect &&
    !isGateExempt(pathname) &&
    !pathname?.startsWith("/app/owner") &&
    !brokerageLaunchedAt &&
    isBrokerOrAbove(session.effectiveRole ?? session.role)
  ) {
    const status = subscriptionStatus ?? "inactive";
    if (status === "active" || status === "trialing") {
      redirect("/app/onboarding");
    }
  }

  // Server-side gate. Skips super_admin, demo mode, and exempt paths.
  if (
    session &&
    !session.isDemo &&
    session.platformRole !== "super_admin" &&
    !isGateExempt(pathname)
  ) {
    const status = subscriptionStatus ?? "inactive";
    const isActive = status === "active" || status === "trialing";
    const isPastDue = status === "past_due";
    const effectiveRole = session.effectiveRole ?? session.role;
    const ownerRole = isOwner(effectiveRole);

    let inGrace = false;
    if (isPastDue && ownerRole && pastDueSince) {
      inGrace = Date.now() - pastDueSince.getTime() < PAST_DUE_GRACE_MS;
    }

    if (!isActive && !inGrace) {
      // Inactive / unknown / canceled → choose-plan; past_due (or grace expired) → billing.
      const dest =
        status === "past_due" || status === "canceled" ? "/app/billing" : "/app/choose-plan";
      redirect(dest);
    }
  }

  const ownerRoleForBanner = session ? isOwner(session.effectiveRole ?? session.role) : false;
  const showPastDueBanner =
    !!session &&
    !session.isDemo &&
    session.platformRole !== "super_admin" &&
    ownerRoleForBanner &&
    subscriptionStatus === "past_due" &&
    !!pastDueSince;
  const pastDueGraceEndsAt = showPastDueBanner && pastDueSince
    ? new Date(pastDueSince.getTime() + PAST_DUE_GRACE_MS).toISOString()
    : null;

  return (
    <AuditProvider>
      <AppShell
        session={sessionWithStatus}
        demoEnabled={demoEnabled}
        hasBackendConnected={true}
        isA2PReady={isA2PReady && a2pApproved}
        a2pApproved={a2pApproved}
        pastDueGraceEndsAt={pastDueGraceEndsAt}
        disableOnboardingRedirect={bypassOnboardingRedirect}
      >
        {children}
      </AppShell>
    </AuditProvider>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen min-w-0">
          <Skeleton className="hidden md:block w-[220px] shrink-0 rounded-none" />
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            <Skeleton className="h-14 w-full shrink-0 rounded-none" />
            <div className="flex-1 p-4 md:p-6 lg:p-8 overflow-auto">
              <div className="max-w-6xl mx-auto space-y-6">
                <Skeleton className="h-10 w-48" />
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
                  {[...Array(6)].map((_, i) => (
                    <Skeleton key={i} className="h-24 rounded-xl" />
                  ))}
                </div>
                <Skeleton className="h-64 w-full rounded-xl" />
              </div>
            </div>
          </div>
        </div>
      }
    >
      <AppLayoutInner>{children}</AppLayoutInner>
    </Suspense>
  );
}
