"use client";

import { useState, useEffect, useCallback } from "react";
import { GlowCard } from "@/components/app/GlowCard";
import {
  TrendingUp,
  TrendingDown,
  Minus,
  Lightbulb,
  Calendar,
  ChevronDown,
  Users,
  Target,
  Clock,
  Skull,
  ArrowUpRight,
  Loader2,
  AlertTriangle,
  DollarSign,
  Send,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { formatSource } from "@/lib/sms/formatters";

interface WeeklyReportData {
  brokerageName: string;
  periodStart: string;
  periodEnd: string;
  weekStart: string;
  weekEnd: string;
  generatedAt: string;
  totalLeads: number;
  totalLeadsPrior: number;
  qualifiedLeads: number;
  qualifiedLeadsPrior: number;
  qualifiedPct: number;
  assignedLeads: number;
  convertedLeads: number;
  convertedLeadsPrior: number;
  deadLeads: number;
  deadLeadsPrior: number;
  deadReasons: { reason: string; count: number }[];
  avgQualificationMinutes: number;
  medianResponseSeconds: number;
  escalationCount: number;
  topSourceByVolume: { source: string; count: number } | null;
  topSourceByQualRate: { source: string; rate: number; count: number; qualified: number } | null;
  sourceBreakdown: { source: string; count: number; qualified: number; qualRate: number }[];
  topAgent: { name: string; assignedLeads: number; qualifiedLeads: number; avgResponseMinutes: number } | null;
  agentStats: { name: string; assignedLeads: number; qualifiedLeads: number; avgResponseMinutes: number }[];
  aiInsight: string;

  // Task #97 canonical metrics
  leadsReceived: number;
  contacted: number;
  replied: number;
  qualified: number;
  committed: number;
  assigned: number;
  firstResponseTimeAvgSec: number;
  firstResponseTimeMedianSec: number;
  agentFollowUpSlaMet: { met: number; total: number; pct: number };
  overdueTasks: {
    count: number;
    items: { taskId: string; leadId: string; leadName: string | null; agentName: string | null; deadline: string; hoursOverdue: number }[];
  };
  rescuedLeads: {
    count: number;
    items: { leadId: string; leadName: string | null; source: string | null; reactivatedAt: string }[];
  };
  estimatedPipeline: { dollars: number; leadCount: number; heuristic: string };
  agentLeaderboard: {
    agentId: string;
    name: string;
    assigned: number;
    qualified: number;
    committed: number;
    rescued: number;
    followUpSlaPct: number;
    followUpSlaMet: number;
    followUpSlaTotal: number;
    lastActionAt: string | null;
    avgResponseSeconds: number;
  }[];
  policyMeta: { callbackSlaMins: number };
}

const WEEK_OPTIONS = [
  { value: 0, label: "This Week" },
  { value: 1, label: "Last Week" },
  { value: 2, label: "2 Weeks Ago" },
  { value: 3, label: "3 Weeks Ago" },
  { value: 4, label: "4 Weeks Ago" },
];

function TrendBadge({ current, prior }: { current: number; prior: number }) {
  if (prior === 0 && current === 0) return null;
  if (prior === 0) return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-full">
      <TrendingUp className="h-3 w-3" /> new
    </span>
  );
  const diff = current - prior;
  const pct = Math.round((diff / prior) * 100);
  if (diff > 0) return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-full">
      <TrendingUp className="h-3 w-3" /> +{pct}%
    </span>
  );
  if (diff < 0) return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-red-600 bg-red-50 px-1.5 py-0.5 rounded-full">
      <TrendingDown className="h-3 w-3" /> {pct}%
    </span>
  );
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#999] bg-[#f5f5f5] px-1.5 py-0.5 rounded-full">
      <Minus className="h-3 w-3" /> 0%
    </span>
  );
}

