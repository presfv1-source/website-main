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
  CalendarCheck,
  Clock,
  Loader2,
  Mail,
  Printer,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { motion } from "framer-motion";
import { formatSource } from "@/lib/sms/formatters";

interface MonthlyReportData {
  brokerageName: string;
  monthLabel: string;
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
  appointmentCount: number;
  appointmentCountPrior: number;
  handoffCount: number;
  avgHandoffResponseMinutes: number;
  avgQualificationMinutes: number;
  medianResponseSeconds: number;
  escalationCount: number;
  topSourceByVolume: { source: string; count: number } | null;
  topSourceByQualRate: { source: string; rate: number; count: number; qualified: number } | null;
  sourceBreakdown: { source: string; count: number; qualified: number; qualRate: number }[];
  topAgent: { name: string; assignedLeads: number; qualifiedLeads: number; avgResponseMinutes: number } | null;
  agentStats: { name: string; assignedLeads: number; qualifiedLeads: number; convertedLeads: number; avgResponseMinutes: number }[];
  rescueStats: { rescued: number; reactivated: number; reactivationRate: number };
  highlights: string[];
}

const MONTH_OPTIONS = [
  { value: 0, label: "This Month (so far)" },
  { value: 1, label: "Last Month" },
  { value: 2, label: "2 Months Ago" },
  { value: 3, label: "3 Months Ago" },
  { value: 4, label: "4 Months Ago" },
  { value: 5, label: "5 Months Ago" },
  { value: 6, label: "6 Months Ago" },
];

function TrendBadge({ current, prior }: { current: number; prior: number }) {
  if (prior === 0 && current === 0) return null;
  if (prior === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-full">
        <TrendingUp className="h-3 w-3" /> new
      </span>
    );
  }
  const diff = current - prior;
  const pct = Math.round((diff / prior) * 100);
  if (diff > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-full">
        <TrendingUp className="h-3 w-3" /> +{pct}%
      </span>
    );
  }
  if (diff < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-red-600 bg-red-50 px-1.5 py-0.5 rounded-full">
        <TrendingDown className="h-3 w-3" /> {pct}%
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#999] bg-[#f5f5f5] px-1.5 py-0.5 rounded-full">
      <Minus className="h-3 w-3" /> 0%
    </span>
  );
}

