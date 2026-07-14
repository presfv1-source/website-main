"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/app/PageHeader";
import { StatCard } from "@/components/app/StatCard";
import { GlowCard } from "@/components/app/GlowCard";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Users,
  ArrowRight,
  Clock,
  CheckCircle2,
  TrendingUp,
  Zap,
  MessageSquare,
  CalendarCheck,
  AlertTriangle,
  Loader2,
  PhoneCall,
  Phone,
  PauseCircle,
  RotateCcw,
  CheckSquare,
  Bot,
  FlaskConical,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { LeadStatusBadge } from "@/components/app/Badge";
import { toast } from "sonner";
import { useLivePoll } from "@/hooks/useLivePoll";
import { useOpenLead } from "@/lib/ui/lead-route";

interface AgentDashboardProps {
  firstName: string;
}

interface ConfirmedFact {
  field: string;
  label: string;
  value: string;
}

interface ActiveLead {
  id: string;
  name: string;
  phone: string | null;
  status: string;
  aiScore: number | null;
  aiSummary: string | null;
  budget: string | null;
  timeline: string | null;
  propertyInterest: string | null;
  nbaReason: string | null;
  lastActivity: string | null;
  needsActionReason: string | null;
  ownershipState?: string | null;
  ownershipChangedAt?: string | null;
  agentFirstReplyAt?: string | null;
  agentOutcomeReported?: string | null;
  outcomeType?: string | null;
  nbaAction?: string | null;
  activeTaskType?: string | null;
  activeTaskId?: string | null;
  metadata?: Record<string, unknown> | null;
  confirmedFacts?: ConfirmedFact[];
  promisedNextStep?: string | null;
  suggestedOpener?: string | null;
  qualificationSummary?: string[] | null;
  isTest?: boolean | null;
}

interface Handoff {
  id: string;
  name: string;
  aiSummary: string | null;
  aiScore: number | null;
  assignedAt: string | null;
  status: string;
}

interface CommittedTask {
  taskId: string;
  leadId: string;
  leadName: string;
  taskType: string;
  commitmentDetail: string;
  deadline: string | null;
  status: string;
  escalated: boolean;
  secondEscalation: boolean;
  createdAt: string | null;
}

interface AgentData {
  pilot_paused?: boolean;
  stats: {
    leads_this_week: number;
    conversions: number;
    total_assigned: number;
    active_count: number;
    new_qualified: number;
    avg_response_seconds: number | null;
  };
  active_leads: ActiveLead[];
  recent_handoffs: Handoff[];
  committed_tasks?: CommittedTask[];
}

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } },
};
const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] as const } },
};

