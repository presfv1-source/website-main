"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { useSearchParams } from "next/navigation";
import type { Role } from "./types";
import type { Entitlements } from "./entitlements";
import { getEntitlements } from "./entitlements";
import { PLAN_TO_ROLE } from "./roles";

export interface AuditLogEntry {
  featureKey: string;
  allowed: boolean;
  componentName: string;
  entitlements: Partial<Entitlements>;
  timestamp: number;
}

interface AuditState {
  active: boolean;
  simulatedPlan: "pro";
  simulatedRole: Role;
  logs: AuditLogEntry[];
  simulatedEntitlements: Entitlements;
}

interface AuditContextValue extends AuditState {
  setSimulatedPlan: (plan: "pro") => void;
  setSimulatedRole: (role: Role) => void;
  addLog: (entry: Omit<AuditLogEntry, "timestamp">) => void;
  clearLogs: () => void;
  setActive: (active: boolean) => void;
}

const defaultEntitlements = getEntitlements("agent");

const AuditContext = createContext<AuditContextValue>({
  active: false,
  simulatedPlan: "pro",
  simulatedRole: "agent",
  logs: [],
  simulatedEntitlements: defaultEntitlements,
  setSimulatedPlan: () => {},
  setSimulatedRole: () => {},
  addLog: () => {},
  clearLogs: () => {},
  setActive: () => {},
});

function planToRole(plan: "pro"): Role {
  return PLAN_TO_ROLE[plan] ?? "broker";
}

function resolveEntitlements(
  plan: "pro",
  role: Role
): Entitlements {
  const planRole = planToRole(plan);
  const effectiveRole =
    (["owner"].includes(role) ? role : undefined) ??
    (planRole === "broker" || role === "broker" ? "broker" : role);
  return getEntitlements(effectiveRole);
}

export function AuditProvider({ children }: { children: ReactNode }) {
  const searchParams = useSearchParams();

  const auditParam = searchParams.get("audit");
  const planParam = searchParams.get("plan") as "pro" | null;
  const roleParam = searchParams.get("role") as Role | null;

  const initialActive = auditParam === "1";
  const initialPlan: "pro" =
    planParam === "pro" || planParam === "pro" ? planParam : "pro";
  const initialRole: Role =
    roleParam &&
    ["agent", "broker", "broker", "owner"].includes(roleParam)
      ? roleParam
      : "agent";

  const [active, setActive] = useState(initialActive);
  const [simulatedPlan, setSimulatedPlan] =
    useState<"pro">(initialPlan);
  const [simulatedRole, setSimulatedRole] = useState<Role>(initialRole);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);

  useEffect(() => {
    if (auditParam === "1") {
      setActive(true);
      if (planParam === "pro" || planParam === "pro") {
        setSimulatedPlan(planParam);
      }
      if (
        roleParam &&
        ["agent", "broker", "broker", "owner"].includes(roleParam)
      ) {
        setSimulatedRole(roleParam);
      }
    }
  }, [auditParam, planParam, roleParam]);

  const simulatedEntitlements = resolveEntitlements(simulatedPlan, simulatedRole);

  const addLog = useCallback(
    (entry: Omit<AuditLogEntry, "timestamp">) => {
      setLogs((prev) => [...prev, { ...entry, timestamp: Date.now() }]);
    },
    []
  );

  const clearLogs = useCallback(() => {
    setLogs([]);
  }, []);

  return (
    <AuditContext.Provider
      value={{
        active,
        simulatedPlan,
        simulatedRole,
        logs,
        simulatedEntitlements,
        setSimulatedPlan,
        setSimulatedRole,
        addLog,
        clearLogs,
        setActive,
      }}
    >
      {children}
    </AuditContext.Provider>
  );
}

export function useAudit() {
  return useContext(AuditContext);
}

export function useAuditLog(
  featureKey: string,
  allowed: boolean,
  componentName: string
) {
  const { active, addLog, simulatedEntitlements } = useContext(AuditContext);

  useEffect(() => {
    if (!active) return;
    addLog({
      featureKey,
      allowed,
      componentName,
      entitlements: simulatedEntitlements,
    });
  }, [active, featureKey, allowed, componentName, addLog, simulatedEntitlements]);
}
