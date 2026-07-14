"use client";

import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, X } from "lucide-react";
import { CRM_PROVIDERS, type CrmProviderConfig } from "@/lib/integrations/crm-registry";
import { CrmSetupPanel } from "@/components/shared/CrmSetupPanel";

function CrmLogo({ providerId, size = 32 }: { providerId: string; size?: number }) {
  const iconSize = size * 0.5;
  const configs: Record<string, { bg: string; color: string }> = {
    followupboss: { bg: "bg-orange-100", color: "#c2410c" },
    kvcore: { bg: "bg-blue-100", color: "#1d4ed8" },
    sierra: { bg: "bg-emerald-100", color: "#047857" },
    liondesk: { bg: "bg-amber-100", color: "#b45309" },
  };
  const cfg = configs[providerId] ?? { bg: "bg-gray-100", color: "#6b7280" };

  const icons: Record<string, React.ReactNode> = {
    followupboss: (
      <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.22.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z" fill={cfg.color}/>
      </svg>
    ),
    kvcore: (
      <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
        <path d="M3 3h7l-4 9 4 9H3l4-9L3 3z" fill={cfg.color}/>
        <path d="M14 3h7l-4 9 4 9h-7l4-9-4-9z" fill={cfg.color} opacity={0.6}/>
      </svg>
    ),
    sierra: (
      <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
        <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" stroke={cfg.color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    ),
    liondesk: (
      <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
        <path d="M12 2a5 5 0 015 5c0 2.76-2.24 5-5 5s-5-2.24-5-5a5 5 0 015-5z" fill={cfg.color}/>
        <path d="M12 14c-5.33 0-8 2.67-8 4v2h16v-2c0-1.33-2.67-4-8-4z" fill={cfg.color} opacity={0.6}/>
      </svg>
    ),
  };

  return (
    <div
      className={`${cfg.bg} rounded-xl flex items-center justify-center shrink-0`}
      style={{ width: size, height: size }}
    >
      {icons[providerId] ?? (
        <span className="font-bold text-gray-500" style={{ fontSize: size * 0.35 }}>?</span>
      )}
    </div>
  );
}

interface CrmPickerGridProps {
  variant?: "settings" | "onboarding";
  onConnectionChange?: (connected: boolean, provider?: string) => void;
}

interface ConnectionState {
  provider: string | null;
  status: string;
  enabled: boolean;
  agentCount?: number;
  lastSyncAt?: string | null;
  lastError?: string | null;
}

export function CrmPickerGrid({ variant = "settings", onConnectionChange }: CrmPickerGridProps) {
  const [connection, setConnection] = useState<ConnectionState>({
    provider: null,
    status: "not_connected",
    enabled: true,
  });
  const [selectedProvider, setSelectedProvider] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);
  const [loading, setLoading] = useState(true);

  const isOnboarding = variant === "onboarding";

  useEffect(() => {
    fetch("/api/integrations/crm/connect", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d.connected) {
          setConnection({
            provider: d.provider,
            status: "connected",
            enabled: d.enabled !== false,
            agentCount: d.agentCount,
            lastSyncAt: d.lastSyncAt,
            lastError: d.lastError,
          });
          setSelectedProvider(d.provider);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleToggleEnabled = useCallback(async (enabled: boolean) => {
    if (!connection.provider) return;
    setToggling(true);
    setConnection((prev) => ({ ...prev, enabled }));
    try {
      const res = await fetch("/api/integrations/crm/connect", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ provider: connection.provider, enabled }),
      });
      const d = await res.json();
      if (!d.success) {
        setConnection((prev) => ({ ...prev, enabled: !enabled }));
      }
    } catch {
      setConnection((prev) => ({ ...prev, enabled: !enabled }));
    } finally {
      setToggling(false);
    }
  }, [connection.provider]);

  function handleSelectProvider(providerId: string) {
    if (providerId === "kvcore" || providerId === "sierra") return;
    setSelectedProvider(selectedProvider === providerId ? null : providerId);
  }

  function handleConnected(providerId: string, result: { agentCount?: number }) {
    setConnection({
      provider: providerId,
      status: "connected",
      enabled: true,
      agentCount: result.agentCount,
      lastSyncAt: new Date().toISOString(),
      lastError: null,
    });
    onConnectionChange?.(true, providerId);
  }

  function handleDisconnected() {
    setConnection({ provider: null, status: "not_connected", enabled: true });
    setSelectedProvider(null);
    onConnectionChange?.(false);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="w-5 h-5 border-2 border-[#ccc] border-t-[#333] rounded-full animate-spin" />
      </div>
    );
  }

  const connectedProvider = connection.provider;

  return (
    <div className="space-y-3">
      <div className={`grid gap-3 ${isOnboarding ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 sm:grid-cols-2"}`}>
        {CRM_PROVIDERS.map((crm) => {
          const comingSoon = crm.id === "kvcore" || crm.id === "sierra";
          const isConnected = connectedProvider === crm.id && connection.status === "connected";
          const isSelected = selectedProvider === crm.id;
          return (
            <button
              key={crm.id}
              type="button"
              disabled={comingSoon}
              onClick={() => handleSelectProvider(crm.id)}
              className={`
                relative rounded-xl border-2 p-4 text-left transition-all duration-200
                ${comingSoon
                  ? "border-[#e8e8e8] bg-[#f7f7f7] opacity-70 cursor-not-allowed"
                  : isConnected
                  ? "border-emerald-300 bg-emerald-50/40"
                  : isSelected
                    ? "border-blue-300 bg-blue-50/30 shadow-sm"
                    : "border-[#e8e8e8] hover:border-[#ccc] hover:bg-[#fafafa] cursor-pointer"
                }
              `}
            >
              <div className="flex items-start gap-3">
                <CrmLogo providerId={crm.id} size={40} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-[#111] text-sm">{crm.displayName}</span>
                    {comingSoon && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        Coming soon
                      </span>
                    )}
                    {isConnected && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-[#888] mt-0.5 leading-relaxed">{crm.description}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <AnimatePresence>
        {selectedProvider && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className={`rounded-xl border p-4 mt-1 ${
              connection.provider === selectedProvider && connection.status === "connected"
                ? "border-emerald-200 bg-emerald-50/20"
                : "border-[#e2e2e2] bg-[#fafafa]"
            }`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <CrmLogo providerId={selectedProvider} size={28} />
                  <span className="font-semibold text-sm text-[#111]">
                    {CRM_PROVIDERS.find((c) => c.id === selectedProvider)?.displayName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedProvider(null)}
                  className="text-[#bbb] hover:text-[#666] transition-colors p-1"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <CrmSetupPanel
                provider={CRM_PROVIDERS.find((c) => c.id === selectedProvider)!}
                status={connection.provider === selectedProvider ? connection.status : "not_connected"}
                onStatusChange={(status) => {
                  if (status === "connected") {
                    setConnection((prev) => ({ ...prev, provider: selectedProvider, status: "connected" }));
                  } else {
                    setConnection((prev) => ({ ...prev, status }));
                  }
                }}
                onConnected={(result) => handleConnected(selectedProvider, result)}
                onDisconnected={handleDisconnected}
                variant={variant}
                enabled={connection.enabled}
                onToggleEnabled={!isOnboarding ? handleToggleEnabled : undefined}
                toggling={toggling}
                lastSync={connection.lastSyncAt}
                lastErr={connection.lastError}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
