"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Eye, EyeOff, ExternalLink, Loader2, AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

interface CrmImportedAgent {
  externalId: string;
  email: string;
  name?: string;
  phone?: string;
  isNew: boolean;
  userId: string;
}

interface CrmImportResult {
  agentsImported?: number;
  agentsSkipped?: number;
  agents?: CrmImportedAgent[];
  tagsSynced?: number;
  tags?: { externalId: string; name: string }[];
}

interface CrmSetupPanelProps {
  provider: {
    id: string;
    displayName: string;
    apiKeyHelpUrl: string;
    apiKeyHelpText: string;
    apiKeyPlaceholder: string;
  };
  status: string;
  onStatusChange: (status: string) => void;
  onConnected?: (result: { agentCount?: number; importResult?: CrmImportResult }) => void;
  onDisconnected?: () => void;
  variant?: "settings" | "onboarding";
  enabled?: boolean;
  onToggleEnabled?: (enabled: boolean) => void;
  toggling?: boolean;
  lastSync?: string | null;
  lastErr?: string | null;
}

export function CrmSetupPanel({
  provider,
  status,
  onStatusChange,
  onConnected,
  onDisconnected,
  variant = "settings",
  enabled = true,
  onToggleEnabled,
  toggling = false,
  lastSync,
  lastErr,
}: CrmSetupPanelProps) {
  const [apiKey, setApiKey] = useState("");
  const [keyVisible, setKeyVisible] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ success: boolean; agentCount?: number; error?: string } | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [fubDiagnostic, setFubDiagnostic] = useState<null | {
    apiKeyValid: boolean;
    agentCount: number;
    peopleTotal: number;
    sample: Array<{ externalId: string; name?: string; email?: string; phone?: string; decision: string; reason: string; usedPlaceholderPhone?: boolean }>;
    error?: string;
  }>(null);
  const [diagnosing, setDiagnosing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [fubHealth, setFubHealth] = useState<null | {
    connected: boolean;
    accountIdentifier?: string | null;
    credential?: { status: string; lastCheckedAt: string | null };
    intake?: { setupStatus: string; liveStatus: string; registeredEvents: string[]; lastReceivedAt: string | null; lastReconciledAt: string | null };
    writeback?: { status: string; queued: number; dead: number; lastSucceededAt: string | null };
    lastError?: string | null;
  }>(null);

  const connected = status === "connected";
  const isOnboarding = variant === "onboarding";
  const isFub = provider.id === "followupboss";

  const refreshFubHealth = useCallback(async () => {
    if (!isFub || !connected) return;
    try {
      const response = await fetch("/api/integrations/followupboss/health", { credentials: "include" });
      const data = await response.json();
      if (data.success && data.data) setFubHealth(data.data);
    } catch {
      // Connection controls remain usable if health evidence is temporarily unavailable.
    }
  }, [connected, isFub]);

  useEffect(() => {
    void refreshFubHealth();
  }, [refreshFubHealth]);

  async function handleFubDiagnostic() {
    setDiagnosing(true);
    setFubDiagnostic(null);
    try {
      const res = await fetch("/api/integrations/followupboss/diagnostic", { credentials: "include" });
      const d = await res.json();
      if (d.success && d.data) {
        setFubDiagnostic(d.data);
        toast.success(`FUB connection OK — ${d.data.peopleTotal} people in FUB, ${d.data.agentCount} agents`);
        await refreshFubHealth();
      } else {
        const err = d.data?.error ?? d.error ?? "Diagnostic failed";
        setFubDiagnostic({ apiKeyValid: false, agentCount: 0, peopleTotal: 0, sample: [], error: err });
        toast.error(err);
      }
    } catch {
      toast.error("Failed to run FUB diagnostic");
    } finally {
      setDiagnosing(false);
    }
  }

  async function handleFubSync() {
    setSyncing(true);
    try {
      const res = await fetch("/api/integrations/followupboss/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ maxLeads: 200 }),
      });
      const d = await res.json();
      if (d.success && d.data) {
        const { imported, updated, skipped, errors, totalFetched } = d.data;
        toast.success(`Sync complete — fetched ${totalFetched}, imported ${imported}, updated ${updated}, skipped ${skipped}${errors ? `, errors ${errors}` : ""}`);
        await refreshFubHealth();
      } else {
        toast.error(d.data?.error ?? d.error ?? "Sync failed");
      }
    } catch {
      toast.error("Failed to sync FUB leads");
    } finally {
      setSyncing(false);
    }
  }

  async function handleRetryFubWritebacks() {
    try {
      const response = await fetch("/api/integrations/followupboss/health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "retry_failed_writebacks" }),
      });
      const data = await response.json();
      if (!data.success) throw new Error(data.error ?? "Retry failed");
      toast.success(`${data.data?.retried ?? 0} Follow Up Boss update${data.data?.retried === 1 ? "" : "s"} queued for retry`);
      await refreshFubHealth();
    } catch {
      toast.error("Could not retry Follow Up Boss updates");
    }
  }

  async function handleTestConnection() {
    if (!apiKey.trim()) return;
    setTesting(true);
    setResult(null);
    try {
      const res = await fetch(isFub ? "/api/integrations/followupboss/apikey" : "/api/integrations/crm/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(isFub ? { apiKey: apiKey.trim() } : { provider: provider.id, apiKey: apiKey.trim() }),
      });
      const d = await res.json();
      if (d.success) {
        setResult({ success: true, agentCount: d.agentCount });
        onStatusChange("connected");
        onConnected?.({ agentCount: d.agentCount, importResult: d.importResult ?? undefined });
        const importMsg = d.importResult?.agentsImported
          ? ` — imported ${d.importResult.agentsImported} agent${d.importResult.agentsImported === 1 ? "" : "s"}`
          : "";
        toast.success(`Connected to ${provider.displayName} — found ${d.agentCount} agent${d.agentCount === 1 ? "" : "s"}${importMsg}`);
      } else {
        setResult({ success: false, error: d.error ?? "Connection failed" });
        toast.error(d.error ?? "Connection failed");
      }
    } catch {
      setResult({ success: false, error: "Failed to test connection" });
      toast.error("Failed to test connection");
    } finally {
      setTesting(false);
    }
  }

  async function handleRetest() {
    setTesting(true);
    setResult(null);
    try {
      const res = await fetch(
        isFub ? "/api/integrations/followupboss/apikey?retest=true" : "/api/integrations/crm/connect",
        { credentials: "include" },
      );
      const d = await res.json();
      if (d.connected && (isFub || d.provider === provider.id)) {
        setResult({ success: true, agentCount: d.agentCount });
        toast.success(`Connection verified — ${d.agentCount ?? 0} agent${d.agentCount === 1 ? "" : "s"} found`);
        if (isFub) await refreshFubHealth();
      } else {
        setResult({ success: false, error: "Connection is no longer active" });
        toast.error("Connection is no longer active");
      }
    } catch { toast.error("Failed to test connection"); }
    finally { setTesting(false); }
  }

  async function handleRemove() {
    setDisconnecting(true);
    try {
      const res = await fetch(
        isFub ? "/api/integrations/followupboss/disconnect" : `/api/integrations/crm/connect?provider=${provider.id}`,
        { method: isFub ? "POST" : "DELETE", credentials: "include" },
      );
      const d = await res.json();
      if (d.success) {
        onStatusChange("disconnected");
        setApiKey("");
        setResult(null);
        onDisconnected?.();
        toast.success(`${provider.displayName} disconnected`);
        if (Array.isArray(d.warnings) && d.warnings.length > 0) toast.warning(d.warnings[0]);
      } else {
        toast.error(d.error ?? "Failed to disconnect");
      }
    } catch { toast.error("Failed to disconnect"); }
    finally { setDisconnecting(false); }
  }

  return (
    <div className="space-y-3">
      {!isOnboarding && connected && lastSync && (
        <span className="text-[10px] text-[#bbb] block">
          Last synced: {new Date(lastSync).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
        </span>
      )}
      {!isOnboarding && (isFub ? fubHealth?.lastError : lastErr) && (
        <span className="text-[10px] text-red-500 block">{isFub ? fubHealth?.lastError : lastErr}</span>
      )}

      {connected || result?.success ? (
        isOnboarding ? (
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-emerald-600 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" />
              Connected{result?.agentCount ? ` — found ${result.agentCount} agent${result.agentCount === 1 ? "" : "s"} in your account` : ""}
            </span>
            <button
              type="button"
              onClick={handleRemove}
              disabled={disconnecting}
              className="text-[10px] text-red-400 hover:text-red-500 font-sans underline"
            >
              Disconnect
            </button>
          </div>
        ) : (
          <div className="space-y-3 pt-2 border-t border-[#eee]">
            {onToggleEnabled && (
              <div className="flex items-center justify-between">
                <div>
                  <label className="font-medium text-sm">Push qualified leads</label>
                  <p className="text-xs text-[#999] mt-0.5">When enabled, qualified leads are automatically sent to {provider.displayName}.</p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onToggleEnabled(!enabled)}
                  disabled={toggling}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${enabled ? "bg-blue-600" : "bg-gray-200"}`}
                  aria-label="Toggle push qualified leads"
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${enabled ? "translate-x-6" : "translate-x-1"}`} />
                </Button>
              </div>
            )}
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                variant="outline"
                size="sm"
                onClick={handleRetest}
                disabled={testing}
                className="gap-1.5 text-xs h-7"
              >
                {testing ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
                Re-test
              </Button>
              {isFub && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleFubDiagnostic}
                    disabled={diagnosing}
                    className="gap-1.5 text-xs h-7"
                  >
                    {diagnosing ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                    Test FUB
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleFubSync}
                    disabled={syncing}
                    className="gap-1.5 text-xs h-7"
                  >
                    {syncing ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                    Sync FUB Now
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={handleRemove}
                disabled={disconnecting}
                className="text-[11px] text-red-400 hover:text-red-500 hover:bg-red-50 h-7"
              >
                Remove
              </Button>
            </div>
            {isFub && (
              <p className="text-[11px] text-[#999]">
                Connecting registers FUB person create and update webhooks. Use <strong>Sync FUB Now</strong> to backfill existing people.
              </p>
            )}
            {isFub && fubHealth?.connected && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]">
                <div className="rounded-md border border-[#e8e8e8] bg-white p-2">
                  <div className="font-medium text-[#333]">Connection</div>
                  <div className={fubHealth.credential?.status === "verified" ? "text-emerald-600" : "text-amber-600"}>
                    {fubHealth.credential?.status === "verified"
                      ? "Credential verified"
                      : fubHealth.credential?.status === "unchecked"
                        ? "Re-test required"
                        : "Needs attention"}
                  </div>
                  {fubHealth.accountIdentifier && (
                    <div className="mt-0.5 text-[#777] break-all">Account {fubHealth.accountIdentifier}</div>
                  )}
                </div>
                <div className="rounded-md border border-[#e8e8e8] bg-white p-2">
                  <div className="font-medium text-[#333]">Lead intake</div>
                  <div className={fubHealth.intake?.setupStatus !== "ready"
                    ? "text-amber-600"
                    : fubHealth.intake?.liveStatus === "verified"
                      ? "text-emerald-600"
                      : "text-[#777]"}>
                    {fubHealth.intake?.setupStatus !== "ready"
                      ? "Webhook setup incomplete"
                      : fubHealth.intake?.liveStatus === "verified"
                        ? `Last received ${new Date(fubHealth.intake.lastReceivedAt!).toLocaleString()}`
                        : "Ready · not tested yet"}
                  </div>
                </div>
                <div className="rounded-md border border-[#e8e8e8] bg-white p-2">
                  <div className="font-medium text-[#333]">Write-back</div>
                  <div className={fubHealth.writeback?.status === "verified"
                    ? "text-emerald-600"
                    : fubHealth.writeback?.status === "untested"
                      ? "text-[#777]"
                      : "text-amber-600"}>
                    {fubHealth.writeback?.status === "verified"
                      ? `Last success ${new Date(fubHealth.writeback.lastSucceededAt!).toLocaleString()}`
                      : fubHealth.writeback?.status === "untested"
                        ? "Not tested yet"
                      : fubHealth.writeback?.status === "retrying"
                        ? `${fubHealth.writeback.queued} update${fubHealth.writeback.queued === 1 ? "" : "s"} retrying`
                        : `${fubHealth.writeback?.dead ?? 0} update${fubHealth.writeback?.dead === 1 ? "" : "s"} needs action`}
                  </div>
                  {(fubHealth.writeback?.dead ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={handleRetryFubWritebacks}
                      className="mt-1 font-medium text-blue-600 hover:text-blue-700 underline"
                    >
                      Retry updates
                    </button>
                  )}
                </div>
              </div>
            )}
            {isFub && fubDiagnostic && (
              <div className="border border-[#eee] rounded-md p-2.5 bg-[#fafafa] text-xs space-y-1.5">
                {fubDiagnostic.error ? (
                  <p className="text-red-500 flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    {fubDiagnostic.error}
                  </p>
                ) : (
                  <>
                    <p className="font-medium text-[#333]">
                      FUB has {fubDiagnostic.peopleTotal} people total · {fubDiagnostic.agentCount} agents
                    </p>
                    {fubDiagnostic.sample.length > 0 ? (
                      <ul className="space-y-1">
                        {fubDiagnostic.sample.slice(0, 10).map((row) => (
                          <li key={row.externalId} className="flex items-start justify-between gap-2 border-t border-[#eee] pt-1 first:border-t-0 first:pt-0">
                            <div className="min-w-0">
                              <div className="truncate font-medium text-[#222]">{row.name ?? row.email ?? `Person ${row.externalId}`}</div>
                              <div className="truncate text-[#888] text-[10px]">{row.email ?? ""}{row.email && row.phone ? " · " : ""}{row.phone ?? ""}</div>
                            </div>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                              row.decision === "would_import" ? "bg-emerald-50 text-emerald-700" :
                              row.decision === "would_update" ? "bg-blue-50 text-blue-700" :
                              "bg-amber-50 text-amber-700"
                            }`} title={row.reason}>
                              {row.decision.replace("would_", "")}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[#888]">No people returned from FUB (account empty or filtered).</p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )
      ) : (
        <div className="space-y-2.5">
          <div className="relative">
            <Input
              type={keyVisible ? "text" : "password"}
              value={apiKey}
              onChange={(e) => { setApiKey(e.target.value); setResult(null); }}
              placeholder={provider.apiKeyPlaceholder}
              className="h-9 text-sm rounded-lg font-mono text-[12px] pr-10"
            />
            <button
              type="button"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#bbb] hover:text-[#666] transition-colors"
              onClick={() => setKeyVisible(!keyVisible)}
            >
              {keyVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
          {isFub && (
            <p className="text-[11px] text-[#888]">
              Use the Follow Up Boss account owner&apos;s API key; only the owner can manage lead-intake webhooks.
            </p>
          )}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={handleTestConnection}
              disabled={testing || !apiKey.trim()}
              className={`gap-1.5 text-xs h-8 ${isOnboarding ? "font-sans bg-[#111] hover:bg-[#222] text-white" : "bg-[#111] text-white"}`}
            >
              {testing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Testing...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3 w-3" />
                  {isOnboarding ? "Test Connection" : "Test & Connect"}
                </>
              )}
            </Button>
            <a
              href={provider.apiKeyHelpUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`text-[11px] text-[#888] hover:text-[#555] flex items-center gap-1 ${isOnboarding ? "font-sans" : ""}`}
            >
              {provider.apiKeyHelpText} <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          {result && !result.success && (
            <p className="text-xs text-red-500 flex items-center gap-1 mt-1">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {result.error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
