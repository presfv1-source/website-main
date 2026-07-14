"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { ArrowLeft, Phone, Plus, X, Building2, CheckCircle, AlertTriangle, XCircle, Activity, RefreshCw, Loader2, Shield } from "lucide-react";
import { PlatformVoicePanel } from "@/components/owner/PlatformVoicePanel";
import { VoiceRuntimeCard } from "@/components/owner/VoiceRuntimeCard";

interface DeliveryStats {
  total: number;
  sent: number;
  failed: number;
  pending: number;
  failureRate: number;
}

interface RecentFailure {
  id: string;
  toNumber: string;
  errorMessage: string | null;
  createdAt: string;
}

interface NumberEntry {
  id: string;
  name: string;
  twilioFromNumber: string | null;
  twilioNumberSid: string | null;
  numberProvisionedAt: string | null;
  webhookStatus: "ok" | "misconfigured" | "unknown" | "no_number";
  lastSmsActivity: string | null;
  deliveryStats: DeliveryStats;
  recentFailures: RecentFailure[];
}

function WebhookBadge({ status }: { status: NumberEntry["webhookStatus"] }) {
  switch (status) {
    case "ok":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700 border border-green-200">
          <CheckCircle className="w-3 h-3" />
          Webhooks OK
        </span>
      );
    case "misconfigured":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
          <AlertTriangle className="w-3 h-3" />
          Webhooks Misconfigured
        </span>
      );
    case "unknown":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-gray-50 text-gray-500 border border-gray-200">
          <Shield className="w-3 h-3" />
          Status Unknown
        </span>
      );
    case "no_number":
    default:
      return null;
  }
}

function DeliveryStatsDisplay({ stats }: { stats: DeliveryStats }) {
  if (stats.total === 0) {
    return <span className="text-xs text-gray-400">No SMS activity (30d)</span>;
  }

  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="text-gray-500">{stats.total} msgs</span>
      <span className="text-green-600">{stats.sent} sent</span>
      {stats.failed > 0 && (
        <span className="text-red-600">{stats.failed} failed ({stats.failureRate}%)</span>
      )}
      {stats.pending > 0 && (
        <span className="text-amber-600">{stats.pending} pending</span>
      )}
    </div>
  );
}

function TimeAgo({ date }: { date: string | null }) {
  if (!date) return <span className="text-xs text-gray-400">Never</span>;
  const d = new Date(date);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  let label: string;
  if (diffMins < 1) label = "Just now";
  else if (diffMins < 60) label = `${diffMins}m ago`;
  else if (diffHours < 24) label = `${diffHours}h ago`;
  else label = `${diffDays}d ago`;

  return <span className="text-xs text-gray-500">{label}</span>;
}

