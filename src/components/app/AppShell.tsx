"use client";

import { Topbar } from "./Topbar";
import { Sidebar } from "./Sidebar";
import { DemoModeBanner } from "./DemoModeBanner";
import { A2PBanner } from "./A2PBanner";
import { TrialBanner } from "./TrialBanner";
import { PastDueGraceBanner } from "./PastDueGraceBanner";
import { OnboardingGuard } from "./OnboardingGuard";
import { ImpersonationBanner } from "./ImpersonationBanner";
import { MobileBottomNav } from "./MobileBottomNav";
import { motion, AnimatePresence } from "framer-motion";
import { usePathname } from "next/navigation";
import type { Role } from "@/lib/types";
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: React.ReactNode;
  session: {
    userId: string;
    role: Role;
    effectiveRole: Role;
    name?: string;
    isDemo: boolean;
    platformRole?: "super_admin" | null;
    subscriptionStatus?: string;
    trialEndDate?: string | null;
  } | null;
  demoEnabled: boolean;
  hasBackendConnected?: boolean;
  isA2PReady?: boolean;
  a2pApproved?: boolean;
  pastDueGraceEndsAt?: string | null;
  disableOnboardingRedirect?: boolean;
}

export function AppShell({
  children,
  session,
  demoEnabled,
  hasBackendConnected = false,
  isA2PReady = true,
  a2pApproved = false,
  pastDueGraceEndsAt = null,
  disableOnboardingRedirect = false,
}: AppShellProps) {
  const isSuperAdminUser = session?.platformRole === "super_admin";
  const isRealOwner = session?.role === "owner";
  const effectiveRole = session?.effectiveRole ?? session?.role ?? "agent";
  const isViewingAs = isRealOwner && effectiveRole !== session?.role;
  const showSuperAdminFeatures = isSuperAdminUser && !isViewingAs;
  const isBrokerLevel = effectiveRole === "owner" || effectiveRole === "broker" || effectiveRole === "broker_pro" || effectiveRole === "broker_essential";
  const pathname = usePathname();
  const isOnboarding = pathname === "/app/onboarding";
  const isLeadDetailPage = /^\/app\/leads\/[^/]+$/.test(pathname ?? "");

  if (isOnboarding) {
    return (
      <div className="min-h-screen bg-slate-50 pt-safe pl-safe pr-safe">
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] lg:pb-[calc(2rem+env(safe-area-inset-bottom,0px))] min-w-0 overflow-x-hidden max-w-full">
          {children}
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50 overflow-x-hidden max-w-full pl-safe pr-safe">
      <Sidebar role={effectiveRole} isSuperAdmin={showSuperAdminFeatures} />
      <div className="flex flex-1 flex-col min-w-0 overflow-x-hidden max-w-full pt-safe md:ml-[220px]">
        <div className={isLeadDetailPage ? "hidden md:block" : "contents"}>
          <Topbar
            session={session ? { name: session.name, role: session.role, effectiveRole } : null}
            demoEnabled={demoEnabled}
            isOwner={isRealOwner}
            isSuperAdmin={isSuperAdminUser}
            showSuperAdminNav={showSuperAdminFeatures}
          />
        </div>
        {showSuperAdminFeatures && <ImpersonationBanner />}
        <div className={isLeadDetailPage ? "hidden md:block" : "contents"}>
          <DemoModeBanner demoEnabled={demoEnabled} />
        </div>
        {isBrokerLevel && session?.subscriptionStatus === "trialing" && (
          <TrialBanner trialEndDate={session?.trialEndDate ?? null} />
        )}
        {pastDueGraceEndsAt && (
          <PastDueGraceBanner graceEndsAt={pastDueGraceEndsAt} />
        )}
        {isBrokerLevel && !demoEnabled && !isA2PReady && (
          <A2PBanner approved={a2pApproved} userId={session?.userId ?? null} />
        )}
        <main
          className={cn(
            "flex-1 min-w-0 overflow-x-hidden max-w-full",
            isLeadDetailPage
              ? "p-0 pb-0 md:p-6 lg:p-8 md:pb-[calc(5rem+env(safe-area-inset-bottom,0px))]"
              : "p-4 sm:p-6 lg:p-8 pb-[calc(5rem+env(safe-area-inset-bottom,0px))]",
          )}
        >
          <OnboardingGuard isOwner={isRealOwner} disabled={disableOnboardingRedirect}>
            <AnimatePresence mode="wait">
              <motion.div
                key={pathname}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] as const }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </OnboardingGuard>
        </main>
        <MobileBottomNav role={effectiveRole} />
      </div>
    </div>
  );
}
