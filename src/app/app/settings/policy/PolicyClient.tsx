"use client";

import { useEffect, useState } from "react";
import { RefreshCw, ShieldCheck, AlertCircle, CheckCircle2 } from "lucide-react";
import Link from "next/link";

interface PolicyField {
  key: string;
  value: unknown;
  isDefault: boolean;
  defaultValue: unknown;
  lastModifiedAt: string | null;
}

interface PolicyData {
  policy: PolicyField[];
  lastModifiedAt: string | null;
  brokerageName: string;
}

const LABELS: Record<string, string> = {
  requireCommitmentBeforeAssignment: "Require Commitment Before Assignment",
  aiReEngageAfterHandoffAllowed: "AI Re-engage After Handoff Allowed",
  callbackSlaMins: "Callback SLA (minutes)",
  criticalRiskAlertEnabled: "Critical Risk Alerts Enabled",
  autoRoutingEnabled: "Auto-routing Enabled",
};

const DESCRIPTIONS: Record<string, string> = {
  requireCommitmentBeforeAssignment: "When enabled, the AI secures a verbal commitment from the lead before routing to an agent.",
  aiReEngageAfterHandoffAllowed: "Allows the AI to re-engage a lead if the agent does not respond within the SLA window.",
  callbackSlaMins: "Maximum minutes an agent has to contact a newly routed lead before escalation.",
  criticalRiskAlertEnabled: "Sends immediate alerts when a lead is flagged as critical risk.",
  autoRoutingEnabled: "Automatically routes qualified leads to the best available agent.",
};

function formatValue(value: unknown): string {
  if (typeof value === "boolean") return value ? "Enabled" : "Disabled";
  if (typeof value === "number") return `${value}`;
  if (value === null || value === undefined) return "—";
  return String(value);
}

function valueColor(value: unknown, isDefault: boolean): string {
  if (isDefault) return "#64748b";
  if (typeof value === "boolean") return value ? "#16a34a" : "#dc2626";
  return "#2563eb";
}

export function PolicyClient() {
  const [data, setData] = useState<PolicyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  async function load(isRefresh = false) {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v2/brokerage/policy");
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? "Failed to load");
      setData(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => { load(); }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <RefreshCw className="h-5 w-5 animate-spin text-blue-600" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <div className="rounded-2xl border border-red-100 bg-red-50 p-6 text-center max-w-sm">
          <AlertCircle className="h-6 w-6 text-red-500 mx-auto mb-2" />
          <p className="text-sm font-medium text-red-700">We couldn&apos;t load your policy settings.</p>
          <p className="mt-1 text-xs text-red-600/80">{error ?? "No data returned"}</p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => load()}
              className="rounded-lg bg-[#111111] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2a2a2a]"
            >
              Try again
            </button>
            <Link
              href="/app/settings"
              className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
            >
              Back to Settings
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const customFields = data.policy.filter((f) => !f.isDefault);
  const defaultFields = data.policy.filter((f) => f.isDefault);

  return (
    <div className="min-h-screen bg-[#fafafa] p-6">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Link href="/app/settings" className="text-sm text-[#888] hover:text-[#444] transition-colors">Settings</Link>
              <span className="text-[#ccc]">/</span>
              <span className="text-sm text-[#444]">Policy</span>
            </div>
            <h1 className="text-xl font-semibold text-[#111]">Brokerage Policy</h1>
            <p className="text-sm text-[#666] mt-0.5">{data.brokerageName}</p>
          </div>
          <button
            onClick={() => load(true)}
            disabled={refreshing}
            className="flex items-center gap-1.5 rounded-xl border border-[#e8e8e8] bg-white px-3 py-1.5 text-xs text-[#444] hover:bg-gray-50 transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {data.lastModifiedAt && (
          <p className="text-xs text-[#999]">
            Last modified: {new Date(data.lastModifiedAt).toLocaleString("en-US", {
              month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
            })}
          </p>
        )}

        <div className="rounded-2xl border border-[#f0f0f0] bg-white shadow-sm overflow-hidden">
          <div className="border-b border-[#f0f0f0] px-6 py-4 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-[#111]">Active Policy Rules</h2>
          </div>
          <div className="divide-y divide-[#f5f5f5]">
            {data.policy.map((field) => (
              <div key={field.key} className="flex items-start gap-4 px-6 py-4">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[#111]">
                    {LABELS[field.key] ?? field.key}
                  </p>
                  {DESCRIPTIONS[field.key] && (
                    <p className="text-xs text-[#888] mt-0.5 leading-relaxed">
                      {DESCRIPTIONS[field.key]}
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span
                    className="text-sm font-semibold"
                    style={{ color: valueColor(field.value, field.isDefault) }}
                  >
                    {formatValue(field.value)}
                  </span>
                  {field.isDefault ? (
                    <span className="text-[10px] text-[#bbb] font-medium">system default</span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[10px] text-blue-600 font-medium">
                      <CheckCircle2 className="h-2.5 w-2.5" /> custom
                    </span>
                  )}
                  {field.lastModifiedAt && (
                    <span className="text-[10px] text-[#bbb]">
                      {new Date(field.lastModifiedAt).toLocaleDateString("en-US", {
                        month: "short", day: "numeric", year: "numeric",
                      })}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {customFields.length > 0 && (
          <div className="rounded-2xl border border-blue-100 bg-blue-50/40 p-4">
            <p className="text-xs text-blue-600 font-medium mb-1">
              {customFields.length} custom override{customFields.length !== 1 ? "s" : ""} active
            </p>
            <p className="text-xs text-[#666]">
              {customFields.map((f) => LABELS[f.key] ?? f.key).join(", ")} differ from system defaults.
              Contact your account manager to change policy settings.
            </p>
          </div>
        )}

        {customFields.length === 0 && (
          <div className="rounded-2xl border border-[#f0f0f0] bg-gray-50/50 p-4">
            <p className="text-xs text-[#888]">
              All policy values are at system defaults. Contact your account manager to customize policy for your brokerage.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
