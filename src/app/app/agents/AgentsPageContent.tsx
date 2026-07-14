"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/PageHeader";
import { EmptyState } from "@/components/app/EmptyState";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@/hooks/useUser";
import {
  UserCog,
  UserPlus,
  X,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  Trash2,
  TrendingUp,
  Zap,
  Clock,
  Users,
  Activity,
  Target,
  Lock,
  Loader2,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import type { Agent } from "@/lib/types";
import { cn } from "@/lib/utils";

interface PerfRow {
  agentId: string;
  name: string | null;
  email: string;
  isActive: boolean;
  capacityPerDay: number;
  routingWeight: number;
  createdAt: string;
  assignedInWindow: number;
  committedInWindow: number;
  conversionRate: number;
  avgResponseSeconds: number | null;
  closedThisMonth: number;
  lastActiveAt: string | null;
  daysSinceLastActive: number | null;
  activityScore: number;
  handoffAcceptanceRate: number | null;
  handoffsInWindow: number;
  openLoad: number;
  loadPct: number;
}

interface CapacitySnapshot {
  totalCapacity: number;
  totalLoad: number;
  capacityUtilizationPct: number;
  agentsOverloaded: number;
  agentsDark: number;
  agentsActive: number;
}

interface TeamPerfData {
  windowDays: number;
  callbackSlaMins: number;
  agents: PerfRow[];
  capacity: CapacitySnapshot;
}

interface AgentActivity {
  funnel: { assigned: number; contacted: number; committed: number; closed: number };
  events: { type: string; at: string; leadId: string; leadName: string | null; detail: string | null }[];
  openLeads: { id: string; name: string | null; status: string; lastContactAt: string | null }[];
}

const DARK_DAYS = 7;
const SLOW_RESPONSE_MULTIPLIER = 2;

interface AgentsPageContentProps {
  agents: Agent[];
  dbFetchError: boolean;
  showEmptyState: boolean;
  isDemo?: boolean;
  currentUserEmail?: string | null;
  /** Rendered inside the combined Team page: drop the page-level header and
   *  render as a stacked "Your team" section. */
  embedded?: boolean;
  /** Gates invite/remove controls. Defaults true because the standalone
   *  /app/agents route is already broker_or_above-gated in guards.ts; the
   *  Team page passes the real value through. */
  isOwner?: boolean;
}

function getInitials(name: string) {
  return name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
}

function formatTimeAgo(dateStr?: string | null): string {
  if (!dateStr) return "Never";
  const diff = Date.now() - new Date(dateStr).getTime();
  if (diff < 0) return "just now";
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return `${Math.floor(days / 7)}w ago`;
}

function formatResponseTime(seconds: number | null): string {
  if (seconds == null) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${Math.round(seconds / 3600)}h`;
}

function buildDemoPerf(agents: Agent[]): TeamPerfData {
  const rows: PerfRow[] = agents.map((a, idx) => {
    const seed = (a.id.charCodeAt(a.id.length - 1) || 7) + idx;
    const assigned = 5 + (seed % 18);
    const conv = 20 + (seed * 3) % 60;
    const committed = Math.round((assigned * conv) / 100);
    const lastDays = idx % 4 === 3 ? 9 : idx % 5;
    const lastActiveAt = a.active
      ? new Date(Date.now() - lastDays * 86400000).toISOString()
      : new Date(Date.now() - 21 * 86400000).toISOString();
    const avgResp = idx === 1 ? 3600 : idx === 2 ? 90 : 600 + (seed * 30) % 1800;
    const openLoad = Math.max(0, assigned - committed - 1 + (idx % 3));
    const capacity = 8;
    const loadPct = Math.round((openLoad / (capacity * 5)) * 100);
    const handoffsInWindow = Math.max(1, Math.round(assigned * 0.6));
    const handoffAcceptanceRate = Math.max(20, Math.min(100, 50 + (seed * 5) % 50));
    const activityScore = Math.max(
      0,
      Math.min(100, (a.active ? 35 : 5) + (idx === 1 ? 0 : 25) + Math.round(conv * 0.3))
    );
    return {
      agentId: a.id,
      name: a.name,
      email: a.email,
      isActive: a.active,
      capacityPerDay: capacity,
      routingWeight: a.routingWeight ?? 5,
      createdAt: a.createdAt ?? new Date().toISOString(),
      assignedInWindow: assigned,
      committedInWindow: committed,
      conversionRate: assigned > 0 ? Math.round((committed / assigned) * 100) : 0,
      avgResponseSeconds: avgResp,
      closedThisMonth: Math.max(0, committed - 1 + (idx % 2)),
      lastActiveAt,
      daysSinceLastActive: lastDays,
      activityScore,
      handoffAcceptanceRate,
      handoffsInWindow,
      openLoad,
      loadPct,
    };
  });
  const active = rows.filter((r) => r.isActive);
  const totalCapacity = active.reduce((s, r) => s + r.capacityPerDay * 5, 0);
  const totalLoad = active.reduce((s, r) => s + r.openLoad, 0);
  return {
    windowDays: 30,
    callbackSlaMins: 30,
    agents: rows,
    capacity: {
      totalCapacity,
      totalLoad,
      capacityUtilizationPct: totalCapacity > 0 ? Math.round((totalLoad / totalCapacity) * 100) : 0,
      agentsOverloaded: rows.filter((r) => r.loadPct > 100).length,
      agentsDark: active.filter((r) => (r.daysSinceLastActive ?? 0) >= DARK_DAYS).length,
      agentsActive: active.length,
    },
  };
}

type SortKey =
  | "name"
  | "conversionRate"
  | "avgResponseSeconds"
  | "closedThisMonth"
  | "lastActiveAt"
  | "activityScore"
  | "handoffAcceptanceRate"
  | "openLoad";

export function AgentsPageContent({
  agents,
  dbFetchError,
  showEmptyState,
  isDemo = false,
  currentUserEmail = null,
  embedded = false,
  isOwner = true,
}: AgentsPageContentProps) {
  const { isPro } = useUser();
  const [localAgents, setLocalAgents] = useState<Agent[]>(agents);
  const [perfData, setPerfData] = useState<TeamPerfData | null>(
    isDemo ? buildDemoPerf(agents) : null
  );
  const [perfLoading, setPerfLoading] = useState(!isDemo);
  const [perfError, setPerfError] = useState(false);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("activityScore");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [drawerAgentId, setDrawerAgentId] = useState<string | null>(null);
  const [seatUsage, setSeatUsage] = useState<{
    used: number;
    paidSeatLimit: number;
    remaining: number;
    isOverLimit: boolean;
    canAddAgent: boolean;
    perAdditionalSeatFee: number;
  } | null>(null);

  const fetchSeats = useCallback(async () => {
    if (isDemo) return;
    try {
      const res = await fetch("/api/v2/seats", { credentials: "include" });
      const json = await res.json();
      if (res.ok && json.success) setSeatUsage(json.data);
    } catch {}
  }, [isDemo]);

  useEffect(() => {
    fetchSeats();
  }, [fetchSeats]);

  useEffect(() => {
    setLocalAgents(agents);
    if (isDemo) setPerfData(buildDemoPerf(agents));
  }, [agents, isDemo]);

  const fetchPerf = useCallback(async () => {
    if (isDemo) return;
    try {
      const res = await fetch("/api/v2/agents/team-performance?days=30", {
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Failed");
      setPerfData(json.data as TeamPerfData);
      setPerfError(false);
    } catch (err) {
      console.error("[agents perf]", err);
      setPerfError(true);
    } finally {
      setPerfLoading(false);
    }
  }, [isDemo]);

  useEffect(() => {
    if (isDemo) return;
    fetchPerf();
  }, [fetchPerf, isDemo]);

  const teamStats = useMemo(() => {
    const total = localAgents.length;
    const active = localAgents.filter((a) => a.active).length;
    return { total, active };
  }, [localAgents]);

  const perfMap = useMemo(() => {
    const map = new Map<string, PerfRow>();
    if (perfData) for (const row of perfData.agents) map.set(row.agentId, row);
    return map;
  }, [perfData]);

  const merged = useMemo(() => {
    return localAgents.map((a) => ({ agent: a, perf: perfMap.get(a.id) ?? null }));
  }, [localAgents, perfMap]);

  const filteredSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const items = q
      ? merged.filter(
          (m) =>
            m.agent.name.toLowerCase().includes(q) ||
            m.agent.email.toLowerCase().includes(q)
        )
      : merged;
    const sorted = [...items].sort((a, b) => {
      const dir = sortDir === "asc" ? 1 : -1;
      const aP = a.perf;
      const bP = b.perf;
      switch (sortKey) {
        case "name":
          return a.agent.name.localeCompare(b.agent.name) * dir;
        case "conversionRate":
          return ((aP?.conversionRate ?? -1) - (bP?.conversionRate ?? -1)) * dir;
        case "avgResponseSeconds":
          return ((aP?.avgResponseSeconds ?? Number.MAX_SAFE_INTEGER) -
            (bP?.avgResponseSeconds ?? Number.MAX_SAFE_INTEGER)) * dir;
        case "closedThisMonth":
          return ((aP?.closedThisMonth ?? 0) - (bP?.closedThisMonth ?? 0)) * dir;
        case "lastActiveAt":
          return (
            ((aP?.lastActiveAt ? new Date(aP.lastActiveAt).getTime() : 0) -
              (bP?.lastActiveAt ? new Date(bP.lastActiveAt).getTime() : 0)) *
            dir
          );
        case "activityScore":
          return ((aP?.activityScore ?? 0) - (bP?.activityScore ?? 0)) * dir;
        case "handoffAcceptanceRate":
          return ((aP?.handoffAcceptanceRate ?? -1) - (bP?.handoffAcceptanceRate ?? -1)) * dir;
        case "openLoad":
          return ((aP?.openLoad ?? 0) - (bP?.openLoad ?? 0)) * dir;
      }
      return 0;
    });
    return sorted;
  }, [merged, sortKey, sortDir, search]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "name" || key === "avgResponseSeconds" ? "asc" : "desc");
    }
  }

  async function handleAvailabilityChange(agentId: string, active: boolean) {
    setLocalAgents((p) => p.map((a) => (a.id === agentId ? { ...a, active } : a)));
    try {
      const res = await fetch(`/api/v2/agents/${agentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: active }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setLocalAgents((p) => p.map((a) => (a.id === agentId ? { ...a, active: !active } : a)));
        toast.error(data.error?.message ?? "Failed to update availability");
        return;
      }
      if (Array.isArray(data.warnings)) {
        for (const w of data.warnings) {
          toast.warning(w as string, { duration: 8000 });
        }
      }
      fetchPerf();
    } catch {
      setLocalAgents((p) => p.map((a) => (a.id === agentId ? { ...a, active: !active } : a)));
      toast.error("Failed to update availability");
    }
  }

  if (showEmptyState) {
    return (
      <div className="space-y-8">
        {embedded ? (
          <div>
            <h2 className="text-base font-semibold text-foreground">Your team</h2>
            <p className="text-[13px] text-muted-foreground mt-0.5">Make sure your agents are ready to receive leads.</p>
          </div>
        ) : (
          <PageHeader title="Your team" subtitle="Make sure your agents are ready to receive leads." />
        )}
        <EmptyState
          icon={UserCog}
          title={isOwner ? "Invite your first agent" : "No agents yet"}
          description={
            isOwner
              ? "Add team members who will receive and work qualified leads. Once invited, they'll be able to log in and start handling conversations."
              : "Your broker hasn't added any agents yet."
          }
          action={isOwner ? { label: "Invite Agent", onClick: () => setInviteOpen(true) } : undefined}
        />
        {isOwner && inviteOpen && (
          <InviteAgentModal
            seatUsage={seatUsage}
            onClose={() => setInviteOpen(false)}
            onSuccess={(agent: Agent) => {
              setLocalAgents((p) => [...p, agent]);
              setInviteOpen(false);
              fetchPerf();
              fetchSeats();
            }}
          />
        )}
      </div>
    );
  }

  const slaSeconds = (perfData?.callbackSlaMins ?? 30) * 60;
  const drawerAgent =
    drawerAgentId
      ? merged.find((m) => m.agent.id === drawerAgentId)
      : null;
  const currentEmail = currentUserEmail?.trim().toLowerCase() ?? null;

  const agentsSubtitle = seatUsage
    ? `${teamStats.total} agent${teamStats.total !== 1 ? "s" : ""} · ${teamStats.active} active · ${seatUsage.used}/${seatUsage.paidSeatLimit} paid seats used${seatUsage.remaining > 0 ? ` · ${seatUsage.remaining} remaining` : ""}`
    : `${teamStats.total} agent${teamStats.total !== 1 ? "s" : ""} · ${teamStats.active} active`;
  const inviteButton = isOwner ? (
    <Button
      onClick={() => setInviteOpen(true)}
      className="bg-[#111111] hover:opacity-90 font-sans gap-2"
    >
      <UserPlus className="h-4 w-4" />
      Invite Agent
    </Button>
  ) : null;

  return (
    <div className="space-y-6 sm:space-y-8">
      {embedded ? (
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">Your team</h2>
            <p className="text-[13px] text-muted-foreground mt-0.5">{agentsSubtitle}</p>
          </div>
          {inviteButton}
        </div>
      ) : (
        <PageHeader
          title="Agents"
          subtitle={agentsSubtitle}
          right={inviteButton ?? undefined}
        />
      )}

      {seatUsage && !seatUsage.canAddAgent && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 font-sans flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="h-4 w-4 text-amber-600 shrink-0" />
            <span className="truncate">
              {seatUsage.isOverLimit
                ? `You're using ${seatUsage.used} agent seats but only paying for ${seatUsage.paidSeatLimit}. Existing agents stay active — upgrade to add more.`
                : `All ${seatUsage.paidSeatLimit} paid agent seats are in use. Upgrade your plan to invite more agents ($${seatUsage.perAdditionalSeatFee}/mo each).`}
            </span>
          </div>
          <a
            href="/app/billing"
            className="shrink-0 text-xs font-semibold bg-[#111] text-white px-3 py-1.5 rounded-lg hover:opacity-90 transition"
          >
            Manage seats
          </a>
        </div>
      )}

      {dbFetchError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 font-sans">
          Failed to load agents. Please try refreshing the page.
        </div>
      )}

      {!isPro && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 font-sans flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-amber-600 shrink-0" />
            <span>Upgrade to Pro to unlock per-agent capacity controls and advanced routing.</span>
          </div>
          <a
            href="/app/billing"
            className="shrink-0 text-xs font-semibold bg-[#111] text-white px-3 py-1.5 rounded-lg hover:opacity-90 transition"
          >
            Upgrade
          </a>
        </div>
      )}

      <CapacityCard
        loading={perfLoading}
        data={perfData?.capacity ?? null}
        windowDays={perfData?.windowDays ?? 30}
        agents={perfData?.agents ?? []}
        onSelectAgent={(id) => setDrawerAgentId(id)}
      />

      <div className="rounded-2xl border border-border bg-white overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
          <div className="relative flex-1 max-w-xs">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search agents…"
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-border focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
            />
          </div>
          <div className="text-[11px] text-muted-foreground font-sans hidden sm:block">
            Last {perfData?.windowDays ?? 30} days
          </div>
        </div>
        {/* Mobile card list */}
        <div className="md:hidden divide-y divide-border">
          {perfLoading ? (
            [...Array(3)].map((_, i) => (
              <div key={i} className="p-4">
                <Skeleton className="h-24 w-full" />
              </div>
            ))
          ) : filteredSorted.length === 0 ? (
            <div className="px-4 py-8 text-center text-muted-foreground text-xs font-sans">
              No agents match your search.
            </div>
          ) : (
            filteredSorted.map(({ agent, perf }) => (
              <AgentMobileCard
                key={agent.id}
                agent={agent}
                perf={perf}
                slaSeconds={slaSeconds}
                isCurrentUser={!!currentEmail && agent.email.toLowerCase() === currentEmail}
                onOpen={() => setDrawerAgentId(agent.id)}
                onAvailabilityChange={handleAvailabilityChange}
              />
            ))
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm font-sans">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                <SortHeader label="Agent" k="name" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
                <th className="text-center px-3 py-3">Active</th>
                <SortHeader label="Conv. Rate" k="conversionRate" align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} hideOn="sm" />
                <SortHeader label="Avg Response" k="avgResponseSeconds" align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} hideOn="md" />
                <SortHeader label="Closed (mo)" k="closedThisMonth" align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} hideOn="md" />
                <SortHeader label="Last Active" k="lastActiveAt" align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} hideOn="lg" />
                <SortHeader label="Activity" k="activityScore" align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
                <SortHeader label="Handoff Accept" k="handoffAcceptanceRate" align="right" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} hideOn="lg" />
              </tr>
            </thead>
            <tbody>
              {perfLoading
                ? [...Array(3)].map((_, i) => (
                    <tr key={i} className="border-b border-border">
                      <td colSpan={8} className="px-3 py-3">
                        <Skeleton className="h-10 w-full" />
                      </td>
                    </tr>
                  ))
                : filteredSorted.map(({ agent, perf }) => (
                    <AgentRow
                      key={agent.id}
                      agent={agent}
                      perf={perf}
                      slaSeconds={slaSeconds}
                      isCurrentUser={!!currentEmail && agent.email.toLowerCase() === currentEmail}
                      onOpen={() => setDrawerAgentId(agent.id)}
                      onAvailabilityChange={handleAvailabilityChange}
                    />
                  ))}
              {!perfLoading && filteredSorted.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-muted-foreground text-xs">
                    No agents match your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {perfError && (
          <div className="px-4 py-2 border-t border-border bg-amber-50 text-xs text-amber-700">
            Couldn&apos;t load latest performance data — values may be stale.
          </div>
        )}
      </div>

      <AnimatePresence>
        {inviteOpen && (
          <InviteAgentModal
            seatUsage={seatUsage}
            onClose={() => setInviteOpen(false)}
            onSuccess={(a) => {
              setLocalAgents((prev) => [...prev, a]);
              setInviteOpen(false);
              fetchPerf();
              fetchSeats();
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {drawerAgent && (
          <AgentDrawer
            key={drawerAgent.agent.id}
            agent={drawerAgent.agent}
            perf={drawerAgent.perf}
            allAgents={localAgents}
            isDemo={isDemo}
            onClose={() => setDrawerAgentId(null)}
            onChanged={() => {
              fetchPerf();
            }}
            onRemoved={(id) => {
              setLocalAgents((prev) => prev.filter((a) => a.id !== id));
              setDrawerAgentId(null);
              fetchPerf();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function SortHeader({
  label,
  k,
  sortKey,
  sortDir,
  onClick,
  align = "left",
  hideOn,
}: {
  label: string;
  k: SortKey;
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  onClick: (k: SortKey) => void;
  align?: "left" | "right" | "center";
  hideOn?: "sm" | "md" | "lg";
}) {
  const Icon = sortKey === k ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  const hideClass = hideOn === "sm" ? "hidden sm:table-cell" : hideOn === "md" ? "hidden md:table-cell" : hideOn === "lg" ? "hidden lg:table-cell" : "";
  const alignClass = align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left";
  return (
    <th className={cn("px-3 py-3", alignClass, hideClass)}>
      <button
        type="button"
        onClick={() => onClick(k)}
        className={cn(
          "inline-flex items-center gap-1 hover:text-muted-foreground transition-colors",
          align === "right" && "ml-auto",
          sortKey === k && "text-muted-foreground"
        )}
      >
        {label}
        <Icon className="h-3 w-3" />
      </button>
    </th>
  );
}

function AgentRow({
  agent,
  perf,
  slaSeconds,
  isCurrentUser,
  onOpen,
  onAvailabilityChange,
}: {
  agent: Agent;
  perf: PerfRow | null;
  slaSeconds: number;
  isCurrentUser: boolean;
  onOpen: () => void;
  onAvailabilityChange: (id: string, active: boolean) => void;
}) {
  const initials = getInitials(agent.name);

  const isDark = (perf?.daysSinceLastActive ?? 0) >= DARK_DAYS && agent.active;
  const isSlow =
    perf?.avgResponseSeconds != null && perf.avgResponseSeconds > slaSeconds * SLOW_RESPONSE_MULTIPLIER;
  const isTop = (perf?.activityScore ?? 0) >= 70 && (perf?.conversionRate ?? 0) >= 30;

  const conversionColor =
    perf == null
      ? "text-muted-foreground/70"
      : perf.conversionRate >= 30
        ? "text-emerald-600"
        : perf.conversionRate >= 15
          ? "text-foreground"
          : "text-amber-600";

  const responseColor = isSlow ? "text-amber-600" : perf?.avgResponseSeconds != null && perf.avgResponseSeconds <= slaSeconds ? "text-emerald-600" : "text-foreground";
  const lastActiveColor = isDark ? "text-red-600" : "text-muted-foreground";
  const activityColor =
    (perf?.activityScore ?? 0) >= 70
      ? "text-emerald-600"
      : (perf?.activityScore ?? 0) >= 40
        ? "text-foreground"
        : "text-amber-600";

  return (
    <tr
      onClick={onOpen}
      className={cn(
        "border-b border-border last:border-b-0 cursor-pointer transition-colors hover:bg-muted/60",
        isDark && "bg-red-50/30",
        isTop && !isDark && "bg-emerald-50/20"
      )}
    >
      <td className="px-3 py-3">
        <div className="flex items-center gap-3">
          <div className="relative h-9 w-9 flex-shrink-0">
            <div
              className="h-9 w-9 rounded-full flex items-center justify-center font-sans font-semibold text-xs bg-slate-100 text-slate-600"
            >
              {initials}
            </div>
            <span
              className={cn(
                "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white",
                agent.active ? "bg-emerald-500" : "bg-gray-300"
              )}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="font-medium text-foreground truncate">{agent.name}</p>
              {isTop && (
                <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                  Top
                </span>
              )}
              {isDark && (
                <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider text-red-700 bg-red-100 px-1.5 py-0.5 rounded">
                  Inactive {DARK_DAYS}d+
                </span>
              )}
              {isCurrentUser && (
                <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">
                  You
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground truncate">{agent.email}</p>
            {!agent.phone?.trim() && (
              <p
                className="text-[11px] text-amber-700 truncate mt-0.5"
                title="This agent has no phone number on file. They will not receive SMS notifications until you add one."
              >
                No phone — SMS off
              </p>
            )}
          </div>
        </div>
      </td>
      <td className="px-3 py-3 text-center" onClick={(e) => e.stopPropagation()}>
        <Switch
          checked={agent.active}
          disabled={isCurrentUser}
          onCheckedChange={(checked) => onAvailabilityChange(agent.id, checked)}
          aria-label={isCurrentUser ? "Your own routing status is managed from account settings" : `Toggle availability for ${agent.name}`}
        />
        {isCurrentUser && (
          <p className="mt-1 text-[10px] font-medium text-muted-foreground">Self</p>
        )}
      </td>
      <td className={cn("px-3 py-3 text-right hidden sm:table-cell font-semibold", conversionColor)}>
        {perf ? `${perf.conversionRate}%` : "—"}
        {perf && (
          <div className="text-[10px] font-normal text-muted-foreground">
            {perf.committedInWindow}/{perf.assignedInWindow}
          </div>
        )}
      </td>
      <td className={cn("px-3 py-3 text-right hidden md:table-cell font-medium", responseColor)}>
        {formatResponseTime(perf?.avgResponseSeconds ?? null)}
      </td>
      <td className="px-3 py-3 text-right hidden md:table-cell font-semibold text-foreground">
        {perf?.closedThisMonth ?? 0}
      </td>
      <td className={cn("px-3 py-3 text-right hidden lg:table-cell text-xs", lastActiveColor)}>
        {formatTimeAgo(perf?.lastActiveAt ?? null)}
      </td>
      <td className="px-3 py-3 text-right">
        <div className="inline-flex items-center justify-end gap-2">
          <span className={cn("text-sm font-semibold", activityColor)}>
            {perf?.activityScore ?? 0}
          </span>
          <div className="hidden sm:block w-12 h-1.5 rounded-full bg-muted overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full",
                (perf?.activityScore ?? 0) >= 70
                  ? "bg-emerald-500"
                  : (perf?.activityScore ?? 0) >= 40
                    ? "bg-blue-500"
                    : "bg-amber-500"
              )}
              style={{ width: `${perf?.activityScore ?? 0}%` }}
            />
          </div>
        </div>
      </td>
      <td className="px-3 py-3 text-right hidden lg:table-cell">
        {perf?.handoffAcceptanceRate == null ? (
          <span className="text-xs text-muted-foreground/70">—</span>
        ) : (
          <span
            className={cn(
              "text-sm font-semibold",
              perf.handoffAcceptanceRate >= 80
                ? "text-emerald-600"
                : perf.handoffAcceptanceRate >= 50
                  ? "text-foreground"
                  : "text-amber-600"
            )}
          >
            {perf.handoffAcceptanceRate}%
          </span>
        )}
      </td>
    </tr>
  );
}

function AgentMobileCard({
  agent,
  perf,
  slaSeconds,
  isCurrentUser,
  onOpen,
  onAvailabilityChange,
}: {
  agent: Agent;
  perf: PerfRow | null;
  slaSeconds: number;
  isCurrentUser: boolean;
  onOpen: () => void;
  onAvailabilityChange: (id: string, active: boolean) => void;
}) {
  const initials = getInitials(agent.name);

  const isDark = (perf?.daysSinceLastActive ?? 0) >= DARK_DAYS && agent.active;
  const isSlow =
    perf?.avgResponseSeconds != null &&
    perf.avgResponseSeconds > slaSeconds * SLOW_RESPONSE_MULTIPLIER;
  const isTop = (perf?.activityScore ?? 0) >= 70 && (perf?.conversionRate ?? 0) >= 30;

  const conversionTone =
    perf == null
      ? "text-muted-foreground"
      : perf.conversionRate >= 30
        ? "text-emerald-700"
        : perf.conversionRate >= 15
          ? "text-foreground"
          : "text-amber-700";
  const responseTone = isSlow
    ? "text-amber-700"
    : perf?.avgResponseSeconds != null && perf.avgResponseSeconds <= slaSeconds
      ? "text-emerald-700"
      : "text-foreground";
  const activityTone =
    (perf?.activityScore ?? 0) >= 70
      ? "text-emerald-700"
      : (perf?.activityScore ?? 0) >= 40
        ? "text-foreground"
        : "text-amber-700";
  const loadPct = perf?.loadPct ?? 0;
  const loadTone =
    loadPct > 100 ? "text-red-700" : loadPct >= 80 ? "text-amber-700" : "text-foreground";

  return (
    <div
      className={cn(
        "p-4 font-sans",
        isDark && "bg-red-50/30",
        isTop && !isDark && "bg-emerald-50/20"
      )}
    >
      <div className="flex items-start gap-3">
        <div className="relative h-10 w-10 flex-shrink-0">
          <div
            className="h-10 w-10 rounded-full flex items-center justify-center font-sans font-semibold text-xs bg-slate-100 text-slate-600"
          >
            {initials}
          </div>
          <span
            className={cn(
              "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white",
              agent.active ? "bg-emerald-500" : "bg-gray-300"
            )}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p className="font-semibold text-foreground text-sm truncate">{agent.name}</p>
            {isTop && (
              <span className="inline-flex items-center text-[9px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                Top
              </span>
            )}
            {isDark && (
              <span className="inline-flex items-center text-[9px] font-bold uppercase tracking-wider text-red-700 bg-red-100 px-1.5 py-0.5 rounded">
                Inactive {DARK_DAYS}d+
              </span>
            )}
            {isCurrentUser && (
              <span className="inline-flex items-center text-[9px] font-bold uppercase tracking-wider text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">
                You
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground truncate">{agent.email}</p>
          {!agent.phone?.trim() && (
            <p className="text-[11px] text-amber-700 truncate mt-0.5">No phone — SMS off</p>
          )}
        </div>
        <div className="flex-shrink-0 flex flex-col items-end gap-1">
          <Switch
            checked={agent.active}
            disabled={isCurrentUser}
            onCheckedChange={(checked) => onAvailabilityChange(agent.id, checked)}
            aria-label={isCurrentUser ? "Your own routing status is managed from account settings" : `Toggle availability for ${agent.name}`}
          />
          <span className="text-[10px] text-muted-foreground">{isCurrentUser ? "Self" : agent.active ? "Active" : "Off"}</span>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <KpiChip
          label="Conv"
          value={perf ? `${perf.conversionRate}%` : "—"}
          sub={perf ? `${perf.committedInWindow}/${perf.assignedInWindow}` : null}
          tone={conversionTone}
        />
        <KpiChip
          label="Avg resp"
          value={formatResponseTime(perf?.avgResponseSeconds ?? null)}
          tone={responseTone}
        />
        <KpiChip
          label="Closed"
          value={String(perf?.closedThisMonth ?? 0)}
          tone="text-foreground"
        />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <KpiChip
          label="Activity"
          value={String(perf?.activityScore ?? 0)}
          tone={activityTone}
        />
        <KpiChip
          label="Load"
          value={perf ? `${perf.openLoad}/${perf.capacityPerDay * 5}` : "—"}
          sub={perf ? `${loadPct}%` : null}
          tone={loadTone}
        />
        <KpiChip
          label="Handoff"
          value={
            perf?.handoffAcceptanceRate == null ? "—" : `${perf.handoffAcceptanceRate}%`
          }
          tone="text-foreground"
        />
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-[11px] text-muted-foreground truncate">
          Last active {formatTimeAgo(perf?.lastActiveAt ?? null)}
        </p>
        <button
          type="button"
          onClick={onOpen}
          className="shrink-0 text-xs font-semibold text-foreground bg-muted/40 border border-border hover:bg-muted transition rounded-lg px-3 py-1.5"
        >
          View
        </button>
      </div>
    </div>
  );
}

function KpiChip({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string | null;
  tone: string;
}) {
  return (
    <div className="rounded-lg bg-muted/40 border border-border px-2.5 py-2 min-w-0">
      <p className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold truncate">
        {label}
      </p>
      <p className={cn("text-sm font-semibold font-sans truncate", tone)}>{value}</p>
      {sub && <p className="text-[10px] text-muted-foreground truncate">{sub}</p>}
    </div>
  );
}

function CapacityCard({
  loading,
  data,
  windowDays,
  agents,
  onSelectAgent,
}: {
  loading: boolean;
  data: CapacitySnapshot | null;
  windowDays: number;
  agents: PerfRow[];
  onSelectAgent: (id: string) => void;
}) {
  if (loading) {
    return <Skeleton className="h-32 rounded-2xl" />;
  }
  if (!data) return null;

  const overloadedAgents = agents.filter((a) => a.loadPct > 100);
  const utilColor =
    data.capacityUtilizationPct >= 100
      ? "text-red-600"
      : data.capacityUtilizationPct >= 80
        ? "text-amber-600"
        : "text-emerald-600";

  return (
    <div className="rounded-2xl border border-border bg-white p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-lg bg-blue-50 flex items-center justify-center">
            <Activity className="h-4 w-4 text-blue-600" />
          </div>
          <div>
            <h3 className="font-semibold text-foreground text-sm">
              Team Capacity vs Load
            </h3>
            <p className="text-[11px] text-muted-foreground">Open assigned leads vs ~5-day capacity (last {windowDays}d window)</p>
          </div>
        </div>
        <div className={cn("text-2xl font-bold", utilColor)}>
          {data.capacityUtilizationPct}%
        </div>
      </div>

      <div className="h-2 rounded-full bg-muted overflow-hidden mb-4">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            data.capacityUtilizationPct >= 100
              ? "bg-red-500"
              : data.capacityUtilizationPct >= 80
                ? "bg-amber-500"
                : "bg-emerald-500"
          )}
          style={{ width: `${Math.min(100, data.capacityUtilizationPct)}%` }}
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <CapacityStat icon={Users} label="Active agents" value={String(data.agentsActive)} />
        <CapacityStat icon={Zap} label="Total load" value={`${data.totalLoad} / ${data.totalCapacity}`} />
        <CapacityStat
          icon={AlertTriangle}
          label="Overloaded"
          value={String(data.agentsOverloaded)}
          tone={data.agentsOverloaded > 0 ? "warn" : "neutral"}
        />
        <CapacityStat
          icon={Clock}
          label={`Inactive ${DARK_DAYS}d+`}
          value={String(data.agentsDark)}
          tone={data.agentsDark > 0 ? "danger" : "neutral"}
        />
      </div>

      {overloadedAgents.length > 0 && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle className="h-4 w-4 text-red-600" />
            <p className="text-xs font-semibold text-red-700">
              {overloadedAgents.length} agent{overloadedAgents.length === 1 ? "" : "s"} over 100% load
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {overloadedAgents.map((a) => (
              <button
                key={a.agentId}
                onClick={() => onSelectAgent(a.agentId)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-red-200 text-xs font-medium text-red-700 hover:border-red-300 transition"
              >
                {a.name ?? a.email}
                <span className="text-[10px] text-red-500">{a.loadPct}%</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CapacityStat({
  icon: Icon,
  label,
  value,
  tone = "neutral",
}: {
  icon: typeof Users;
  label: string;
  value: string;
  tone?: "neutral" | "warn" | "danger";
}) {
  const toneClass =
    tone === "danger" ? "text-red-600" : tone === "warn" ? "text-amber-600" : "text-foreground";
  return (
    <div className="rounded-xl bg-muted/40 border border-border p-3">
      <div className="flex items-center gap-1.5 mb-1">
        <Icon className="h-3 w-3 text-muted-foreground" />
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">{label}</p>
      </div>
      <p className={cn("text-lg font-bold", toneClass)}>{value}</p>
    </div>
  );
}

function AgentDrawer({
  agent,
  perf,
  allAgents,
  isDemo,
  onClose,
  onChanged,
  onRemoved,
}: {
  agent: Agent;
  perf: PerfRow | null;
  allAgents: Agent[];
  isDemo: boolean;
  onClose: () => void;
  onChanged: () => void;
  onRemoved: (id: string) => void;
}) {
  const [activity, setActivity] = useState<AgentActivity | null>(null);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState(false);
  const [reassigning, setReassigning] = useState(false);
  const [reassignTarget, setReassignTarget] = useState<string>("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [capacityInput, setCapacityInput] = useState<string>(String(agent.capacityPerDay ?? 8));
  const [savingCapacity, setSavingCapacity] = useState(false);

  const initials = getInitials(agent.name);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setActivityLoading(true);
      setActivityError(false);
      if (isDemo) {
        const events: AgentActivity["events"] = (perf?.lastActiveAt
          ? [
              {
                type: "agent_message",
                at: perf.lastActiveAt,
                leadId: "demo-1",
                leadName: "Demo Lead",
                detail: "Hi! Following up on your interest…",
              },
            ]
          : []
        );
        setActivity({
          funnel: {
            assigned: perf?.assignedInWindow ?? 0,
            contacted: Math.round((perf?.assignedInWindow ?? 0) * 0.8),
            committed: perf?.committedInWindow ?? 0,
            closed: perf?.closedThisMonth ?? 0,
          },
          events,
          openLeads: [],
        });
        setActivityLoading(false);
        return;
      }
      try {
        const res = await fetch(`/api/v2/agents/${agent.id}/activity?days=30`, {
          credentials: "include",
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error("Failed");
        if (!cancelled) setActivity(json.data as AgentActivity);
      } catch {
        if (!cancelled) setActivityError(true);
      } finally {
        if (!cancelled) setActivityLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [agent.id, isDemo, perf]);

  async function handleReassign() {
    if (reassigning) return;
    if (isDemo) {
      toast.info("Reassignment is disabled in demo mode");
      return;
    }
    setReassigning(true);
    try {
      const res = await fetch(`/api/v2/agents/${agent.id}/reassign-open`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ toAgentId: reassignTarget || null }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message ?? "Failed to reassign");
        return;
      }
      const count = json.data?.reassigned ?? 0;
      toast.success(
        count === 0
          ? "No open leads to reassign"
          : `Reassigned ${count} lead${count === 1 ? "" : "s"}`
      );
      onChanged();
    } catch {
      toast.error("Failed to reassign");
    } finally {
      setReassigning(false);
    }
  }

  async function handleSaveCapacity() {
    if (savingCapacity) return;
    const n = parseInt(capacityInput, 10);
    if (!Number.isInteger(n) || n < 1 || n > 100) {
      toast.error("Capacity must be between 1 and 100");
      return;
    }
    if (n === (agent.capacityPerDay ?? 8)) return;
    setSavingCapacity(true);
    try {
      const res = await fetch(`/api/v2/agents/${agent.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ capacityPerDay: n }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(json?.error?.message ?? json?.error ?? "Failed to update capacity");
        return;
      }
      toast.success(`Capacity updated to ${n}/day`);
      onChanged();
    } catch {
      toast.error("Failed to update capacity");
    } finally {
      setSavingCapacity(false);
    }
  }

  async function handleRemove() {
    if (removing) return;
    setRemoving(true);
    try {
      const res = await fetch(`/api/v2/agents/${agent.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.error ?? "Failed to remove agent");
        return;
      }
      toast.success(`${agent.name} has been removed`);
      onRemoved(agent.id);
    } catch {
      toast.error("Failed to remove agent");
    } finally {
      setRemoving(false);
      setConfirmRemove(false);
    }
  }

  const otherActiveAgents = allAgents.filter(
    (a) => a.id !== agent.id && a.active
  );

  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <motion.div
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", damping: 30, stiffness: 300 }}
        className="fixed right-0 top-0 z-50 h-full w-full max-w-lg bg-white shadow-2xl border-l border-border flex flex-col"
      >
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="h-10 w-10 rounded-full flex items-center justify-center font-semibold text-sm bg-slate-100 text-slate-600 flex-shrink-0"
            >
              {initials}
            </div>
            <div className="min-w-0">
              <h2 className="font-semibold text-base text-foreground truncate">
                {agent.name}
              </h2>
              <p className="text-xs text-muted-foreground truncate">{agent.email}</p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close" className="rounded-xl">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* One card, divided cells — not four separate boxes. */}
          <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-white divide-x divide-y divide-border">
            <DrawerStat label="Conversion" value={`${perf?.conversionRate ?? 0}%`} icon={TrendingUp} />
            <DrawerStat label="Avg Response" value={formatResponseTime(perf?.avgResponseSeconds ?? null)} icon={Clock} />
            <DrawerStat label="Activity Score" value={String(perf?.activityScore ?? 0)} icon={Zap} />
            <DrawerStat label="Open Load" value={`${perf?.openLoad ?? 0} (${perf?.loadPct ?? 0}%)`} icon={Users} />
          </div>

          <div className="rounded-xl border border-border bg-muted/40 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Target className="h-4 w-4 text-muted-foreground" />
              <h4 className="font-semibold text-foreground text-sm">Funnel · last 30d</h4>
            </div>
            {activityLoading ? (
              <Skeleton className="h-20 w-full" />
            ) : activityError ? (
              <p className="text-xs text-amber-700">Couldn&apos;t load funnel.</p>
            ) : (
              <div className="space-y-2.5">
                <FunnelStep label="Assigned" value={activity?.funnel.assigned ?? 0} max={activity?.funnel.assigned ?? 0} />
                <FunnelStep label="Contacted" value={activity?.funnel.contacted ?? 0} max={activity?.funnel.assigned ?? 0} />
                <FunnelStep label="Next step scheduled" value={activity?.funnel.committed ?? 0} max={activity?.funnel.assigned ?? 0} />
                <FunnelStep label="Closed" value={activity?.funnel.closed ?? 0} max={activity?.funnel.assigned ?? 0} />
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border bg-muted/40 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Activity className="h-4 w-4 text-muted-foreground" />
              <h4 className="font-semibold text-foreground text-sm">Recent Activity</h4>
            </div>
            {activityLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : (activity?.events.length ?? 0) === 0 ? (
              <p className="text-xs text-muted-foreground">No recent activity in the last 30 days.</p>
            ) : (
              <ul className="divide-y divide-border">
                {activity!.events.map((e, i) => (
                  <li key={i} className="py-2 flex items-start gap-2 text-xs">
                    <span className="mt-0.5 h-1.5 w-1.5 rounded-full bg-muted-foreground/40 flex-shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-foreground">
                        <span className="font-medium">{eventLabel(e.type)}</span>
                        {e.leadName && <span className="text-muted-foreground"> · {e.leadName}</span>}
                      </p>
                      {e.detail && <p className="text-muted-foreground truncate">{e.detail}</p>}
                    </div>
                    <span className="text-[10px] text-muted-foreground shrink-0">{formatTimeAgo(e.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-border bg-white p-4">
            <div className="flex items-center gap-2 mb-3">
              <Target className="h-4 w-4 text-muted-foreground" />
              <h4 className="font-semibold text-foreground text-sm">Daily capacity</h4>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              Maximum new leads {agent.name} can be assigned per day. Lower values reduce overload risk.
            </p>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                max={100}
                value={capacityInput}
                onChange={(e) => setCapacityInput(e.target.value)}
                disabled={isDemo}
                className="flex-1 rounded-lg border border-border bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#111]/10 focus:border-[#111] disabled:opacity-50"
              />
              <Button
                onClick={handleSaveCapacity}
                disabled={
                  savingCapacity ||
                  isDemo ||
                  parseInt(capacityInput, 10) === (agent.capacityPerDay ?? 8) ||
                  !Number.isInteger(parseInt(capacityInput, 10))
                }
                className="bg-[#111] hover:opacity-90 text-white rounded-lg text-xs px-4"
              >
                {savingCapacity ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
              </Button>
            </div>
            {isDemo && <p className="text-[10px] text-muted-foreground mt-2">Capacity edits are disabled in demo mode</p>}
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
            <div className="flex items-center gap-2 mb-3">
              <UserCog className="h-4 w-4 text-blue-600" />
              <h4 className="font-semibold text-foreground text-sm">Reassign open leads</h4>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              {perf?.openLoad ?? 0} open lead{(perf?.openLoad ?? 0) === 1 ? "" : "s"} currently assigned to {agent.name}.
            </p>
            <div className="space-y-2">
              <select
                value={reassignTarget}
                onChange={(e) => setReassignTarget(e.target.value)}
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
              >
                <option value="">Send back to team queue (unassign)</option>
                {otherActiveAgents.map((a) => (
                  <option key={a.id} value={a.id}>
                    Reassign to {a.name}
                  </option>
                ))}
              </select>
              <Button
                onClick={handleReassign}
                disabled={reassigning || (perf?.openLoad ?? 0) === 0}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm"
              >
                {reassigning ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Reassigning…
                  </>
                ) : (
                  <>Reassign {perf?.openLoad ?? 0} open lead{(perf?.openLoad ?? 0) === 1 ? "" : "s"}</>
                )}
              </Button>
            </div>
          </div>

          <div className="pt-2 border-t border-border">
            {!confirmRemove ? (
              <button
                type="button"
                onClick={() => setConfirmRemove(true)}
                className="flex items-center gap-2 text-sm text-red-500 hover:text-red-600 font-sans transition-colors"
              >
                <Trash2 className="h-4 w-4" />
                Remove agent
              </button>
            ) : (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-red-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-red-700">Remove {agent.name}?</p>
                    <p className="text-xs text-red-600/70 mt-1">
                      This deactivates the agent and unassigns all their leads.
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmRemove(false)}
                    className="flex-1 rounded-lg font-sans text-xs"
                    disabled={removing}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleRemove}
                    disabled={removing}
                    className="flex-1 rounded-lg font-sans text-xs bg-red-600 hover:bg-red-700 text-white"
                  >
                    {removing ? "Removing…" : "Yes, remove"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </>
  );
}

function eventLabel(type: string): string {
  switch (type) {
    case "agent_message":
      return "Sent message";
    case "lead_assigned":
      return "Lead assigned";
    case "lead_committed":
      return "Lead committed";
    case "lead_converted":
      return "Lead converted";
    default:
      return type;
  }
}

function FunnelStep({ label, value, max }: { label: string; value: number; max: number }) {
  // Proportional bar so the funnel reads as a shape, not four detached numbers.
  const pct = max > 0 ? Math.max((value / max) * 100, value > 0 ? 8 : 0) : 0;
  return (
    <div className="flex items-center gap-3">
      <p className="w-32 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200/70">
        <div className="h-full rounded-full bg-slate-900/80" style={{ width: `${pct}%` }} />
      </div>
      <p className="w-8 shrink-0 text-right text-sm font-bold tabular-nums text-foreground">{value}</p>
    </div>
  );
}

function DrawerStat({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: typeof Users;
}) {
  return (
    <div className="p-3">
      <div className="flex items-center gap-1.5 mb-1">
        <Icon className="h-3 w-3 text-muted-foreground" />
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">{label}</p>
      </div>
      <p className="text-base font-bold text-foreground">{value}</p>
    </div>
  );
}

function InviteAgentModal({
  onClose,
  onSuccess,
  seatUsage,
}: {
  onClose: () => void;
  onSuccess: (agent: Agent) => void;
  seatUsage: {
    used: number;
    paidSeatLimit: number;
    remaining: number;
    canAddAgent: boolean;
    perAdditionalSeatFee: number;
  } | null;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const blocked = seatUsage != null && !seatUsage.canAddAgent;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (blocked) {
      toast.error("Upgrade to add more seats before inviting another agent.");
      return;
    }
    const n = name.trim();
    const em = email.trim();
    if (!n || !em) {
      toast.error("Name and email are required");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/v2/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: n,
          email: em,
          phone: phone.trim() || undefined,
          role: "agent",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.error?.message ?? data.error ?? "Failed to invite agent");
        return;
      }
      const created = data.data;
      onSuccess({
        ...created,
        active: created.isActive ?? true,
        name: created.name ?? n,
        phone: created.phone ?? "",
      } as Agent);
      onClose();
      toast.success("Agent invited");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-auto bg-white rounded-2xl shadow-2xl border border-border w-full max-w-md overflow-hidden"
        >
          <div className="bg-gradient-to-r from-[#111] to-[#333] px-6 py-4">
            <h3 className="font-semibold text-lg text-white">Invite an agent</h3>
            <p className="text-xs text-white/60 mt-0.5">They&rsquo;ll get an email to join your brokerage and start receiving leads.</p>
          </div>
          <form className="p-6 space-y-4 font-sans" onSubmit={handleSubmit}>
            {seatUsage && (
              <div
                className={cn(
                  "rounded-xl border p-3 text-xs flex items-start gap-2",
                  blocked
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : "border-border bg-muted/40 text-muted-foreground"
                )}
              >
                <Lock className={cn("h-3.5 w-3.5 mt-0.5 shrink-0", blocked ? "text-amber-600" : "text-muted-foreground")} />
                <div className="min-w-0">
                  <p className="font-medium">
                    {seatUsage.used} of {seatUsage.paidSeatLimit} paid seats used
                  </p>
                  <p className="mt-0.5 text-[11px] opacity-80">
                    {blocked
                      ? `You've reached your seat limit. Upgrade to add more seats — each additional agent is $${seatUsage.perAdditionalSeatFee}/mo.`
                      : `${seatUsage.remaining} seat${seatUsage.remaining === 1 ? "" : "s"} remaining on your plan.`}
                  </p>
                  {blocked && (
                    <a
                      href="/app/billing"
                      className="mt-2 inline-block text-[11px] font-semibold underline hover:opacity-80"
                    >
                      Manage subscription →
                    </a>
                  )}
                </div>
              </div>
            )}
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Full name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-border px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                placeholder="Jane Smith"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-border px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                placeholder="jane@example.com"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Phone (optional)</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-border px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                placeholder="+1 555 000 0000"
              />
            </div>
            <div className="flex gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                className="flex-1 font-sans rounded-xl"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting || blocked}
                className="flex-1 bg-[#111111] hover:bg-[#222] font-sans rounded-xl"
              >
                {blocked ? "Upgrade to add seats" : submitting ? "Sending…" : "Send Invite"}
              </Button>
            </div>
          </form>
        </motion.div>
      </div>
    </>
  );
}