function formatResponse(seconds: number): string {
  if (!seconds || seconds <= 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${(seconds / 3600).toFixed(1)}h`;
}

export function MonthlySummary() {
  const [monthsAgo, setMonthsAgo] = useState(1);
  const [data, setData] = useState<MonthlyReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [emailing, setEmailing] = useState(false);
  const [emailStatus, setEmailStatus] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const fetchReport = useCallback(async (m: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reports/monthly?monthsAgo=${m}`, { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Failed (${res.status})`);
      }
      const json = (await res.json()) as MonthlyReportData;
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load report");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport(monthsAgo);
  }, [monthsAgo, fetchReport]);

  useEffect(() => {
    if (!emailStatus) return;
    const t = setTimeout(() => setEmailStatus(null), 4000);
    return () => clearTimeout(t);
  }, [emailStatus]);

  const handleEmailMe = async () => {
    setEmailing(true);
    setEmailStatus(null);
    try {
      const res = await fetch("/api/reports/monthly/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthsAgo }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || `Failed (${res.status})`);
      }
      setEmailStatus({ kind: "ok", msg: `Sent to ${body.sentTo}` });
    } catch (e) {
      setEmailStatus({ kind: "err", msg: e instanceof Error ? e.message : "Failed to send" });
    } finally {
      setEmailing(false);
    }
  };

  const handlePrint = () => {
    if (typeof window !== "undefined") window.print();
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      data-monthly-report
      className="mt-8 print:mt-0"
    >
      <style jsx global>{`
        @media print {
          html, body { background: white !important; margin: 0 !important; padding: 0 !important; }
          body * { visibility: hidden !important; }
          [data-monthly-report], [data-monthly-report] * { visibility: visible !important; }
          [data-monthly-report] {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 16px !important;
            box-shadow: none !important;
          }
          [data-monthly-report] .print-hide { display: none !important; }
          @page { margin: 14mm; }
        }
      `}</style>

      <GlowCard className="p-0 overflow-hidden">
        <div className="bg-gradient-to-br from-blue-50 via-white to-white border-b border-slate-200/80 px-6 py-4 flex items-center justify-between gap-3 flex-wrap print:bg-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-600/10 flex items-center justify-center">
              <Calendar className="h-4.5 w-4.5 text-blue-600" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900">Monthly Performance Report</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {data ? `${data.brokerageName} — ${data.monthLabel}` : "Loading…"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 print-hide">
            <div className="relative">
              <select
                value={monthsAgo}
                onChange={(e) => setMonthsAgo(Number(e.target.value))}
                className="appearance-none bg-white border border-slate-200 rounded-lg pl-3 pr-8 py-1.5 text-[13px] text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
              >
                {MONTH_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
            </div>

            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 bg-white border border-slate-200 hover:border-slate-300 rounded-lg px-3 py-1.5 text-[13px] text-slate-700 transition-colors"
            >
              <Printer className="h-3.5 w-3.5" /> Print / PDF
            </button>

            <button
              onClick={handleEmailMe}
              disabled={emailing || loading || !data}
              className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors"
            >
              {emailing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
              Email me this
            </button>
          </div>

          {emailStatus && (
            <div className="basis-full print-hide">
              <div
                className={`mt-1 inline-flex items-center gap-1.5 text-[12px] px-2.5 py-1 rounded-md ${
                  emailStatus.kind === "ok"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-red-50 text-red-700"
                }`}
              >
                {emailStatus.kind === "ok" ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5" />
                )}
                {emailStatus.msg}
              </div>
            </div>
          )}
        </div>

        <div className="p-6">
          {loading && !data && (
            <div className="flex items-center justify-center py-16 text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading report…
            </div>
          )}

          {error && !loading && (
            <div className="rounded-lg bg-red-50 border border-red-100 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          {data && !error && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
                <KpiTile
                  label="Leads"
                  value={data.totalLeads}
                  icon={<Users className="h-4 w-4" />}
                  trend={<TrendBadge current={data.totalLeads} prior={data.totalLeadsPrior} />}
                />
                <KpiTile
                  label="Qualified"
                  value={data.qualifiedLeads}
                  hint={`${data.qualifiedPct}% qual rate`}
                  icon={<Target className="h-4 w-4" />}
                  accent="emerald"
                  trend={<TrendBadge current={data.qualifiedLeads} prior={data.qualifiedLeadsPrior} />}
                />
                <KpiTile
                  label="Appts Booked"
                  value={data.appointmentCount}
                  icon={<CalendarCheck className="h-4 w-4" />}
                  accent="blue"
                  trend={<TrendBadge current={data.appointmentCount} prior={data.appointmentCountPrior} />}
                />
                <KpiTile
                  label="Median Response"
                  value={formatResponse(data.medianResponseSeconds)}
                  icon={<Clock className="h-4 w-4" />}
                  accent="slate"
                />
              </div>

              {data.highlights.length > 0 && (
                <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-4 mb-6">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Lightbulb className="h-4 w-4 text-blue-600" />
                    <span className="text-[12px] font-semibold text-slate-900 uppercase tracking-wide">
                      Highlights
                    </span>
                  </div>
                  <ul className="space-y-1.5">
                    {data.highlights.map((h, i) => (
                      <li key={i} className="text-[13px] text-slate-700 leading-relaxed flex gap-2">
                        <span className="text-blue-500 shrink-0">•</span>
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {data.agentStats.length > 0 && (
                <div className="mb-6">
                  <h3 className="text-[12px] font-semibold text-slate-900 uppercase tracking-wide mb-2">
                    Agent Performance
                  </h3>
                  <div className="hidden md:block overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50">
                        <tr className="text-[11px] text-slate-500 uppercase tracking-wide">
                          <th className="text-left px-3 py-2 font-medium">Agent</th>
                          <th className="text-center px-3 py-2 font-medium">Assigned</th>
                          <th className="text-center px-3 py-2 font-medium">Qual</th>
                          <th className="text-center px-3 py-2 font-medium">Won</th>
                          <th className="text-center px-3 py-2 font-medium">Avg Response</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.agentStats.slice(0, 10).map((a) => (
                          <tr key={a.name} className="text-[13px]">
                            <td className="px-3 py-2.5 text-slate-800 font-medium">{a.name}</td>
                            <td className="px-3 py-2.5 text-center text-slate-600">{a.assignedLeads}</td>
                            <td className="px-3 py-2.5 text-center text-slate-600">{a.qualifiedLeads}</td>
                            <td className="px-3 py-2.5 text-center text-emerald-600 font-semibold">
                              {a.convertedLeads}
                            </td>
                            <td className="px-3 py-2.5 text-center text-slate-600">
                              {a.avgResponseMinutes > 0 ? `${a.avgResponseMinutes}m` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="md:hidden space-y-2">
                    {data.agentStats.slice(0, 10).map((a) => (
                      <div
                        key={a.name}
                        className="rounded-lg border border-slate-200 bg-white p-3"
                      >
                        <div className="text-[13px] font-semibold text-slate-800 mb-2 truncate">
                          {a.name}
                        </div>
                        <div className="grid grid-cols-4 gap-2 text-center">
                          <div>
                            <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-0.5">
                              Assigned
                            </div>
                            <div className="text-[13px] text-slate-700 tabular-nums">
                              {a.assignedLeads}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-0.5">
                              Qual
                            </div>
                            <div className="text-[13px] text-slate-700 tabular-nums">
                              {a.qualifiedLeads}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-0.5">
                              Won
                            </div>
                            <div className="text-[13px] text-emerald-600 font-semibold tabular-nums">
                              {a.convertedLeads}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-0.5">
                              Resp
                            </div>
                            <div className="text-[13px] text-slate-700 tabular-nums">
                              {a.avgResponseMinutes > 0 ? `${a.avgResponseMinutes}m` : "—"}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {data.sourceBreakdown.length > 0 && (
                <div className="mb-2">
                  <h3 className="text-[12px] font-semibold text-slate-900 uppercase tracking-wide mb-2">
                    Lead Sources
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50">
                        <tr className="text-[11px] text-slate-500 uppercase tracking-wide">
                          <th className="text-left px-3 py-2 font-medium">Source</th>
                          <th className="text-center px-3 py-2 font-medium">Total</th>
                          <th className="text-center px-3 py-2 font-medium">Qualified</th>
                          <th className="text-center px-3 py-2 font-medium">Qual Rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.sourceBreakdown.slice(0, 10).map((s) => (
                          <tr key={s.source} className="text-[13px]">
                            <td className="px-3 py-2.5 text-slate-800 font-medium">{formatSource(s.source)}</td>
                            <td className="px-3 py-2.5 text-center text-slate-600">{s.count}</td>
                            <td className="px-3 py-2.5 text-center text-slate-600">{s.qualified}</td>
                            <td
                              className={`px-3 py-2.5 text-center font-semibold ${
                                s.qualRate >= 40
                                  ? "text-emerald-600"
                                  : s.qualRate >= 20
                                  ? "text-amber-600"
                                  : "text-slate-500"
                              }`}
                            >
                              {s.qualRate}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {data.totalLeads === 0 && (
                <div className="text-center py-10 text-slate-500 text-sm">
                  No leads in this period yet.
                </div>
              )}
            </>
          )}
        </div>
      </GlowCard>
    </motion.div>
  );
}

function KpiTile({
  label,
  value,
  hint,
  icon,
  accent = "slate",
  trend,
}: {
  label: string;
  value: number | string;
  hint?: string;
  icon?: React.ReactNode;
  accent?: "slate" | "emerald" | "blue";
  trend?: React.ReactNode;
}) {
  const valueColor =
    accent === "emerald"
      ? "text-emerald-600"
      : accent === "blue"
      ? "text-blue-600"
      : "text-slate-900";

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="flex items-center justify-between mb-1.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 uppercase tracking-wide">
          {icon}
          {label}
        </span>
        {trend}
      </div>
      <div className={`text-2xl font-semibold tracking-tight ${valueColor}`}>{value}</div>
      {hint && <div className="text-[11px] text-slate-400 mt-0.5">{hint}</div>}
    </div>
  );
}
