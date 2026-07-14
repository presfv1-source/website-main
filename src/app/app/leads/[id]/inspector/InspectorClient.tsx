"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, RefreshCw, Shield, TrendingUp, ListChecks, AlertTriangle, CheckCircle2, User, Zap } from "lucide-react";
import Link from "next/link";
import { leadFullPageHref } from "@/lib/ui/lead-route-paths";

interface StateSnapshot {
  id: string;
  name: string;
  phone: string;
  status: string;
  ownershipState: string | null;
  conversationState: string | null;
  nbaAction: string | null;
  nbaReason: string | null;
  nbaComputedAt: string | null;
  riskLevel: string | null;
  riskLevelReason: string | null;
  qualificationPct: number | null;
  blockers: string[] | null;
  aiScore: number | null;
  aiSummary: string | null;
  outcomeType: string | null;
  outcomeNote: string | null;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  playbookName: string | null;
  createdAt: string;
  updatedAt: string;
}

interface NbaEntry {
  action: string;
  reason: string;
  riskLevel?: string | null;
  qualificationPct?: number | null;
  computedAt: string;
  triggeredBy?: string | null;
}

interface DecisionOutcome {
  nbaAction: string;
  nbaReason: string;
  nbaComputedAt: string;
  outcomeType: string;
  elapsedMs: number;
  recordedAt: string;
}

interface OwnershipEntry {
  id: string;
  fromState: string | null;
  toState: string | null;
  changedByName: string | null;
  notes: string | null;
  createdAt: string | null;
}

interface OverrideLogEntry {
  id: string;
  humanAction: string;
  humanActionDetail: string | null;
  overriddenNbaAction: string | null;
  overriddenNbaReason: string | null;
  leadSource: string | null;
  createdAt: string;
}

interface InspectorData {
  stateSnapshot: StateSnapshot;
  nbaHistory: NbaEntry[];
  decisionOutcomes: DecisionOutcome[];
  handoffSnapshot: Record<string, unknown> | null;
  ownershipHistory: OwnershipEntry[];
  overrideLogs: OverrideLogEntry[];
}

function Badge({ label, color }: { label: string; color: string }) {
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium"
      style={{ background: color + "18", color, border: `1px solid ${color}30` }}
    >
      {label}
    </span>
  );
}