function formatTimeAgo(iso: string | null): string {
  if (!iso) return "\u2014";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function formatResponseTime(seconds: number | null): string {
  if (seconds == null || seconds === 0) return "\u2014";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${Math.round(seconds / 3600)}h`;
}

function getSuggestedOutcome(nbaAction?: string | null, taskType?: string | null): OutcomeValue | "" {
  if (taskType === "consultation") return "converted";
  if (taskType === "callback") return "converted";
  if (nbaAction === "secure_commitment") return "converted";
  if (nbaAction === "await_agent_response") return "converted";
  return "";
}

const OUTCOME_OPTIONS = [
  { value: "converted", label: "Consultation Booked", color: "bg-green-50 border-green-300 text-green-700 hover:bg-green-100" },
  { value: "rescheduled", label: "Rescheduled", color: "bg-amber-50 border-amber-300 text-amber-700 hover:bg-amber-100" },
  { value: "no_show", label: "No Show", color: "bg-orange-50 border-orange-300 text-orange-700 hover:bg-orange-100" },
  { value: "lost", label: "Not Interested", color: "bg-red-50 border-red-300 text-red-700 hover:bg-red-100" },
  { value: "wrong_number", label: "Wrong Number", color: "bg-slate-50 border-slate-300 text-slate-600 hover:bg-slate-100" },
  { value: "referred_out", label: "Referred Out", color: "bg-purple-50 border-purple-300 text-purple-700 hover:bg-purple-100" },
] as const;

type OutcomeValue = typeof OUTCOME_OPTIONS[number]["value"];

export function AgentDashboard({ firstName }: AgentDashboardProps) {
  const openLead = useOpenLead();
  const [data, setData] = useState<AgentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/v2/dashboard/agent", { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      const json = await res.json();
      setData(json);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);
  useLivePoll(fetchData, 15000);

  function openDrawer(leadId: string) {
    openLead(leadId);
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="space-y-1">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-28 rounded-2xl" />
        <div className="grid gap-4 grid-cols-2 lg:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-[160px] rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-6">
        <PageHeader title={`Welcome back, ${firstName}.`} subtitle="Here are your assigned leads and updates." />
        <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center">
          <p className="text-red-700 font-medium">Unable to load dashboard data. Retrying...</p>
        </div>
      </div>
    );
  }

  const { stats, active_leads, recent_handoffs, committed_tasks: rawTasks, pilot_paused: pilotPaused = false } = data;
  const committed_tasks = rawTasks ?? [];
  const nextLead = active_leads[0];

  const humanOwnedLeads = active_leads.filter((l) => l.ownershipState === "human_owned");

  return (
    <>
      <motion.div
        variants={stagger}
        initial="hidden"
        animate="show"
        className="space-y-5"
      >
        <motion.div variants={fadeUp}>
          <PageHeader
            title={`Welcome back, ${firstName}.`}
            subtitle="Here are your assigned leads and updates."
          />
        </motion.div>

        {pilotPaused && (
          <motion.div variants={fadeUp} role="status" className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-start gap-3">
              <PauseCircle className="mt-0.5 h-5 w-5 shrink-0 text-slate-600" />
              <div>
                <p className="text-sm font-semibold text-slate-900">Brokerage pilot is paused</p>
                <p className="mt-1 text-xs text-slate-600">You can still review leads and complete task outcomes. New texts and routing stay off until the broker resumes the monitored pilot.</p>
              </div>
            </div>
          </motion.div>
        )}

        <motion.div variants={fadeUp}>
          <GlowCard accent="blue" padding>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-blue-50 flex items-center justify-center">
                  <Zap className="h-5 w-5 text-blue-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-base font-semibold font-display text-[#222] sm:text-lg">
                    {stats.new_qualified > 0
                      ? `You have ${stats.new_qualified} new qualified lead${stats.new_qualified === 1 ? "" : "s"}`
                      : "No new qualified leads today"}
                  </p>
                  <p className="text-[13px] text-[#999]">
                    {stats.active_count} active lead{stats.active_count === 1 ? "" : "s"} total
                  </p>
                </div>
              </div>
              {nextLead && (
                <button
                  onClick={() => openDrawer(nextLead.id)}
                  className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 sm:w-auto"
                >
                  View Next Lead
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </GlowCard>
        </motion.div>

        <motion.div variants={fadeUp} className="grid gap-3 grid-cols-2 lg:grid-cols-3">
          <StatCard
            title="Leads This Week"
            value={String(stats.leads_this_week)}
            numericValue={stats.leads_this_week}
            format="number"
            icon={Users}
            accent="blue"
          />
          <StatCard
            title="Avg Response Time"
            value={formatResponseTime(stats.avg_response_seconds)}
            icon={Clock}
            accent="purple"
          />
          <StatCard
            title="Conversions"
            value={String(stats.conversions)}
            numericValue={stats.conversions}
            format="number"
            icon={TrendingUp}
            accent="green"
          />
        </motion.div>

        {committed_tasks.length > 0 && (
          <motion.div variants={fadeUp}>
            <AgentCommittedTasks tasks={committed_tasks} onOpenLead={openDrawer} onRefresh={fetchData} />
          </motion.div>
        )}

        {humanOwnedLeads.length > 0 ? (
          <motion.div variants={fadeUp}>
            <GlowCard accent="amber" hover={false} padding={false}>
              <div className="flex items-center gap-2.5 border-b border-[#f5f5f5] px-5 py-3.5">
                <div className="h-7 w-7 rounded-lg bg-amber-100 flex items-center justify-center">
                  <Phone className="h-3.5 w-3.5 text-amber-600" />
                </div>
                <h3 className="text-[14px] font-semibold font-display text-[#222]">Your Assigned Leads</h3>
                <span className="text-[11px] text-[#999]">({humanOwnedLeads.length})</span>
              </div>
              <div className="divide-y divide-[#f8f8f8] px-1 py-1">
                {humanOwnedLeads.map((lead) => (
                  <HandoffCard
                    key={lead.id}
                    lead={lead}
                    onOpen={() => openDrawer(lead.id)}
                    onRefresh={fetchData}
                    messagingPaused={pilotPaused}
                  />
                ))}
              </div>
            </GlowCard>
          </motion.div>
        ) : (
          recent_handoffs.length === 0 && (
            <motion.div variants={fadeUp}>
              <GlowCard hover={false} padding>
                <div className="flex items-center justify-center py-8 text-center">
                  <div>
                    <CheckCircle2 className="h-8 w-8 text-emerald-400 mx-auto mb-2" />
                    <p className="text-[13px] text-[#999]">No leads assigned to you right now.</p>
                    <Link href="/app/leads" className="text-xs text-blue-600 hover:underline mt-1 inline-block">
                      Browse all leads
                    </Link>
                  </div>
                </div>
              </GlowCard>
            </motion.div>
          )
        )}

        {recent_handoffs.length > 0 && (
          <motion.div variants={fadeUp}>
            <GlowCard hover={false} padding={false}>
              <div className="flex items-center justify-between border-b border-[#f5f5f5] px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="h-7 w-7 rounded-lg bg-emerald-100 flex items-center justify-center">
                    <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                  </div>
                  <h3 className="text-[14px] font-semibold font-display text-[#222]">Recent Handoffs</h3>
                </div>
              </div>
              <div className="px-1 py-1">
                {recent_handoffs.map((handoff) => (
                  <button
                    key={handoff.id}
                    onClick={() => openDrawer(handoff.id)}
                    className="w-full flex items-start gap-3 px-4 py-3 rounded-xl hover:bg-[#fafafa] transition-colors text-left group"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-[13px] font-medium text-[#222] truncate">{handoff.name}</p>
                        <LeadStatusBadge status={handoff.status} />
                      </div>
                      {handoff.aiSummary && (
                        <p className="text-[11px] text-[#999] mt-1 line-clamp-2">{handoff.aiSummary}</p>
                      )}
                    </div>
                    <span className="text-[11px] text-[#999] shrink-0 mt-0.5">{formatTimeAgo(handoff.assignedAt)}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#ccc] opacity-0 group-hover:opacity-100 transition-opacity shrink-0 mt-0.5" />
                  </button>
                ))}
              </div>
            </GlowCard>
          </motion.div>
        )}
      </motion.div>

    </>
  );
}

function HandoffCard({
  lead,
  onOpen,
  onRefresh,
  messagingPaused,
}: {
  lead: ActiveLead;
  onOpen: () => void;
  onRefresh: () => void;
  messagingPaused: boolean;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [handingBack, setHandingBack] = useState(false);
  const [localOutcomeType, setLocalOutcomeType] = useState<OutcomeValue | "">(lead.outcomeType as OutcomeValue ?? lead.agentOutcomeReported as OutcomeValue ?? "");
  const [selectedOutcome, setSelectedOutcome] = useState<OutcomeValue | "">(getSuggestedOutcome(lead.nbaAction, lead.activeTaskType));
  const [outcomeNote, setOutcomeNote] = useState("");
  const [showCompose, setShowCompose] = useState(false);

  const showOutcomeSelector = !!lead.agentFirstReplyAt && !localOutcomeType && !!lead.activeTaskId;
  const reassignmentNote = typeof lead.metadata?.reassignmentNote === "string" ? lead.metadata.reassignmentNote : null;

  async function handleOutcomeSubmit() {
    if (submitting || !selectedOutcome) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v2/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          outcomeType: selectedOutcome,
          outcomeNote: outcomeNote.trim() || undefined,
          ...(lead.activeTaskId ? { agentTaskId: lead.activeTaskId } : {}),
        }),
      });
      if (res.ok) {
        setLocalOutcomeType(selectedOutcome);
        setSelectedOutcome("");
        setOutcomeNote("");
        toast.success("Outcome recorded");
        setTimeout(onRefresh, 800);
      } else {
        toast.error("Failed to record outcome");
      }
    } catch {
      toast.error("Failed to record outcome");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleHandBack() {
    if (handingBack) return;
    setHandingBack(true);
    try {
      const res = await fetch(`/api/v2/leads/${lead.id}/return-to-ai`, {
        method: "POST",
        credentials: "include",
      });
      if (res.ok) {
        toast.success("AI will pick up the conversation.");
        setTimeout(onRefresh, 800);
      } else {
        toast.error("Failed to return lead to AI");
      }
    } catch {
      toast.error("Failed to return lead to AI");
    } finally {
      setHandingBack(false);
    }
  }

  const confirmedFacts = lead.confirmedFacts ?? [];

  return (
    <div className="px-4 py-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-0.5">
            <button
              type="button"
              onClick={onOpen}
              className="text-[14px] font-semibold text-[#111] hover:text-blue-600 transition-colors truncate"
            >
              {lead.name}
            </button>
            <LeadStatusBadge status={lead.status} />
            {lead.isTest && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                <FlaskConical className="h-3 w-3" />
                Test
              </span>
            )}
          </div>
          {lead.phone && (
            <p className="text-[11px] text-[#999]">{lead.phone}</p>
          )}
        </div>
        {lead.aiScore != null && (
          <span className={cn(
            "text-xs font-bold px-2 py-0.5 rounded-full shrink-0",
            lead.aiScore >= 70 ? "bg-green-50 text-green-600" :
            lead.aiScore >= 40 ? "bg-amber-50 text-amber-600" :
            "bg-slate-100 text-slate-500"
          )}>
            {lead.aiScore}
          </span>
        )}
      </div>

      {reassignmentNote && (
        <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 mb-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-blue-500 mb-0.5">Reassignment context</p>
          <p className="text-[12px] text-blue-800">{reassignmentNote}</p>
        </div>
      )}

      {lead.aiSummary && (
        <p className="text-[12px] text-[#666] mb-3 leading-relaxed italic line-clamp-2">{lead.aiSummary}</p>
      )}

      {confirmedFacts.length > 0 && (
        <div className="mb-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#bbb] mb-1.5">Confirmed by AI</p>
          <div className="flex flex-wrap gap-1.5">
            {confirmedFacts.map((fact) => (
              <span key={fact.field} className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-green-50 text-green-800 border border-green-200">
                <span className="font-semibold mr-1">{fact.label}:</span>
                {fact.value}
              </span>
            ))}
          </div>
        </div>
      )}

      {lead.promisedNextStep && (
        <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2 mb-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-blue-600 mb-0.5">What was promised</p>
          <p className="text-[12px] text-blue-900">{lead.promisedNextStep}</p>
        </div>
      )}

      {lead.suggestedOpener && (
        <div className="rounded-lg bg-purple-50 border border-purple-100 px-3 py-2 mb-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-purple-600 mb-0.5">Suggested opener</p>
          <p className="text-[12px] text-purple-900 italic">&ldquo;{lead.suggestedOpener}&rdquo;</p>
        </div>
      )}

      {lead.nbaReason && !lead.promisedNextStep && (
        <div className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 mb-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-0.5">Recommended action</p>
          <p className="text-[12px] text-slate-700">{lead.nbaReason}</p>
        </div>
      )}

      {showOutcomeSelector && (
        <div className="mb-3 rounded-xl border border-[#efefef] bg-[#fafafa] p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#aaa] flex items-center gap-1 mb-2">
            <PhoneCall className="h-3 w-3" />
            What happened on this contact?
          </p>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {OUTCOME_OPTIONS.filter((opt) =>
              !(lead.activeTaskType === "consultation" && opt.value === "wrong_number")
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={submitting}
                onClick={() => setSelectedOutcome(selectedOutcome === opt.value ? "" : opt.value)}
                className={cn(
                  "min-h-11 text-[11px] font-medium px-3 py-1.5 rounded-lg border transition-colors disabled:opacity-50",
                  selectedOutcome === opt.value
                    ? opt.color + " ring-1 ring-offset-0 ring-current"
                    : "border-[#e8e8e8] bg-white text-[#666] hover:border-[#ccc]"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {selectedOutcome && (
            <>
              <textarea
                value={outcomeNote}
                onChange={(e) => setOutcomeNote(e.target.value)}
                placeholder="Optional note (e.g. follow up Tuesday at 2pm)"
                rows={2}
                className="w-full resize-none rounded-lg border border-[#e2e2e2] text-[11px] px-2.5 py-1.5 mb-2 focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
              <button
                type="button"
                disabled={submitting}
                onClick={handleOutcomeSubmit}
                className="inline-flex min-h-11 items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111] text-white text-[11px] font-semibold hover:bg-[#222] transition-colors disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckSquare className="h-3 w-3" />}
                Confirm Outcome
              </button>
            </>
          )}
        </div>
      )}

      {localOutcomeType && (
        <p className="text-[11px] text-emerald-600 font-medium mb-3 flex items-center gap-1">
          <CheckSquare className="h-3 w-3" />
          Outcome: {OUTCOME_OPTIONS.find((o) => o.value === localOutcomeType)?.label ?? localOutcomeType}
        </p>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setShowCompose((v) => !v)}
          disabled={messagingPaused}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-[#111] text-white hover:bg-[#222] transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
        >
          <Phone className="h-3 w-3" />
          {messagingPaused ? "Texting Paused" : "Contact Lead"}
        </button>
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-lg border border-[#e8e8e8] bg-white text-[#444] hover:border-[#ccc] hover:bg-[#fafafa] transition-colors sm:flex-none"
        >
          <CheckSquare className="h-3 w-3 text-green-500" />
          Update Outcome
        </button>
        <button
          type="button"
          onClick={handleHandBack}
          disabled={handingBack}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-lg border border-[#e8e8e8] bg-white text-[#444] hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors disabled:opacity-50 sm:flex-none"
        >
          {handingBack ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <RotateCcw className="h-3 w-3 text-blue-500" />
          )}
          Hand Back to AI
        </button>
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-lg border border-[#e8e8e8] bg-white text-[#999] hover:text-[#555] hover:border-[#ccc] transition-colors sm:ml-auto sm:flex-none"
        >
          Full View
          <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      {showCompose && !messagingPaused && (
        <div className="mt-3">
          <ComposeInline leadId={lead.id} leadPhone={lead.phone} onSent={() => { setShowCompose(false); onRefresh(); }} />
        </div>
      )}
    </div>
  );
}

function ComposeInline({ leadId, leadPhone, onSent }: { leadId: string; leadPhone: string | null; onSent: () => void }) {
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() || !leadPhone) return;
    setSending(true);
    try {
      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ leadId, body: body.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Message sent");
        onSent();
      } else {
        toast.error(data.error?.message ?? "Failed to send");
      }
    } catch {
      toast.error("Failed to send");
    } finally {
      setSending(false);
    }
  }

  if (!leadPhone) {
    return (
      <p className="text-[11px] text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
        No phone number on file for this lead.
      </p>
    );
  }

  return (
    <form onSubmit={handleSend} className="flex gap-2">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={2}
        placeholder="Type a message..."
        className="flex-1 resize-none rounded-xl border border-[#e2e2e2] text-sm px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500"
      />
      <button
        type="submit"
        disabled={sending || !body.trim()}
        aria-label="Send message"
        className="min-h-11 min-w-11 shrink-0 px-3 py-2 bg-[#111] text-white rounded-xl hover:bg-[#222] transition-colors disabled:opacity-50"
      >
        {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bot className="h-4 w-4" />}
      </button>
    </form>
  );
}

function getDeadlineCountdown(deadline: string | null): { text: string; isOverdue: boolean } {
  if (!deadline) return { text: "", isOverdue: false };
  const diff = new Date(deadline).getTime() - Date.now();
  if (diff <= 0) return { text: "Overdue", isOverdue: true };
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return { text: `${mins}m left`, isOverdue: false };
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return { text: `${hrs}h ${mins % 60}m left`, isOverdue: false };
  const days = Math.floor(hrs / 24);
  return { text: `${days}d ${hrs % 24}h left`, isOverdue: false };
}

const AGENT_OUTCOME_OPTIONS = [
  { value: "converted", label: "Consultation Booked" },
  { value: "no_show", label: "No Show" },
  { value: "rescheduled", label: "Rescheduled" },
  { value: "lost", label: "Not Interested" },
  { value: "wrong_number", label: "Wrong Number" },
  { value: "referred_out", label: "Referred Out" },
] as const;

function AgentCommittedTasks({
  tasks,
  onOpenLead,
  onRefresh,
}: {
  tasks: CommittedTask[];
  onOpenLead: (id: string) => void;
  onRefresh: () => void;
}) {
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
  const [pickerOpenId, setPickerOpenId] = useState<string | null>(null);

  async function handleOutcomeSelect(leadId: string, taskId: string, outcomeType: string) {
    if (completingId || completedIds.has(taskId)) return;
    setCompletingId(taskId);
    setPickerOpenId(null);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ outcomeType, agentTaskId: taskId }),
      });
      if (res.ok) {
        setCompletedIds((prev) => new Set(prev).add(taskId));
        setTimeout(onRefresh, 1500);
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Failed to record outcome. Please try again.");
      }
    } catch {
      toast.error("Failed to record outcome. Please try again.");
    } finally {
      setCompletingId(null);
    }
  }

  return (
    <GlowCard accent="blue" hover={false} padding={false}>
      <div className="flex items-center gap-3 border-b border-[#f5f5f5] px-5 py-3.5">
        <CalendarCheck className="h-4 w-4 text-blue-600" />
        <h3 className="text-[14px] font-semibold font-display text-[#222]">Your Committed Tasks</h3>
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-100 text-[10px] font-bold text-blue-700">
          {tasks.length}
        </span>
      </div>
      <div className="divide-y divide-[#f5f5f5]">
        {tasks.map((task) => {
          const { text: countdown, isOverdue } = getDeadlineCountdown(task.deadline);
          const isCompleted = completedIds.has(task.taskId);
          const isLoading = completingId === task.taskId;

          return (
            <div key={task.taskId} className="px-5 py-3.5 hover:bg-[#fafafa] transition-colors group">
              <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-start">
                <button
                  type="button"
                  className="min-h-11 min-w-0 flex-1 text-left"
                  onClick={() => onOpenLead(task.leadId)}
                  aria-label={`Open ${task.leadName} task`}
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13px] font-semibold text-[#222] group-hover:text-blue-600 transition-colors">
                      {task.leadName}
                    </span>
                    <span className={cn(
                      "text-[10px] font-medium px-1.5 py-0.5 rounded-full border flex items-center gap-1",
                      isCompleted
                        ? "bg-green-50 border-green-200 text-green-600"
                        : task.status === "overdue" || isOverdue
                        ? "bg-red-50 border-red-200 text-red-600"
                        : "bg-blue-50 border-blue-200 text-blue-600"
                    )}>
                      {isCompleted ? (
                        <><CheckCircle2 className="h-3 w-3" /> Done</>
                      ) : task.status === "overdue" || isOverdue ? (
                        <><AlertTriangle className="h-3 w-3" /> Overdue</>
                      ) : (
                        <><Clock className="h-3 w-3" /> Pending</>
                      )}
                    </span>
                    {task.escalated && !isCompleted && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-red-100 border border-red-200 text-red-700 flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3" />
                        {task.secondEscalation ? "Urgent" : "Escalated"}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-blue-600 font-medium mt-0.5">{task.commitmentDetail}</p>
                  <div className="flex items-center gap-2 mt-1">
                    {countdown && !isCompleted && (
                      <span className={cn("text-[11px] font-medium", isOverdue ? "text-red-600" : "text-[#999]")}>
                        {countdown}
                      </span>
                    )}
                    <span className="text-[11px] text-[#bbb] capitalize">{task.taskType}</span>
                  </div>
                </button>
                <div className="flex w-full shrink-0 items-center gap-2 sm:mt-1 sm:w-auto">
                  {!isCompleted && (
                    <div className="relative flex-1 sm:flex-none">
                      {pickerOpenId === task.taskId ? (
                        <div className="z-10 flex w-full min-w-0 flex-col gap-1 rounded-xl border border-[#f0f0f0] bg-white p-2 shadow-sm sm:min-w-[180px]">
                          {AGENT_OUTCOME_OPTIONS.filter((opt) =>
                            !(task.taskType === "consultation" && opt.value === "wrong_number")
                          ).map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => handleOutcomeSelect(task.leadId, task.taskId, opt.value)}
                              className="min-h-11 rounded-lg px-3 py-2 text-left text-[11px] text-[#333] transition-colors hover:bg-[#f5f5f5]"
                            >
                              {opt.label}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setPickerOpenId(null)}
                            className="min-h-11 rounded-lg px-3 py-2 text-left text-[11px] text-slate-400 transition-colors hover:bg-[#f5f5f5]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPickerOpenId(task.taskId)}
                          disabled={!!isLoading}
                          className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-[11px] font-medium text-green-700 transition-colors hover:bg-green-100 disabled:opacity-50 sm:flex-none"
                        >
                          {isLoading ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          Record Outcome
                        </button>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenLead(task.leadId)}
                    aria-label={`Open ${task.leadName}`}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-blue-50"
                  >
                    <ArrowRight className="h-4 w-4 text-[#ccc] group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </GlowCard>
  );
}
