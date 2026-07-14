"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

interface OnboardingGuardProps {
  isOwner: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}

const EXEMPT_PATHS = ["/app/onboarding", "/app/choose-plan", "/app/billing", "/app/account"];

export function OnboardingGuard({ isOwner, disabled = false, children }: OnboardingGuardProps) {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (disabled || !isOwner || EXEMPT_PATHS.some((p) => pathname.startsWith(p))) {
      return;
    }

    async function checkAccess() {
      try {
        const onbRes = await fetch("/api/onboarding", { credentials: "include" });
        const onb = await onbRes.json();
        if (onb.success && onb.data && !onb.data.done) {
          router.replace("/app/onboarding");
        }
      } catch {}
    }

    checkAccess();
  }, [disabled, isOwner, pathname, router]);

  return <>{children}</>;
}