export default function OwnerNumbersPage() {
  const [entries, setEntries] = useState<NumberEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNumber, setEditNumber] = useState("");
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<Record<string, string[]>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const fetchData = useCallback(async (showRefresh = false) => {
    if (showRefresh) setRefreshing(true);
    try {
      const r = await fetch("/api/owner/numbers", { credentials: "include" });
      const json = await r.json();
      if (json?.success) setEntries(json.data);
    } catch {
      setError("Failed to load number data");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleAssign = async (brokerageId: string) => {
    if (!editNumber.trim()) return;
    setActionLoading(brokerageId);
    setError(null);
    try {
      const res = await fetch("/api/owner/numbers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ brokerageId, twilioFromNumber: editNumber.trim(), action: "assign" }),
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Failed to assign number");
        return;
      }
      if (json.warnings?.length) {
        setWarnings((prev) => ({ ...prev, [brokerageId]: json.warnings }));
      }
      setEditingId(null);
      setEditNumber("");
      await fetchData();
    } catch {
      setError("Network error — please try again");
    } finally {
      setActionLoading(null);
    }
  };

  const handleRelease = async (brokerageId: string) => {
    if (!confirm("Release this number? This will remove it from your Twilio account.")) return;
    setActionLoading(brokerageId);
    setError(null);
    try {
      const res = await fetch("/api/owner/numbers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ brokerageId, action: "release" }),
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error?.message || "Failed to release number");
        return;
      }
      setWarnings((prev) => {
        const next = { ...prev };
        delete next[brokerageId];
        return next;
      });
      await fetchData();
    } catch {
      setError("Network error — please try again");
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link
            href="/app/owner"
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Admin Console
          </Link>
          <h1 className="text-2xl font-semibold tracking-normal text-gray-950 flex items-center gap-2">
            <Phone className="w-6 h-6 text-gray-400" />
            Voice And Phone
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Manage Twilio number assignments across brokerages, plus the platform voice runtime
          </p>
        </div>
        <button
          onClick={() => fetchData(true)}
          disabled={refreshing}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 flex items-start gap-2">
          <XCircle className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-red-800">{error}</p>
            <button
              onClick={() => setError(null)}
              className="text-xs text-red-600 hover:text-red-800 mt-1"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-gray-500">
            <Loader2 className="w-5 h-5 animate-spin" />
            Loading numbers...
          </div>
        ) : entries.length === 0 ? (
          <div className="p-8 text-center text-gray-500">No brokerages found</div>
        ) : (
          <div className="divide-y divide-gray-100">
            {entries.map((entry) => {
              const isExpanded = expandedId === entry.id;
              const entryWarnings = warnings[entry.id];
              const isActionLoading = actionLoading === entry.id;

              return (
                <div key={entry.id} className="hover:bg-gray-50/50 transition-colors">
                  <div className="px-4 py-3 flex items-center gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-gray-400 flex-shrink-0" />
                        <span className="font-medium text-gray-900 truncate">{entry.name}</span>
                      </div>
                      <div className="flex items-center gap-3 mt-1 ml-6">
                        {editingId === entry.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="tel"
                              value={editNumber}
                              onChange={(e) => setEditNumber(e.target.value)}
                              placeholder="+15551234567"
                              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-900 text-sm w-44 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                              onKeyDown={(e) => e.key === "Enter" && handleAssign(entry.id)}
                              disabled={isActionLoading}
                            />
                            <button
                              onClick={() => handleAssign(entry.id)}
                              disabled={isActionLoading}
                              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 transition-colors disabled:opacity-50 flex items-center gap-1"
                            >
                              {isActionLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                              Save
                            </button>
                            <button
                              onClick={() => { setEditingId(null); setEditNumber(""); }}
                              className="px-2 py-1.5 rounded-lg text-gray-500 hover:text-gray-700 transition-colors"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className={entry.twilioFromNumber ? "text-gray-900 font-mono text-sm" : "text-gray-400 text-sm"}>
                              {entry.twilioFromNumber || "Not assigned"}
                            </span>
                            <WebhookBadge status={entry.webhookStatus} />
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 flex-shrink-0">
                      {entry.twilioFromNumber && (
                        <div className="text-right hidden sm:block">
                          <DeliveryStatsDisplay stats={entry.deliveryStats} />
                          <div className="flex items-center gap-1 justify-end mt-0.5">
                            <Activity className="w-3 h-3 text-gray-400" />
                            <span className="text-xs text-gray-400">Last: </span>
                            <TimeAgo date={entry.lastSmsActivity} />
                          </div>
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        {entry.twilioFromNumber && (
                          <>
                            {entry.recentFailures.length > 0 && (
                              <button
                                onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-amber-50 text-amber-700 hover:bg-amber-100 transition-colors border border-amber-200"
                              >
                                <AlertTriangle className="w-3 h-3" />
                                {entry.recentFailures.length} issues
                              </button>
                            )}
                            <button
                              onClick={() => handleRelease(entry.id)}
                              disabled={isActionLoading}
                              className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-red-500/10 text-red-600 hover:bg-red-500/20 transition-colors disabled:opacity-50"
                            >
                              {isActionLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
                              Release
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => {
                            setEditingId(entry.id);
                            setEditNumber(entry.twilioFromNumber || "");
                          }}
                          disabled={isActionLoading}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-blue-500/10 text-blue-600 hover:bg-blue-500/20 transition-colors disabled:opacity-50"
                        >
                          <Plus className="w-3 h-3" />
                          {entry.twilioFromNumber ? "Change" : "Assign"}
                        </button>
                      </div>
                    </div>
                  </div>

                  {entryWarnings && entryWarnings.length > 0 && (
                    <div className="px-4 pb-3 ml-6">
                      {entryWarnings.map((w, i) => (
                        <div key={i} className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 rounded-md px-3 py-2 border border-amber-200">
                          <AlertTriangle className="w-3 h-3 mt-0.5 flex-shrink-0" />
                          {w}
                        </div>
                      ))}
                    </div>
                  )}

                  {isExpanded && entry.recentFailures.length > 0 && (
                    <div className="px-4 pb-3 ml-6">
                      <div className="bg-gray-50 rounded-lg border border-gray-200 overflow-hidden">
                        <div className="px-3 py-2 bg-gray-100 border-b border-gray-200">
                          <span className="text-xs font-medium text-gray-700">Recent Delivery Failures</span>
                        </div>
                        <div className="divide-y divide-gray-100">
                          {entry.recentFailures.map((f) => (
                            <div key={f.id} className="px-3 py-2 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-mono text-gray-600">{f.toNumber}</span>
                                <span className="text-gray-400">
                                  {new Date(f.createdAt).toLocaleDateString()} {new Date(f.createdAt).toLocaleTimeString()}
                                </span>
                              </div>
                              {f.errorMessage && (
                                <p className="text-red-600 mt-0.5">{f.errorMessage}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <VoiceRuntimeCard />

      <PlatformVoicePanel />
    </div>
  );
}