function SectionCard({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-[#f0f0f0] bg-white p-6 shadow-sm">
      <div className="flex items-center gap-2 mb-4">
        <Icon className="h-4 w-4 text-blue-600" />
        <h3 className="font-semibold text-[#111] text-sm">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function riskColor(risk: string | null) {
  if (risk === "critical") return "#ef4444";
  if (risk === "high") return "#f97316";
  if (risk === "medium") return "#f59e0b";
  return "#22c55e";
}

function nbaColor(action: string | null) {
  if (action === "route_now") return "#2563eb";
  if (action === "secure_commitment") return "#7c3aed";
  if (action === "hold") return "#f59e0b";
  if (action === "await_info") return "#64748b";
  if (action === "re_engage") return "#06b6d4";
  if (action === "close") return "#ef4444";
  return "#6b7280";
}

function fmtMs(ms: number) {
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  return `${Math.round(ms / 3_600_000)}h`;
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}

export function InspectorClient({ leadId }: { leadId: string }) {
  const [data, setData] = useState<InspectorData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}/inspector`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? "Failed to load");
      setData(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [leadId]);

  useEffect(() => { void load(); }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="h-6 w-6 animate-spin text-blue-600" />
          <p className="text-sm text-[#666]">Loading inspector data…</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="rounded-2xl border border-red-100 bg-red-50 p-6 text-center max-w-md">
          <AlertTriangle className="h-6 w-6 text-red-500 mx-auto mb-2" />
          <p className="text-sm text-red-600">{error ?? "No data"}</p>
        </div>
      </div>
    );
  }

  const snap = data.stateSnapshot;

  return (
    <div className="min-h-screen bg-[#fafafa] p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href={leadFullPageHref(leadId, { returnTo: `/app/leads/${leadId}/inspector` })}
              className="flex items-center gap-1.5 text-sm text-[#666] hover:text-[#111] transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to lead
            </Link>
            <span className="text-[#ddd]">/</span>
            <h1 className="text-lg font-semibold text-[#111]">
              Inspector — {snap.name}
            </h1>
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

        <SectionCard title="Current State" icon={Shield}>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: "Status", value: snap.status },
              { label: "Ownership", value: snap.ownershipState ?? "—" },
              { label: "Conv. State", value: snap.conversationState ?? "—" },
              { label: "Outcome", value: snap.outcomeType ?? "none" },
            ].map(({ label, value }) => (
              <div key={label} className="rounded-xl bg-gray-50/70 border border-[#f0f0f0] p-3">
                <p className="text-[10px] font-medium uppercase tracking-wider text-[#888] mb-1">{label}</p>
                <p className="text-sm font-semibold text-[#111]">{value}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="rounded-xl bg-gray-50/70 border border-[#f0f0f0] p-3">
              <p className="text-[10px] font-medium uppercase tracking-wider text-[#888] mb-1">NBA Action</p>
              <Badge label={snap.nbaAction ?? "none"} color={nbaColor(snap.nbaAction)} />
            </div>
            <div className="rounded-xl bg-gray-50/70 border border-[#f0f0f0] p-3">
              <p className="text-[10px] font-medium uppercase tracking-wider text-[#888] mb-1">Risk</p>
              <Badge label={snap.riskLevel ?? "none"} color={riskColor(snap.riskLevel)} />
            </div>
            <div className="rounded-xl bg-gray-50/70 border border-[#f0f0f0] p-3">
              <p className="text-[10px] font-medium uppercase tracking-wider text-[#888] mb-1">Qual %</p>
              <p className="text-sm font-semibold text-[#111]">{snap.qualificationPct != null ? `${snap.qualificationPct}%` : "—"}</p>
            </div>
            <div className="rounded-xl bg-gray-50/70 border border-[#f0f0f0] p-3">
              <p className="text-[10px] font-medium uppercase tracking-wider text-[#888] mb-1">Agent</p>
              <p className="text-sm font-semibold text-[#111]">{snap.assignedAgentName ?? "Unassigned"}</p>
            </div>
          </div>
          {snap.nbaReason && (
            <div className="mt-4 rounded-xl bg-blue-50/60 border border-blue-100 p-3">
              <p className="text-[10px] font-medium uppercase tracking-wider text-blue-500 mb-1">NBA Reason</p>
              <p className="text-sm text-[#333]">{snap.nbaReason}</p>
            </div>
          )}
          {snap.blockers && snap.blockers.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {snap.blockers.map((b) => (
                <span key={b} className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-100 px-2.5 py-0.5 text-xs text-red-600">
                  <AlertTriangle className="h-3 w-3" /> {b}
                </span>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="NBA Decision History" icon={TrendingUp}>
          {data.nbaHistory.length === 0 ? (
            <p className="text-sm text-[#888]">No history recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {[...data.nbaHistory].reverse().map((entry, i) => (
                <div key={i} className="flex items-start gap-3 rounded-xl border border-[#f0f0f0] bg-gray-50/60 p-3">
                  <Badge label={entry.action} color={nbaColor(entry.action)} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-[#444] leading-relaxed">{entry.reason}</p>
                    {entry.riskLevel && (
                      <span className="text-[10px] text-[#888] mt-0.5 inline-block">
                        Risk: <span style={{ color: riskColor(entry.riskLevel) }}>{entry.riskLevel}</span>
                        {entry.qualificationPct != null && ` · Qual: ${entry.qualificationPct}%`}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-[#aaa] whitespace-nowrap mt-0.5">{fmtDate(entry.computedAt)}</p>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Decision Outcomes" icon={CheckCircle2}>
          {data.decisionOutcomes.length === 0 ? (
            <p className="text-sm text-[#888]">No outcome pairings recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {data.decisionOutcomes.map((o, i) => (
                <div key={i} className="flex items-center gap-3 rounded-xl border border-[#f0f0f0] bg-gray-50/60 p-3">
                  <Badge label={o.nbaAction} color={nbaColor(o.nbaAction)} />
                  <span className="text-[#ccc] text-xs">→</span>
                  <Badge label={o.outcomeType} color={o.outcomeType === "converted" ? "#22c55e" : "#f97316"} />
                  <span className="text-xs text-[#888]">in {fmtMs(o.elapsedMs)}</span>
                  <span className="ml-auto text-[10px] text-[#aaa]">{fmtDate(o.recordedAt)}</span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Override Log" icon={Zap}>
          {data.overrideLogs.length === 0 ? (
            <p className="text-sm text-[#888]">No overrides recorded.</p>
          ) : (
            <div className="space-y-2">
              {data.overrideLogs.map((o) => (
                <div key={o.id} className="rounded-xl border border-[#f0f0f0] bg-gray-50/60 p-3">
                  <div className="flex items-center justify-between mb-1">
                    <Badge label={o.humanAction.replace(/_/g, " ")} color="#7c3aed" />
                    <span className="text-[10px] text-[#aaa]">{fmtDate(o.createdAt)}</span>
                  </div>
                  {o.humanActionDetail && <p className="text-xs text-[#555]">{o.humanActionDetail}</p>}
                  {o.overriddenNbaAction && (
                    <p className="text-[10px] text-[#888] mt-1">
                      NBA was: <span className="font-medium">{o.overriddenNbaAction}</span>
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Ownership History" icon={User}>
          {data.ownershipHistory.length === 0 ? (
            <p className="text-sm text-[#888]">No ownership changes recorded.</p>
          ) : (
            <div className="space-y-2">
              {data.ownershipHistory.map((h) => (
                <div key={h.id} className="flex items-center gap-3 rounded-xl border border-[#f0f0f0] bg-gray-50/60 p-3 text-sm">
                  <span className="text-[#888]">{h.fromState ?? "—"}</span>
                  <span className="text-[#ccc]">→</span>
                  <span className="font-medium text-[#111]">{h.toState ?? "—"}</span>
                  {h.changedByName && <span className="text-[#888] text-xs">by {h.changedByName}</span>}
                  {h.notes && <span className="text-[10px] text-[#aaa] truncate max-w-[200px]">{h.notes}</span>}
                  {h.createdAt && <span className="ml-auto text-[10px] text-[#aaa]">{fmtDate(h.createdAt)}</span>}
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        {data.handoffSnapshot && (
          <SectionCard title="Handoff Snapshot" icon={ListChecks}>
            <pre className="text-xs text-[#444] bg-gray-50 rounded-xl border border-[#f0f0f0] p-4 overflow-x-auto whitespace-pre-wrap">
              {JSON.stringify(data.handoffSnapshot, null, 2)}
            </pre>
          </SectionCard>
        )}
      </div>
    </div>
  );
}
