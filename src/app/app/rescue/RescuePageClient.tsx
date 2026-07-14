"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { StatusBadge } from "@/components/app/Badge";
import { PageHeader } from "@/components/app/PageHeader";
import {
  Search,
  RefreshCw,
  Clock,
  AlertTriangle,
  ShieldAlert,
  Send,
  CheckCircle2,
  XCircle,
  Loader2,
  ChevronRight,
  Ban,
  ArrowUpRight,
  Users,
  TrendingUp,
  X,
  DollarSign,
} from "lucide-react";
import { PLAYBOOKS, suggestPlaybook, type PlaybookId } from "@/lib/rescue/playbooks";
import { toast } from "sonner";
import type { Agent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatSource } from "@/lib/sms/formatters";
import { motion, AnimatePresence } from "framer-motion";

interface RescueLead {
  id: string;
  name: string | null;
  phone: string;
  email: string | null;
  source: string | null;
  status: string;
  assignedAgentId: string | null;
  aiScore: number | null;
  lastContactAt: string | null;
  createdAt: string;
  daysStale: number;
  ageBucket: string;
  optedOut: boolean;
  consentedAt: string | null;
  rescueStatus: string;
  rescueSentAt: string | null;
  reactivatedAt: string | null;
  rescueOutcome: string | null;
  consentStatus: string | null;
  budget: string | null;
  projectedValue: number;
  lastCampaign: { playbook?: string | null; sentAt?: string } | null;
}

interface RescueStats {
  totalRescued: number;
  reactivated: number;
  rescueSent: number;
  noResponse: number;
  reactivationRate: number;
}

interface FunnelStep {
  count: number;
  value: number;
}

interface RescueData {
  leads: RescueLead[];
  bucketCounts: { "7-day": number; "30-day": number; "60-day": number; "90-day": number; "180+": number };
  totalStale: number;
  stats: RescueStats;
  funnel?: {
    stale: FunnelStep;
    reEngaged: FunnelStep;
    replied: FunnelStep;
    reactivated: FunnelStep;
    committed: FunnelStep;
    closed: FunnelStep;
  };
}

