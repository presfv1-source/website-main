"use client";

import { useState, useEffect, useCallback } from "react";
import type { Role } from "@/lib/types";
import type { Entitlements } from "@/lib/entitlements";
import { hasAtLeastRole, normalizeRole } from "@/lib/roles";

interface UserData {
  role: Role;
  effectiveRole: Role;
  plan: string;
  name: string;
  email: string;
  agentId: string | null;
  isOwner: boolean;
  isAgent: boolean;
  isPro: boolean;
  isSuperAdmin: boolean;
  isRealOwner: boolean;
  isLoaded: boolean;
  entitlements: Entitlements;
}

const DEFAULT_ENTITLEMENTS: Entitlements = {
  canSeeAiScore: false,
  canSeeAiSummary: false,
  canSeeAnalyticsPage: false,
  canSeePerformanceMetrics: false,
  canUseAdvancedRouting: false,
  canUseEscalationRules: false,
  canUseFollowUpSequences: false,
  canUseReEngagement: false,
  canManageBilling: false,
  canManageWebhooks: false,
  canManageAiBehavior: false,
  canSeeAgentLeaderboard: false,
};

const DEFAULT_USER: UserData = {
  role: "agent",
  effectiveRole: "agent",
  plan: "pro",
  name: "",
  email: "",
  agentId: null,
  isOwner: false,
  isAgent: true,
  isPro: false,
  isSuperAdmin: false,
  isRealOwner: false,
  isLoaded: false,
  entitlements: DEFAULT_ENTITLEMENTS,
};

export const SESSION_REFRESH_EVENT = "lh:session-refresh";

export function useUser(): UserData {
  const [user, setUser] = useState<UserData>(DEFAULT_USER);

  const fetchSession = useCallback(() => {
    fetch("/api/auth/session", { credentials: "include" })
      .then((r) => {
        if (!r.ok) return null;
        return r.json();
      })
      .then((json) => {
        if (json?.success && json?.data) {
          const data = json.data;
          const role = normalizeRole(data.role);
          const effectiveRole = normalizeRole(data.effectiveRole ?? data.role);
          const plan = "pro";
          const platformRole = data.platformRole ?? null;
          const isRealOwner = role === "owner";
          const isSuperAdmin = platformRole === "super_admin";

          let finalEntitlements: Entitlements =
            data.entitlements && typeof data.entitlements === "object"
              ? data.entitlements
              : DEFAULT_ENTITLEMENTS;

          setUser({
            role,
            effectiveRole,
            plan,
            name: data.name ?? "",
            email: data.email ?? "",
            agentId: data.agentId ?? null,
            isOwner: hasAtLeastRole(effectiveRole, "broker"),
            isAgent: effectiveRole === "agent",
            isPro: true,
            isSuperAdmin,
            isRealOwner,
            isLoaded: true,
            entitlements: finalEntitlements,
          });
        } else {
          setUser((prev) => ({ ...prev, isLoaded: true }));
        }
      })
      .catch(() => {
        setUser((prev) => ({ ...prev, isLoaded: true }));
      });
  }, []);

  useEffect(() => {
    fetchSession();
  }, [fetchSession]);

  useEffect(() => {
    function handleRefresh() {
      fetchSession();
    }
    window.addEventListener(SESSION_REFRESH_EVENT, handleRefresh);
    return () => window.removeEventListener(SESSION_REFRESH_EVENT, handleRefresh);
  }, [fetchSession]);

  useEffect(() => {
    fetchSession();
  }, [fetchSession]);

  return user;
}
