"use client";

import { useEffect, useState } from "react";
import { RefreshCw, Brain, Target, ShieldAlert, Users } from "lucide-react";

interface OutcomeEntry { outcomeType: string; count: number }
interface NbaAccuracyEntry { nbaAction: string; outcomeType: string; count: number }
interface OverrideEntry { humanAction: string; count: number }
interface AgentOutcomeEntry {
  agentId: string; agentName: string; totalTasks: number;
  completedTasks: number; converted: number; lost: number;
  noShows: number; avgCompletionMins: number | null;
}
interface PipelineVelocity {
  avgCreationToAssignmentMins: number;
  avgAssignmentToFirstReplyMins: number;
}

interface LearningData {
  outcomeBreakdown: OutcomeEntry[];
  nbaAccuracy: NbaAccuracyEntry[];
  overrideBreakdown: OverrideEntry[];
  agentOutcomes: AgentOutcomeEntry[];
  pipelineVelocity: PipelineVelocity;
}

function SectionCard({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-[#f0f0f0] bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2 mb-4">
        <div className="flex items-center justify-center h-7 w-7 rounded-lg bg-blue-50">
          <Icon className="h-3.5 w-3.5 text-blue-600" />
        </div>
        <h3 className="font-semibold text-[#111] text-sm">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function MiniBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
  return (
    <div className="h-2 w-full rounded-full bg-gray-100 overflow-hidden">
      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

const OUTCOME_COLORS: Record<string, string> = {
  converted: "#22c55e",
  lost: "#ef4444",
  no_show: "#f97316",
  wrong_number: "#6b7280",
  rescheduled: "#3b82f6",
  referred_out: "#8b5cf6",
};

const OVERRIDE_LABELS: Record<string, string> = {
  ai_action_vs_nba: "AI Action vs NBA",
  agent_reassignment: "Agent Reassignment",
  outcome_reported: "Outcome Override",
  bad_feedback: "Negative Feedback",
};

export function LearningLoopInsights({ dateRange }: { dateRange: string }) {
  const [data, setData] = useState<LearningData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/v2/analytics?range=${dateRange}`)
      .then((r) => r.json())
      .then((json) => {
        if (json.success) setData(json.data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [dateRange]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <RefreshCw className="h-5 w-5 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!data) return null;

  const totalOutcomes = data.outcomeBreakdown.reduce((s, e) => s + e.count, 0);
  const convertedCount = data.outcomeBreakdown.find((e) => e.outcomeType === "converted")?.count ?? 0;
  const conversionRate = totalOutcomes > 0 ? Math.round((convertedCount / totalOutcomes) * 100) : 0;

  const routeNowConverted = data.nbaAccuracy
    .filter((e) => e.nbaAction === "route_now" && e.outcomeType === "converted")
    .reduce((s, e) => s + e.count, 0);
  const routeNowTotal = data.nbaAccuracy
    .filter((e) => e.nbaAction === "route_now")
    .reduce((s, e) => s + e.count, 0);
  const routeNowAccuracy = routeNowTotal > 0 ? Math.round((routeNowConverted / routeNowTotal) * 100) : 0;

  const totalOverrides = data.overrideBreakdown.reduce((s, e) => s + e.count, 0);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <Brain className="h-4 w-4 text-blue-600" />
        <h2 className="text-base font-semibold text-[#111]">Lead Conversion Insights</h2>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#f0f0f0] bg-white p-4 shadow-sm">
          <p className="text-[10px] font-medium uppercase tracking-wider text-[#888] mb-1">Conversion Rate</p>
          <p className="text-2xl font-bold text-[#111] font-display">{conversionRate}%</p>
          <p className="text-xs text-[#999] mt-0.5">{convertedCount} of {totalOutcomes} outcomes</p>
        </div>
        <div className="rounded-2xl border border-[#f0f0f0] bg-white p-4 shadow-sm">
          <p className="text-[10px] font-medium uppercase tracking-wider text-[#888] mb-1">Route Now Accuracy</p>
          <p className="text-2xl font-bold text-[#111] font-display">{routeNowAccuracy}%</p>
          <p className="text-xs text-[#999] mt-0.5">{routeNowConverted} of {routeNowTotal} routed to converted</p>
        </div>
        <div className="rounded-2xl border border-[#f0f0f0] bg-white p-4 shadow-sm">
          <p className="text-[10px] font-medium uppercase tracking-wider text-[#888] mb-1">Time to Assignment</p>
          <p className="text-2xl font-bold text-[#111] font-display">{data.pipelineVelocity.avgCreationToAssignmentMins}m</p>
          <p className="text-xs text-[#999] mt-0.5">avg lead to agent</p>
        </div>
        <div className="rounded-2xl border border-[#f0f0f0] bg-white p-4 shadow-sm">
          <p className="text-[10px] font-medium uppercase tracking-wider text-[#888] mb-1">Time to First Reply</p>
          <p className="text-2xl font-bold text-[#111] font-display">{data.pipelineVelocity.avgAssignmentToFirstReplyMins}m</p>
          <p className="text-xs text-[#999] mt-0.5">avg assignment to agent reply</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <SectionCard title="Outcome Breakdown" icon={Target}>
          {data.outcomeBreakdown.length === 0 ? (
            <p className="text-sm text-[#888]">No outcomes reported yet.</p>
          ) : (
            <div className="space-y-3">
              {data.outcomeBreakdown.sort((a, b) => b.count - a.count).map((e) => (
                <div key={e.outcomeType}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm text-[#333] capitalize">{e.outcomeType.replace(/_/g, " ")}</span>
                    <span className="text-sm font-semibold text-[#111]">{e.count}</span>
                  </div>
                  <MiniBar value={e.count} max={totalOutcomes} color={OUTCOME_COLORS[e.outcomeType] ?? "#94a3b8"} />
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Override Activity" icon={ShieldAlert}>
          {data.overrideBreakdown.length === 0 ? (
            <p className="text-sm text-[#888]">No overrides recorded.</p>
          ) : (
            <div className="space-y-3">
              {data.overrideBreakdown.sort((a, b) => b.count - a.count).map((e) => (
                <div key={e.humanAction}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm text-[#333]">{OVERRIDE_LABELS[e.humanAction] ?? e.humanAction.replace(/_/g, " ")}</span>
                    <span className="text-sm font-semibold text-[#111]">{e.count}</span>
                  </div>
                  <MiniBar value={e.count} max={totalOverrides} color="#7c3aed" />
                </div>
              ))}
              <p className="text-xs text-[#999] mt-2">{totalOverrides} total override{totalOverrides !== 1 ? "s" : ""} this period</p>
            </div>
          )}
        </SectionCard>
      </div>

      {data.agentOutcomes.length > 0 && (
        <SectionCard title="Agent Outcome Leaderboard" icon={Users}>
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#f0f0f0]">
                  <th className="text-left py-2 px-5 text-[10px] font-medium uppercase tracking-wider text-[#888]">Agent</th>
                  <th className="text-center py-2 px-3 text-[10px] font-medium uppercase tracking-wider text-[#888]">Tasks</th>
                  <th className="text-center py-2 px-3 text-[10px] font-medium uppercase tracking-wider text-[#888]">Converted</th>
                  <th className="text-center py-2 px-3 text-[10px] font-medium uppercase tracking-wider text-[#888]">Lost</th>
                  <th className="text-center py-2 px-3 text-[10px] font-medium uppercase tracking-wider text-[#888]">No Shows</th>
                  <th className="text-center py-2 px-3 text-[10px] font-medium uppercase tracking-wider text-[#888]">Avg Time</th>
                </tr>
              </thead>
              <tbody>
                {data.agentOutcomes.map((a) => (
                  <tr key={a.agentId} className="border-b border-[#f5f5f5] last:border-0">
                    <td className="py-2.5 px-5 font-medium text-[#111]">{a.agentName ?? "Unknown"}</td>
                    <td className="py-2.5 px-3 text-center text-[#555]">{a.totalTasks}</td>
                    <td className="py-2.5 px-3 text-center">
                      <span className="text-green-600 font-semibold">{a.converted}</span>
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <span className="text-red-500">{a.lost}</span>
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <span className="text-orange-500">{a.noShows}</span>
                    </td>
                    <td className="py-2.5 px-3 text-center text-[#555]">
                      {a.avgCompletionMins != null ? `${Math.round(a.avgCompletionMins)}m` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