function formatMinutes(min: number): string {
  if (min <= 0) return "—";
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function fmtUsd(dollars: number): string {
  if (dollars >= 1_000_000) return `$${(dollars / 1_000_000).toFixed(1)}M`;
  if (dollars >= 1_000) return `$${Math.round(dollars / 1_000)}k`;
  return `$${dollars}`;
}

function fmtSeconds(s: number): string {
  if (s <= 0) return "—";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${(s / 3600).toFixed(1)}h`;
}

function fmtRelative(iso: string): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t) || t <= 0) return "—";
  const deltaMs = Date.now() - t;
  if (deltaMs < 0) return "now";
  const mins = Math.round(deltaMs / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function WeeklySummary() {
  const [weeksAgo, setWeeksAgo] = useState(1);
  const [data, setData] = useState<WeeklyReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const handleSendNow = useCallback(async () => {
    setSending(true);
    try {
      const res = await fetch("/api/reports/weekly/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ weeksAgo }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Failed to send report");
      } else if (json.skipped === "no_email_recipients") {
        toast.message("No recipients configured", {
          description: "Add a recipient list in Settings → Notifications, or invite an owner.",
        });
      } else {
        toast.success(`Sent to ${json.sent} recipient${json.sent === 1 ? "" : "s"}`);
      }
    } catch {
      toast.error("Failed to send report");
    } finally {
      setSending(false);
    }
  }, [weeksAgo]);

  const fetchReport = useCallback(async (weeks: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reports/weekly?weeksAgo=${weeks}`);
      if (!res.ok) {
        if (res.status === 403) { setError("forbidden"); return; }
        throw new Error("Failed to fetch");
      }
      const json = await res.json();
      setData(json);
    } catch {
      setError("Failed to load weekly report");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport(weeksAgo);
  }, [weeksAgo, fetchReport]);

  if (error === "forbidden") return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: 0.5 }}
    >
      <GlowCard accent="blue" delay={0.5}>
        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-lg bg-blue-50 flex items-center justify-center">
                <Calendar className="h-4 w-4 text-blue-500" />
              </div>
              <div>
                <h3 className="font-display font-semibold text-[#111] text-sm sm:text-base">Weekly Summary</h3>
                {data && (
                  <p className="text-[11px] text-[#999]">{fmtDate(data.periodStart)} – {fmtDate(data.periodEnd)}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSendNow}
                disabled={sending || loading || !data}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#555] bg-white rounded-lg border border-[#e8e8e8] hover:bg-[#fafafa] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title="Email this report to your configured recipients now"
              >
                {sending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                Send now
              </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setDropdownOpen(!dropdownOpen)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#555] bg-[#f5f5f5] rounded-lg border border-[#e8e8e8] hover:bg-[#eee] transition-colors"
              >
                {WEEK_OPTIONS.find((o) => o.value === weeksAgo)?.label}
                <ChevronDown className="h-3 w-3" />
              </button>
              {dropdownOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setDropdownOpen(false)} />
                  <div className="absolute right-0 top-full mt-1 z-50 bg-white border border-[#e8e8e8] rounded-xl shadow-lg py-1 min-w-[140px]">
                    {WEEK_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => { setWeeksAgo(opt.value); setDropdownOpen(false); }}
                        className={`w-full text-left px-3 py-2 text-xs hover:bg-[#f5f5f5] transition-colors ${
                          weeksAgo === opt.value ? "text-[#111] font-medium bg-[#fafafa]" : "text-[#666]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-5 w-5 text-[#ccc] animate-spin" />
            </div>
          ) : error ? (
            <div className="text-center py-8">
              <p className="text-sm text-[#999]">{error}</p>
            </div>
          ) : data ? (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-[#f9fafb] rounded-xl p-3.5 text-center">
                  <div className="text-xl font-bold text-[#111] tabular-nums">{data.leadsReceived}</div>
                  <div className="text-[11px] text-[#999] mt-0.5">Leads Received</div>
                  <div className="mt-1"><TrendBadge current={data.totalLeads} prior={data.totalLeadsPrior} /></div>
                </div>
                <div className="bg-[#f9fafb] rounded-xl p-3.5 text-center">
                  <div className="text-xl font-bold text-[#111] tabular-nums">{data.contacted}</div>
                  <div className="text-[11px] text-[#999] mt-0.5">Contacted</div>
                </div>
                <div className="bg-[#f9fafb] rounded-xl p-3.5 text-center">
                  <div className="text-xl font-bold text-[#111] tabular-nums">{data.replied}</div>
                  <div className="text-[11px] text-[#999] mt-0.5">Replied</div>
                </div>
                <div className="bg-[#f9fafb] rounded-xl p-3.5 text-center" title="Leads currently in QUALIFIED canonical state — disjoint from Committed">
                  <div className="text-xl font-bold text-emerald-600 tabular-nums">{data.qualified}</div>
                  <div className="text-[11px] text-[#999] mt-0.5">Qualified</div>
                  <div className="mt-1"><TrendBadge current={data.qualifiedLeads} prior={data.qualifiedLeadsPrior} /></div>
                </div>
                <div className="bg-[#f9fafb] rounded-xl p-3.5 text-center" title="Leads in COMMITTED / AGENT_WORKING / COMPLETED — disjoint from Qualified">
                  <div className="text-xl font-bold text-emerald-600 tabular-nums">{data.committed}</div>
                  <div className="text-[11px] text-[#999] mt-0.5">Next Step Scheduled</div>
                </div>
                <div className="bg-[#f9fafb] rounded-xl p-3.5 text-center">
                  <div className="text-xl font-bold text-[#111] tabular-nums">{data.assigned}</div>
                  <div className="text-[11px] text-[#999] mt-0.5">Assigned</div>
                </div>
                <div className="bg-[#f9fafb] rounded-xl p-3.5 text-center">
                  <div className="text-xl font-bold text-[#111] tabular-nums">{data.convertedLeads}</div>
                  <div className="text-[11px] text-[#999] mt-0.5">Converted</div>
                  <div className="mt-1"><TrendBadge current={data.convertedLeads} prior={data.convertedLeadsPrior} /></div>
                </div>
                <div className="bg-[#f9fafb] rounded-xl p-3.5 text-center">
                  <div className="text-xl font-bold text-[#111] tabular-nums">{formatMinutes(data.avgQualificationMinutes)}</div>
                  <div className="text-[11px] text-[#999] mt-0.5">Avg Qual Time</div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="border border-[#f0f0f0] rounded-xl p-4">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#999] font-medium uppercase tracking-wider mb-2">
                    <Clock className="h-3 w-3" /> First-response time
                  </div>
                  <div className="text-sm font-semibold text-[#111] tabular-nums">
                    {fmtSeconds(data.firstResponseTimeAvgSec)} <span className="text-[#999] font-normal">avg</span>
                    <span className="mx-1.5 text-[#ddd]">·</span>
                    {fmtSeconds(data.firstResponseTimeMedianSec)} <span className="text-[#999] font-normal">median</span>
                  </div>
                </div>
                <div className="border border-[#f0f0f0] rounded-xl p-4">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#999] font-medium uppercase tracking-wider mb-2">
                    <CheckCircle2 className="h-3 w-3" /> Agent follow-up SLA
                  </div>
                  <div className={`text-sm font-semibold tabular-nums ${data.agentFollowUpSlaMet.pct >= 70 ? "text-emerald-600" : "text-amber-600"}`}>
                    {data.agentFollowUpSlaMet.met}/{data.agentFollowUpSlaMet.total} ({data.agentFollowUpSlaMet.pct}%)
                  </div>
                  <div className="text-[11px] text-[#999] mt-0.5">≤ {data.policyMeta.callbackSlaMins} min</div>
                </div>
                <div className="border border-[#f0f0f0] rounded-xl p-4">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#999] font-medium uppercase tracking-wider mb-2">
                    <DollarSign className="h-3 w-3" /> Estimated pipeline
                  </div>
                  <div className="text-sm font-semibold text-blue-600 tabular-nums">{fmtUsd(data.estimatedPipeline.dollars)}</div>
                  <div className="text-[11px] text-[#999] mt-0.5">{data.estimatedPipeline.leadCount} committed lead{data.estimatedPipeline.leadCount === 1 ? "" : "s"}</div>
                </div>
              </div>

              {(data.overdueTasks.count > 0 || data.rescuedLeads.count > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {data.overdueTasks.count > 0 && (
                    <div className="border border-red-100 bg-red-50/40 rounded-xl p-4">
                      <div className="flex items-center gap-1.5 text-[11px] text-red-600 font-medium uppercase tracking-wider mb-2">
                        <AlertTriangle className="h-3 w-3" /> Overdue tasks ({data.overdueTasks.count})
                      </div>
                      <ul className="space-y-1.5">
                        {data.overdueTasks.items.slice(0, 4).map((t) => (
                          <li key={t.taskId} className="text-xs text-[#333] flex items-center justify-between">
                            <span className="truncate pr-2">{t.leadName ?? "Lead"}{t.agentName ? ` · ${t.agentName}` : ""}</span>
                            <span className="text-red-600 font-medium tabular-nums shrink-0">{t.hoursOverdue}h</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {data.rescuedLeads.count > 0 && (
                    <div className="border border-emerald-100 bg-emerald-50/40 rounded-xl p-4">
                      <div className="flex items-center gap-1.5 text-[11px] text-emerald-600 font-medium uppercase tracking-wider mb-2">
                        <CheckCircle2 className="h-3 w-3" /> Rescued leads ({data.rescuedLeads.count})
                      </div>
                      <ul className="space-y-1.5">
                        {data.rescuedLeads.items.slice(0, 4).map((l) => (
                          <li key={l.leadId} className="text-xs text-[#333] flex items-center justify-between">
                            <span className="truncate pr-2">{l.leadName ?? "Lead"}{l.source ? ` · ${formatSource(l.source)}` : ""}</span>
                            <span className="text-[#888] shrink-0">{fmtDate(l.reactivatedAt)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {data.topSourceByVolume && (
                  <div className="border border-[#f0f0f0] rounded-xl p-4">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#999] font-medium uppercase tracking-wider mb-2">
                      <Target className="h-3 w-3" /> Top Source (Volume)
                    </div>
                    <div className="text-sm font-semibold text-[#111]">{formatSource(data.topSourceByVolume.source)}</div>
                    <div className="text-xs text-[#888]">{data.topSourceByVolume.count} leads</div>
                  </div>
                )}
                {data.topSourceByQualRate && (
                  <div className="border border-[#f0f0f0] rounded-xl p-4">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#999] font-medium uppercase tracking-wider mb-2">
                      <Target className="h-3 w-3" /> Top Source (Qual Rate)
                    </div>
                    <div className="text-sm font-semibold text-[#111]">{formatSource(data.topSourceByQualRate.source)}</div>
                    <div className="text-xs text-[#888]">{data.topSourceByQualRate.rate}% qualification ({data.topSourceByQualRate.qualified}/{data.topSourceByQualRate.count})</div>
                  </div>
                )}
                {data.topAgent && (
                  <div className="border border-[#f0f0f0] rounded-xl p-4">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#999] font-medium uppercase tracking-wider mb-2">
                      <Users className="h-3 w-3" /> Top Agent
                    </div>
                    <div className="text-sm font-semibold text-[#111]">{data.topAgent.name}</div>
                    <div className="text-xs text-[#888]">
                      {data.topAgent.assignedLeads} assigned, {data.topAgent.qualifiedLeads} qualified
                      {data.topAgent.avgResponseMinutes > 0 && ` · ${formatMinutes(data.topAgent.avgResponseMinutes)} avg response`}
                    </div>
                  </div>
                )}
                {data.deadLeads > 0 && (
                  <div className="border border-[#f0f0f0] rounded-xl p-4">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#999] font-medium uppercase tracking-wider mb-2">
                      <Skull className="h-3 w-3" /> Dead Leads
                    </div>
                    <div className="text-sm font-semibold text-[#111]">{data.deadLeads} leads</div>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {data.deadReasons.slice(0, 3).map((r) => (
                        <span key={r.reason} className="text-[10px] px-2 py-0.5 bg-[#f5f5f5] rounded-full text-[#888]">
                          {r.reason} ({r.count})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {data.escalationCount > 0 && (
                <div className="flex items-center gap-2 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
                  <ArrowUpRight className="h-4 w-4 text-amber-600 shrink-0" />
                  <span className="text-xs text-amber-800">
                    <span className="font-semibold">{data.escalationCount} escalation{data.escalationCount !== 1 ? "s" : ""}</span> — leads reassigned due to slow agent response
                  </span>
                </div>
              )}

              {data.sourceBreakdown.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold text-[#111] mb-2 uppercase tracking-wider">Sources</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#f0f0f0]">
                          <th className="text-left py-2 pr-4 font-medium text-[#999]">Source</th>
                          <th className="text-center py-2 px-2 font-medium text-[#999]">Leads</th>
                          <th className="text-center py-2 px-2 font-medium text-[#999]">Qualified</th>
                          <th className="text-right py-2 pl-2 font-medium text-[#999]">Qual %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.sourceBreakdown.map((s) => (
                          <tr key={s.source} className="border-b border-[#f8f8f8]">
                            <td className="py-2 pr-4 text-[#111] font-medium">{formatSource(s.source)}</td>
                            <td className="py-2 px-2 text-center text-[#666] tabular-nums">{s.count}</td>
                            <td className="py-2 px-2 text-center text-[#666] tabular-nums">{s.qualified}</td>
                            <td className={`py-2 pl-2 text-right tabular-nums font-medium ${s.qualRate >= 50 ? "text-emerald-600" : "text-[#666]"}`}>{s.qualRate}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {data.agentLeaderboard.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold text-[#111] mb-2 uppercase tracking-wider">Agent Leaderboard</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#f0f0f0]">
                          <th className="text-left py-2 pr-4 font-medium text-[#999]">Agent</th>
                          <th className="text-center py-2 px-2 font-medium text-[#999]">Assigned</th>
                          <th className="text-center py-2 px-2 font-medium text-[#999]">Qualified</th>
                          <th className="text-center py-2 px-2 font-medium text-[#999]">Next Step Scheduled</th>
                          <th className="text-center py-2 px-2 font-medium text-[#999]">Rescued</th>
                          <th className="text-right py-2 pl-2 font-medium text-[#999]">SLA</th>
                          <th className="text-right py-2 pl-2 font-medium text-[#999]">Avg Response</th>
                          <th className="text-right py-2 pl-2 font-medium text-[#999]">Last Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.agentLeaderboard.map((a) => (
                          <tr key={a.agentId} className="border-b border-[#f8f8f8]">
                            <td className="py-2 pr-4 text-[#111] font-medium">{a.name}</td>
                            <td className="py-2 px-2 text-center text-[#666] tabular-nums">{a.assigned}</td>
                            <td className="py-2 px-2 text-center text-[#666] tabular-nums">{a.qualified}</td>
                            <td className="py-2 px-2 text-center text-emerald-600 tabular-nums font-medium">{a.committed}</td>
                            <td className="py-2 px-2 text-center text-[#666] tabular-nums">{a.rescued}</td>
                            <td className={`py-2 pl-2 text-right tabular-nums font-medium ${a.followUpSlaPct >= 70 ? "text-emerald-600" : a.followUpSlaTotal === 0 ? "text-[#bbb]" : "text-amber-600"}`}>
                              {a.followUpSlaTotal > 0 ? `${a.followUpSlaPct}%` : "—"}
                            </td>
                            <td className="py-2 pl-2 text-right text-[#666] tabular-nums">{a.avgResponseSeconds > 0 ? fmtSeconds(a.avgResponseSeconds) : "—"}</td>
                            <td className="py-2 pl-2 text-right text-[#999] tabular-nums">{a.lastActionAt ? fmtRelative(a.lastActionAt) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
                <div className="flex items-start gap-2.5">
                  <Lightbulb className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[10px] text-blue-500 font-semibold uppercase tracking-wider mb-1">AI Insight</div>
                    <p className="text-xs text-blue-900 leading-relaxed">{data.aiInsight}</p>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </GlowCard>
    </motion.div>
  );
}
