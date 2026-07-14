"use client";

import type { ReactNode } from "react";
import type { EntitlementKey } from "@/lib/entitlements";
import { ENTITLEMENT_LABELS } from "@/lib/entitlements";
import { useUser } from "@/hooks/useUser";
import { useAudit, useAuditLog } from "@/lib/auditContext";
import { UpgradeCard } from "./UpgradeCard";

interface PlanGateProps {
  feature: EntitlementKey;
  children: ReactNode;
  fallback?: ReactNode;
}

export function PlanGate({ feature, children, fallback }: PlanGateProps) {
  const { entitlements, isLoaded } = useUser();
  const { active, simulatedEntitlements } = useAudit();

  const effectiveEntitlements = active ? simulatedEntitlements : entitlements;
  const allowed = effectiveEntitlements[feature];

  useAuditLog(feature, allowed, "PlanGate");

  if (!isLoaded && !active) return null;

  if (!allowed) {
    if (active) {
      return (
        <div className="relative rounded-xl border-2 border-red-500/60">
          <div className="absolute -top-3 left-3 bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full z-10">
            BLOCKED — {ENTITLEMENT_LABELS[feature]}
          </div>
          {fallback !== undefined ? <>{fallback}</> : <UpgradeCard feature={ENTITLEMENT_LABELS[feature]} />}
        </div>
      );
    }
    if (fallback !== undefined) return <>{fallback}</>;
    return <UpgradeCard feature={ENTITLEMENT_LABELS[feature]} />;
  }

  if (active) {
    return (
      <div className="relative rounded-xl border-2 border-green-500/60">
        <div className="absolute -top-3 left-3 bg-green-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full z-10">
          PASS — {ENTITLEMENT_LABELS[feature]}
        </div>
        {children}
      </div>
    );
  }

  return <>{children}</>;
}
