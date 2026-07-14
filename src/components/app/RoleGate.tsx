"use client";

import type { ReactNode } from "react";
import type { Role } from "@/lib/types";
import { hasAtLeastRole, ROLE_LABELS } from "@/lib/roles";
import { useUser } from "@/hooks/useUser";
import { useAudit, useAuditLog } from "@/lib/auditContext";

interface RoleGateProps {
  minRole: Role;
  children: ReactNode;
  fallback?: ReactNode;
}

export function RoleGate({ minRole, children, fallback }: RoleGateProps) {
  const { role, isLoaded } = useUser();
  const { active, simulatedRole } = useAudit();

  const effectiveRole = active ? simulatedRole : role;
  const allowed = hasAtLeastRole(effectiveRole, minRole);

  useAuditLog(`role:${minRole}`, allowed, "RoleGate");

  if (!isLoaded && !active) return null;

  if (!allowed) {
    if (active) {
      return (
        <div className="relative rounded-xl border-2 border-red-500/60">
          <div className="absolute -top-3 left-3 bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full z-10">
            BLOCKED — requires {ROLE_LABELS[minRole]}+
          </div>
          {fallback ?? null}
        </div>
      );
    }
    return fallback ? <>{fallback}</> : null;
  }

  if (active) {
    return (
      <div className="relative rounded-xl border-2 border-green-500/60">
        <div className="absolute -top-3 left-3 bg-green-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full z-10">
          PASS — {ROLE_LABELS[minRole]}+
        </div>
        {children}
      </div>
    );
  }

  return <>{children}</>;
}