function formatMoney(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}k`;
  return `$${n}`;
}

const SMS_COST_CENTS_CLIENT = 1;
function formatCost(count: number): string {
  const cents = count * SMS_COST_CENTS_CLIENT;
  if (cents < 100) return `~$${(cents / 100).toFixed(2)}`;
  return `~$${(cents / 100).toFixed(2)}`;
}

const rescueStatusColors: Record<string, string> = {
  not_rescued: "bg-gray-100 text-gray-600",
  rescue_sent: "bg-blue-100 text-blue-700",
  reactivated: "bg-green-100 text-green-700",
  no_response: "bg-amber-100 text-amber-700",
};

const rescueStatusLabels: Record<string, string> = {
  not_rescued: "Not contacted",
  rescue_sent: "Nurture sent",
  reactivated: "Reactivated",
  no_response: "No response",
};

function RescueStatusPill({ status }: { status: string }) {
  return (
    <span className={cn("inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium", rescueStatusColors[status] ?? rescueStatusColors.not_rescued)}>
      {rescueStatusLabels[status] ?? status}
    </span>
  );
}

interface RescuePageClientProps {
  agents: Agent[];
}

const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] as const } },
};

export function RescuePageClient({ agents }: RescuePageClientProps) {
  const [data, setData] = useState<RescueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [bucketFilter, setBucketFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [rescueStatusFilter, setRescueStatusFilter] = useState("all");
  const [agentFilter, setAgentFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const [bulkSending, setBulkSending] = useState(false);
  const [bulkPlaybook, setBulkPlaybook] = useState<PlaybookId | "auto">("auto");
  const [budgetMinFilter, setBudgetMinFilter] = useState("all");
  const [outcomeFilter, setOutcomeFilter] = useState("all");

  const agentMap = useMemo(
    () => Object.fromEntries(agents.map((a) => [a.id, a.name])),
    [agents]
  );

  const fetchData = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (bucketFilter !== "all") params.set("bucket", bucketFilter);
      if (sourceFilter !== "all") params.set("source", sourceFilter);
      if (agentFilter !== "all") params.set("agentId", agentFilter);
      if (rescueStatusFilter !== "all") params.set("rescueStatus", rescueStatusFilter);
      if (budgetMinFilter !== "all") params.set("minValue", budgetMinFilter);
      if (outcomeFilter !== "all") params.set("outcome", outcomeFilter);

      const res = await fetch(`/api/v2/rescue?${params.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch");
      const json = await res.json();
      setData(json.data);
    } catch {
      toast.error("Failed to load rescue data");
    } finally {
      setLoading(false);
    }
  }, [bucketFilter, sourceFilter, agentFilter, rescueStatusFilter, budgetMinFilter, outcomeFilter]);

  useEffect(() => {
    setLoading(true);
    fetchData();
  }, [fetchData]);

  const filteredLeads = useMemo(() => {
    if (!data?.leads) return [];
    if (!search.trim()) return data.leads;
    const q = search.trim().toLowerCase();
    return data.leads.filter(
      (l) =>
        (l.name ?? "").toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        (l.email ?? "").toLowerCase().includes(q)
    );
  }, [data, search]);

  const uniqueSources = useMemo(() => {
    if (!data?.leads) return [];
    return Array.from(new Set(data.leads.map((l) => l.source).filter(Boolean))) as string[];
  }, [data]);

  const eligibleForRescue = useMemo(() => {
    return filteredLeads.filter((l) => !l.optedOut && l.consentedAt);
  }, [filteredLeads]);

  const selectedLeadsList = useMemo(() => {
    if (!data?.leads) return [];
    return data.leads.filter((l) => selectedIds.has(l.id));
  }, [data, selectedIds]);

  const suggestedPlaybook = useMemo<PlaybookId>(() => {
    if (selectedLeadsList.length === 0) return "checkin_30";
    const maxStale = Math.max(...selectedLeadsList.map((l) => l.daysStale));
    return suggestPlaybook(maxStale);
  }, [selectedLeadsList]);

  const selectedProjectedValue = useMemo(() => {
    return selectedLeadsList.reduce((sum, l) => sum + (l.projectedValue ?? 0), 0);
  }, [selectedLeadsList]);

  const eligibleSelectedCount = useMemo(() => {
    return selectedLeadsList.filter((l) => !l.optedOut && l.consentedAt).length;
  }, [selectedLeadsList]);

  async function handleReengage(leadId: string) {
    setSending(leadId);
    try {
      const res = await fetch("/api/v2/rescue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ leadId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.data?.error ?? json.error ?? "Failed to send");
        return;
      }
      if (json.data?.sent) {
        const preview: string | undefined = json.data?.message;
        toast.success(
          preview
            ? `Re-engagement sent: "${preview}"`
            : "Re-engagement message sent",
          { duration: 7000 },
        );
        fetchData();
      } else {
        // Surface the specific reason so the user knows exactly why
        // we didn't send (opted out, no consent, no number, gate, etc).
        toast.error(json.data?.error ?? "Could not send message", {
          duration: 7000,
        });
      }
    } catch {
      toast.error("Failed to send re-engagement");
    } finally {
      setSending(null);
    }
  }

  async function handleBulkReengage() {
    setBulkSending(true);
    try {
      const eligibleIds = Array.from(selectedIds).filter((id) => {
        const lead = data?.leads.find((l) => l.id === id);
        return lead && !lead.optedOut && lead.consentedAt;
      });

      if (eligibleIds.length === 0) {
        toast.error("No eligible leads selected");
        return;
      }

      const playbookToSend = bulkPlaybook === "auto" ? suggestedPlaybook : bulkPlaybook;
      const res = await fetch("/api/v2/rescue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "bulk_reengage", leadIds: eligibleIds, playbook: playbookToSend }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error ?? "Failed to send");
        return;
      }
      const { sent, failed } = json.data;
      toast.success(`Sent ${sent} re-engagement message${sent !== 1 ? "s" : ""}${failed > 0 ? `, ${failed} failed` : ""}`);
      setSelectedIds(new Set());
      setBulkConfirmOpen(false);
      setBulkPlaybook("auto");
      fetchData();
    } catch {
      toast.error("Failed to send bulk re-engagement");
    } finally {
      setBulkSending(false);
    }
  }

  function toggleSelectLead(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selectedIds.size === eligibleForRescue.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(eligibleForRescue.map((l) => l.id)));
    }
  }

  const activeFilterCount =
    (bucketFilter !== "all" ? 1 : 0) +
    (sourceFilter !== "all" ? 1 : 0) +
    (rescueStatusFilter !== "all" ? 1 : 0) +
    (agentFilter !== "all" ? 1 : 0) +
    (budgetMinFilter !== "all" ? 1 : 0) +
    (outcomeFilter !== "all" ? 1 : 0) +
    (search.trim() ? 1 : 0);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-48 bg-gray-100 rounded animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-gray-100 rounded-2xl animate-pulse" />
          ))}
        </div>
        <div className="h-96 bg-gray-100 rounded-2xl animate-pulse" />
      </div>
    );
  }

  const stats = data?.stats ?? { totalRescued: 0, reactivated: 0, rescueSent: 0, noResponse: 0, reactivationRate: 0 };
  const bucketCounts = data?.bucketCounts ?? { "7-day": 0, "30-day": 0, "60-day": 0, "90-day": 0, "180+": 0 };

  return (
    <div className="space-y-5">
      {/* Titled to match the sidebar ("Nurture") — the page previously called
          itself "Lead Rescue", which read as a different destination. */}
      <PageHeader
        className="mb-0"
        title="Nurture"
        subtitle={`${data?.totalStale ?? 0} stale leads · ${formatMoney(data?.funnel?.stale.value ?? 0)} projected pipeline at risk`}
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => { setLoading(true); fetchData(); }}
            className="font-sans gap-2 rounded-xl border-[#e8e8e8] hover:bg-[#fafafa] text-[#555] h-9 px-3.5"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            <span className="text-[13px]">Refresh</span>
          </Button>
        }
      />

      <motion.div
        initial="hidden"
        animate="show"
        variants={{ show: { transition: { staggerChildren: 0.06 } } }}
        className="grid grid-cols-2 sm:grid-cols-5 gap-3"
      >
        {([
          { key: "7-day", label: "7-Day", icon: Clock, accent: "text-blue-600", iconBg: "bg-blue-100", count: bucketCounts["7-day"] },
          { key: "30-day", label: "30-Day", icon: Clock, accent: "text-sky-600", iconBg: "bg-sky-100", count: bucketCounts["30-day"] },
          { key: "60-day", label: "60-Day", icon: AlertTriangle, accent: "text-amber-600", iconBg: "bg-amber-100", count: bucketCounts["60-day"] },
          { key: "90-day", label: "90-Day", icon: AlertTriangle, accent: "text-orange-600", iconBg: "bg-orange-100", count: bucketCounts["90-day"] },
          { key: "180+", label: "180+ Day", icon: ShieldAlert, accent: "text-red-600", iconBg: "bg-red-100", count: bucketCounts["180+"] },
        ] as const).map((card) => {
          const Icon = card.icon;
          const isActive = bucketFilter === card.key;
          return (
            <motion.button
              key={card.key}
              variants={fadeUp}
              type="button"
              onClick={() => setBucketFilter(bucketFilter === card.key ? "all" : card.key)}
              className={cn(
                "relative flex items-center gap-3 p-4 rounded-2xl border transition-all duration-200 text-left group cursor-pointer",
                isActive
                  ? "bg-white border-[#d0d0d0] shadow-sm ring-1 ring-black/5"
                  : "bg-white border-[#f0f0f0] hover:border-[#e0e0e0] hover:shadow-[0_2px_8px_rgba(0,0,0,0.04)]"
              )}
            >
              <div className={cn("flex items-center justify-center h-10 w-10 rounded-xl shrink-0 transition-colors", isActive ? card.iconBg : "bg-[#f5f5f5]")}>
                <Icon className={cn("h-4.5 w-4.5", isActive ? card.accent : "text-[#999]")} />
              </div>
              <div className="flex flex-col min-w-0">
                <span className={cn("text-2xl font-semibold font-display leading-none tabular-nums", isActive ? card.accent : "text-[#222]")}>
                  {card.count}
                </span>
                <span className={cn("text-[11px] font-medium leading-none mt-1.5 truncate", isActive ? card.accent : "text-[#aaa]")}>
                  {card.label}
                </span>
              </div>
            </motion.button>
          );
        })}
      </motion.div>

      {data?.funnel && (
        <div className="bg-white border border-[#f0f0f0] rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <DollarSign className="h-3.5 w-3.5 text-[#999]" />
            <span className="text-[11px] font-semibold text-[#888] uppercase tracking-wider">Rescue Funnel (Projected $)</span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
            {([
              { label: "Stale", step: data.funnel.stale, color: "text-[#666]" },
              { label: "Re-engaged", step: data.funnel.reEngaged, color: "text-blue-600" },
              { label: "Replied", step: data.funnel.replied, color: "text-indigo-600" },
              { label: "Reactivated", step: data.funnel.reactivated, color: "text-green-600" },
              { label: "Next Step Scheduled", step: data.funnel.committed, color: "text-amber-600" },
              { label: "Closed", step: data.funnel.closed, color: "text-emerald-700" },
            ] as const).map((s) => (
              <div key={s.label} className="flex flex-col">
                <span className={cn("text-[15px] font-semibold font-display tabular-nums", s.color)}>
                  {formatMoney(s.step.value)}
                </span>
                <span className="text-[10px] text-[#999] uppercase tracking-wide mt-0.5">
                  {s.label} · {s.step.count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-[#f0f0f0] rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-1">
            <Send className="h-3.5 w-3.5 text-[#999]" />
            <span className="text-[11px] font-medium text-[#aaa] uppercase tracking-wide">Total Nurtured</span>
          </div>
          <span className="text-xl font-semibold font-display text-[#222]">{stats.totalRescued}</span>
        </div>
        <div className="bg-white border border-[#f0f0f0] rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
            <span className="text-[11px] font-medium text-[#aaa] uppercase tracking-wide">Reactivated</span>
          </div>
          <span className="text-xl font-semibold font-display text-green-600">{stats.reactivated}</span>
        </div>
        <div className="bg-white border border-[#f0f0f0] rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-1">
            <TrendingUp className="h-3.5 w-3.5 text-blue-500" />
            <span className="text-[11px] font-medium text-[#aaa] uppercase tracking-wide">Reactivation Rate</span>
          </div>
          <span className="text-xl font-semibold font-display text-blue-600">{stats.reactivationRate}%</span>
        </div>
        <div className="bg-white border border-[#f0f0f0] rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-1">
            <XCircle className="h-3.5 w-3.5 text-amber-500" />
            <span className="text-[11px] font-medium text-[#aaa] uppercase tracking-wide">No Response</span>
          </div>
          <span className="text-xl font-semibold font-display text-amber-600">{stats.noResponse}</span>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5 items-start sm:items-center">
        <div className="relative flex-1 min-w-[200px] w-full sm:w-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#bbb]" />
          <Input
            placeholder="Search name, phone, or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-[#fafafa] border-[#ebebeb] font-sans rounded-xl h-10 text-[13px] focus:border-blue-400 focus:ring-blue-400/20 focus:bg-white transition-all"
          />
        </div>
        <Select value={sourceFilter} onValueChange={setSourceFilter}>
          <SelectTrigger className="w-full sm:w-[140px] font-sans rounded-xl border-[#ebebeb] bg-[#fafafa] h-10 text-[13px]">
            <SelectValue placeholder="Source" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Sources</SelectItem>
            {uniqueSources.map((s) => (
              <SelectItem key={s} value={s}>{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={rescueStatusFilter} onValueChange={setRescueStatusFilter}>
          <SelectTrigger className="w-full sm:w-[160px] font-sans rounded-xl border-[#ebebeb] bg-[#fafafa] h-10 text-[13px]">
            <SelectValue placeholder="Rescue Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All nurture statuses</SelectItem>
            <SelectItem value="not_rescued">Not Rescued</SelectItem>
            <SelectItem value="rescue_sent">Rescue Sent</SelectItem>
            <SelectItem value="reactivated">Reactivated</SelectItem>
            <SelectItem value="no_response">No Response</SelectItem>
          </SelectContent>
        </Select>
        <Select value={budgetMinFilter} onValueChange={setBudgetMinFilter}>
          <SelectTrigger className="w-full sm:w-[150px] font-sans rounded-xl border-[#ebebeb] bg-[#fafafa] h-10 text-[13px]">
            <SelectValue placeholder="Min projected $" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any value</SelectItem>
            <SelectItem value="3000">$3k+</SelectItem>
            <SelectItem value="5000">$5k+</SelectItem>
            <SelectItem value="10000">$10k+</SelectItem>
            <SelectItem value="25000">$25k+</SelectItem>
          </SelectContent>
        </Select>
        <Select value={outcomeFilter} onValueChange={setOutcomeFilter}>
          <SelectTrigger className="w-full sm:w-[150px] font-sans rounded-xl border-[#ebebeb] bg-[#fafafa] h-10 text-[13px]">
            <SelectValue placeholder="Outcome" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All outcomes</SelectItem>
            <SelectItem value="qualified">Qualified</SelectItem>
            <SelectItem value="replied">Replied</SelectItem>
            <SelectItem value="none">No outcome</SelectItem>
          </SelectContent>
        </Select>
        {agents.length > 0 && (
          <Select value={agentFilter} onValueChange={setAgentFilter}>
            <SelectTrigger className="w-full sm:w-[140px] font-sans rounded-xl border-[#ebebeb] bg-[#fafafa] h-10 text-[13px]">
              <SelectValue placeholder="Agent" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Agents</SelectItem>
              {agents.map((a) => (
                <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {activeFilterCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="font-sans text-xs text-[#999] hover:text-[#555] rounded-xl gap-1 shrink-0 h-10"
            onClick={() => {
              setSearch("");
              setBucketFilter("all");
              setSourceFilter("all");
              setRescueStatusFilter("all");
              setAgentFilter("all");
              setBudgetMinFilter("all");
            }}
          >
            <X className="h-3 w-3" />
            Clear
          </Button>
        )}
      </div>

      <AnimatePresence>
        {selectedIds.size > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="bg-[#111] text-white rounded-xl px-4 py-3 flex flex-wrap items-center gap-3 shadow-md"
          >
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-white/20 text-xs font-bold">
                {selectedIds.size}
              </span>
              <span className="text-sm font-sans font-medium">
                lead{selectedIds.size !== 1 ? "s" : ""} selected
              </span>
            </div>
            <div className="flex gap-2 ml-auto">
              <Button
                variant="secondary"
                size="sm"
                className="font-sans gap-1.5 bg-white/10 text-white border-0 rounded-lg text-xs h-8"
                onClick={() => setBulkConfirmOpen(true)}
                disabled={bulkSending}
              >
                <Send className="h-3.5 w-3.5" />
                Bulk Re-engage
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="font-sans bg-white/10 text-white border-0 rounded-lg h-8 w-8 p-0"
                onClick={() => setSelectedIds(new Set())}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="bg-white border border-[#f0f0f0] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[#f0f0f0]">
                <th className="px-4 py-3 w-10">
                  <input
                    type="checkbox"
                    checked={selectedIds.size > 0 && selectedIds.size === eligibleForRescue.length}
                    onChange={toggleSelectAll}
                    className="rounded border-gray-300 text-[#111] focus:ring-0 h-4 w-4"
                  />
                </th>
                <th className="px-4 py-3 text-[11px] font-semibold text-[#999] uppercase tracking-wider">Lead</th>
                <th className="px-4 py-3 text-[11px] font-semibold text-[#999] uppercase tracking-wider">Source</th>
                <th className="px-4 py-3 text-[11px] font-semibold text-[#999] uppercase tracking-wider">Last Contact</th>
                <th className="px-4 py-3 text-[11px] font-semibold text-[#999] uppercase tracking-wider">Days Stale</th>
                <th className="px-4 py-3 text-[11px] font-semibold text-[#999] uppercase tracking-wider">Projected $</th>
                <th className="px-4 py-3 text-[11px] font-semibold text-[#999] uppercase tracking-wider">Status</th>
                <th className="px-4 py-3 text-[11px] font-semibold text-[#999] uppercase tracking-wider">Agent</th>
                <th className="px-4 py-3 text-[11px] font-semibold text-[#999] uppercase tracking-wider">Nurture</th>
                <th className="px-4 py-3 text-[11px] font-semibold text-[#999] uppercase tracking-wider w-32">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f5f5f5]">
              {filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-[13px] text-[#999]">
                    {loading ? "Loading..." : "No stale leads found"}
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead) => {
                  const isOptedOut = lead.optedOut;
                  const noConsent = !lead.consentedAt;
                  const canReengage = !isOptedOut && !noConsent;
                  const isSending = sending === lead.id;
                  const alreadySent = lead.rescueStatus === "rescue_sent" || lead.rescueStatus === "reactivated";

                  return (
                    <tr
                      key={lead.id}
                      className={cn(
                        "hover:bg-[#fafafa] transition-colors",
                        isOptedOut && "opacity-60"
                      )}
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(lead.id)}
                          onChange={() => toggleSelectLead(lead.id)}
                          disabled={!canReengage}
                          className="rounded border-gray-300 text-[#111] focus:ring-0 h-4 w-4 disabled:opacity-40"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col">
                          <span className="text-[13px] font-medium text-[#222]">
                            {lead.name ?? "Unknown"}
                            {isOptedOut && (
                              <span className="ml-2 inline-flex items-center gap-1 text-[10px] text-red-500 font-medium">
                                <Ban className="h-3 w-3" /> Opted Out
                              </span>
                            )}
                            {noConsent && !isOptedOut && (
                              <span className="ml-2 inline-flex items-center gap-1 text-[10px] text-amber-500 font-medium">
                                <ShieldAlert className="h-3 w-3" /> No Consent
                              </span>
                            )}
                          </span>
                          <span className="text-[11px] text-[#999]">{lead.phone}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[13px] text-[#666]">{lead.source ? formatSource(lead.source) : "—"}</td>
                      <td className="px-4 py-3 text-[13px] text-[#666]">
                        {lead.lastContactAt
                          ? new Date(lead.lastContactAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })
                          : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn(
                          "text-[13px] font-medium tabular-nums",
                          lead.daysStale >= 90 ? "text-red-600" : lead.daysStale >= 30 ? "text-amber-600" : "text-blue-600"
                        )}>
                          {lead.daysStale}d
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-[13px] font-medium text-[#222] tabular-nums">
                          {formatMoney(lead.projectedValue ?? 0)}
                        </span>
                        {lead.budget && (
                          <div className="text-[10px] text-[#aaa] mt-0.5">{lead.budget}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge variant={lead.status as any}>{lead.status}</StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-[13px] text-[#666]">
                        {lead.assignedAgentId ? agentMap[lead.assignedAgentId] ?? "—" : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <RescueStatusPill status={lead.rescueStatus} />
                      </td>
                      <td className="px-4 py-3">
                        {canReengage && !alreadySent ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="font-sans gap-1.5 rounded-lg text-[12px] h-8 border-[#e0e0e0] hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 transition-all"
                            onClick={() => handleReengage(lead.id)}
                            disabled={isSending}
                          >
                            {isSending ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Send className="h-3 w-3" />
                            )}
                            Re-engage
                          </Button>
                        ) : alreadySent ? (
                          <span className="text-[11px] text-[#999] flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3 text-green-500" />
                            Sent
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#ccc]">Ineligible</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={bulkConfirmOpen} onOpenChange={setBulkConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-lg">Confirm Bulk Re-engagement</DialogTitle>
            <DialogDescription className="text-[13px] text-[#666]">
              This will send AI-generated re-engagement messages to eligible leads.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="bg-[#fafafa] rounded-xl p-4 space-y-2">
              <div className="flex justify-between text-[13px]">
                <span className="text-[#666]">Selected leads</span>
                <span className="font-medium">{selectedIds.size}</span>
              </div>
              <div className="flex justify-between text-[13px]">
                <span className="text-[#666]">Eligible (with consent, not opted out)</span>
                <span className="font-medium text-green-600">
                  {Array.from(selectedIds).filter((id) => {
                    const lead = data?.leads.find((l) => l.id === id);
                    return lead && !lead.optedOut && lead.consentedAt;
                  }).length}
                </span>
              </div>
              <div className="flex justify-between text-[13px]">
                <span className="text-[#666]">Excluded (opted out / no consent)</span>
                <span className="font-medium text-red-500">
                  {Array.from(selectedIds).filter((id) => {
                    const lead = data?.leads.find((l) => l.id === id);
                    return !lead || lead.optedOut || !lead.consentedAt;
                  }).length}
                </span>
              </div>
              <div className="flex justify-between text-[13px] pt-2 border-t border-[#eee]">
                <span className="text-[#666]">Projected pipeline at risk</span>
                <span className="font-semibold text-[#111]">{formatMoney(selectedProjectedValue)}</span>
              </div>
              <div className="flex justify-between text-[13px]">
                <span className="text-[#666]">Estimated send cost</span>
                <span className="font-medium text-[#444]">{formatCost(eligibleSelectedCount)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[12px] font-medium text-[#555] uppercase tracking-wide">Playbook</label>
              <Select value={bulkPlaybook} onValueChange={(v) => setBulkPlaybook(v as PlaybookId | "auto")}>
                <SelectTrigger className="rounded-xl border-[#e5e5e5] bg-white h-10 text-[13px] font-sans">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">
                    Auto-suggest ({PLAYBOOKS[suggestedPlaybook].label})
                  </SelectItem>
                  {(Object.values(PLAYBOOKS)).map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-[#999] leading-snug">
                {bulkPlaybook === "auto"
                  ? PLAYBOOKS[suggestedPlaybook].description
                  : PLAYBOOKS[bulkPlaybook].description}
              </p>
            </div>
            {selectedIds.size > MAX_BULK_BATCH && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[12px] text-amber-700 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>Maximum batch size is {MAX_BULK_BATCH} leads. Only the first {MAX_BULK_BATCH} will be processed.</span>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkConfirmOpen(false)} className="rounded-xl">
              Cancel
            </Button>
            <Button
              onClick={handleBulkReengage}
              disabled={bulkSending}
              className="bg-[#111] hover:bg-[#2a2a2a] rounded-xl gap-2"
            >
              {bulkSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send Messages
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const MAX_BULK_BATCH = 25;
