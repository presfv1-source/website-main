"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarCheck,
  CheckCircle2,
  Clock3,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { AgentDashboard } from "@/components/app/AgentDashboard";
import { TriggerAiActionModal } from "@/components/app/TriggerAiActionModal";
import { Skeleton } from "@/components/ui/skeleton";
import { useLivePoll } from "@/hooks/useLivePoll";
import { useOpenLead } from "@/lib/ui/lead-route";
import { humanizeCommitmentDetail, humanizeText } from "@/lib/humanize-status";
import { cn } from "@/lib/utils";
import type { PilotReadinessReport } from "@/lib/pilot-readiness";
import type {
  ActionQueueItem,
  AppointmentTodayItem,
  CommittedLeadItem,
  HotLeadTodayItem,
  NeedsAttentionItem,
  OverviewData,
  UrgentCommittedItem,
} from "./components/types";

interface DashboardClientContentProps {
  isOwner: boolean;
  role: string;
  firstName: string;
  greeting: string;
  demoEnabled: boolean;
  devPreviewMode?: boolean;
}

type LaneTone = "danger" | "warn" | "ai" | "success" | "neutral";

interface OpsItem {
  id: string;
  name: string;
  detail: string;
  meta: string;
  tone: LaneTone;
  actionLabel: string;
  href?: string;
  focusAssign?: boolean;
  triggerAi?: boolean;
}

const fadeUp = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.28, ease: [0.16, 1, 0.3, 1] as const } },
};

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.04 } },
};

const SYSTEM_ROW_HREF: Record<string, string> = {
  "system-failed-notifications": "/app/settings/trust-center",
  "system-failed-crm-sync": "/app/settings",
  "system-failed-sends": "/app/settings/trust-center",
};

export function DashboardClientContent({
  isOwner,
  role,
  firstName,
  greeting: greetingProp,
  demoEnabled,
  devPreviewMode = false,
}: DashboardClientContentProps) {
  if (role === "agent") {
    return <AgentDashboard firstName={firstName} />;
  }

  return (
    <BrokerDashboard
      isOwner={isOwner}
      firstName={firstName}
      greeting={greetingProp}
      demoEnabled={demoEnabled}
      devPreviewMode={devPreviewMode}
    />
  );
}

function BrokerDashboard({
  isOwner,
  firstName,
  greeting,
  devPreviewMode = false,
}: {
  isOwner: boolean;
  firstName: string;
  greeting: string;
  demoEnabled?: boolean;
  devPreviewMode?: boolean;
}) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [pilotReport, setPilotReport] = useState<PilotReadinessReport | null>(null);
  const [pilotReportError, setPilotReportError] = useState(false);
  const [aiModalLeadId, setAiModalLeadId] = useState<string | null>(null);
  const activeRequestRef = useRef<AbortController | null>(null);

  const fetchData = useCallback(async () => {
    activeRequestRef.current?.abort();
    const controller = new AbortController();
    activeRequestRef.current = controller;
    try {
      const res = await fetch("/api/overview", {
        credentials: "include",
        signal: controller.signal,
      });
      if (!res.ok) throw new Error("Failed");
      setData(await res.json());
      setError(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(true);
    } finally {
      if (activeRequestRef.current === controller) {
        activeRequestRef.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchData();
    return () => activeRequestRef.current?.abort();
  }, [fetchData]);
  useLivePoll(fetchData, 4000);

  useEffect(() => {
    let active = true;
    const loadPilotReadiness = async () => {
      try {
        const response = await fetch("/api/pilot-readiness", {
          credentials: "include",
          cache: "no-store",
        });
        const payload = await response.json();
        if (!response.ok || !payload.success) throw new Error("Pilot readiness unavailable");
        if (active) {
          setPilotReport(payload.data as PilotReadinessReport);
          setPilotReportError(false);
        }
      } catch {
        if (active) setPilotReportError(true);
      }
    };
    void loadPilotReadiness();
    const interval = window.setInterval(loadPilotReadiness, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const openLead = useOpenLead();

  if (loading) {
    return <CommandCenterSkeleton />;
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <OpsHeaderShell
          greeting={isOwner ? greeting : "Welcome back"}
          firstName={firstName}
          subtitle="Lead conversion operations are loading."
        />
        <div className="rounded-xl border border-rose-200 bg-white p-6 shadow-sm">
          <div className="mx-auto max-w-xl text-center">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-950">Command data is temporarily unavailable</h2>
            <p className="mt-1 text-sm text-slate-600">
              LeadHandler will keep retrying. You can still open the lead queue while this refreshes.
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={fetchData}
                className="rounded-lg bg-slate-950 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Retry
              </button>
              <Link
                href="/app/leads"
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Open lead queue
              </Link>
            </div>
            {devPreviewMode && (
              <p className="mt-3 text-xs text-slate-500">
                Preview mode is on, but local data is still unavailable.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  const buckets = data.canonical_buckets;
  const needsDecisionCount =
    (data.action_queue?.length ?? 0) +
    (data.needs_attention?.length ?? 0) +
    (data.urgent_committed?.length ?? 0);
  const aiWorkingCount = buckets?.ai_working ?? data.stats.contacted_today ?? 0;
  const committedCount =
    (buckets?.awaiting_commitment ?? 0) +
    (buckets?.committed_assigned ?? 0) +
    (buckets?.committed_unassigned ?? 0);
  const followUpCount =
    (buckets?.agent_followup_overdue ?? 0) +
    (buckets?.committed_unassigned ?? 0);

  const decisionItems = buildDecisionItems(data);
  const aiItems = buildAiItems(data, aiWorkingCount);
  const committedItems = buildCommittedItems(data, committedCount);
  const followUpItems = buildFollowUpItems(data, followUpCount);

  return (
    <>
      <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-4">
        <motion.div variants={fadeUp}>
          <OpsHeader
            greeting={isOwner ? greeting : "Welcome back"}
            firstName={firstName}
            needsDecisionCount={needsDecisionCount}
            aiWorkingCount={aiWorkingCount}
            committedCount={committedCount}
            followUpCount={followUpCount}
            health={data.health}
          />
        </motion.div>

        <motion.div variants={fadeUp} className="grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.85fr)]">
          <OperationLane
            title="Needs Attention"
            description="Leads that need an assignment, follow-up, or setup fix."
            count={needsDecisionCount}
            tone={needsDecisionCount > 0 ? "warn" : "success"}
            icon={AlertTriangle}
            items={decisionItems}
            emptyTitle="No attention needed"
            emptyBody="No lead is currently waiting on an assignment or follow-up."
            viewHref="/app/leads?tab=now"
            onOpenLead={openLead}
            onTriggerAi={(leadId) => setAiModalLeadId(leadId)}
          />

          <div className="grid gap-3">
            <OperationLane
              title="In Progress"
              description="New leads being contacted and qualified now."
              count={aiWorkingCount}
              tone="ai"
              icon={Bot}
              items={aiItems}
              emptyTitle="No leads in progress"
              emptyBody="New inbound leads will appear here as soon as outreach starts."
              viewHref="/app/leads?tab=ai_working"
              compact
              onOpenLead={openLead}
            />
            <OperationLane
              title="Scheduled Follow-Up"
              description="Callbacks and appointments with a clear owner."
              count={committedCount}
              tone="success"
              icon={CalendarCheck}
              items={committedItems}
              emptyTitle="No follow-ups scheduled"
              emptyBody="Qualified leads will move here after a concrete next step is secured."
              viewHref="/app/leads?tab=committed"
              compact
              onOpenLead={openLead}
            />
            <OperationLane
              title="Agent Follow-Up"
              description="Leads waiting for an agent to claim or follow up."
              count={followUpCount}
              tone={followUpCount > 0 ? "warn" : "neutral"}
              icon={UserCheck}
              items={followUpItems}
              emptyTitle="No agent follow-up issues"
              emptyBody="Assigned leads are not showing missed follow-up right now."
              viewHref="/app/leads?tab=agent_follow_up"
              compact
              onOpenLead={openLead}
            />
          </div>
        </motion.div>

        <motion.div variants={fadeUp}>
          <ProofStrip data={data} />
        </motion.div>

        <motion.div variants={fadeUp}>
          <ReliabilityStrip data={data} pilotReport={pilotReport} pilotReportError={pilotReportError} />
        </motion.div>
      </motion.div>

      {aiModalLeadId && (
        <TriggerAiActionModal
          leadId={aiModalLeadId}
          onClose={() => setAiModalLeadId(null)}
          onSent={() => {
            setAiModalLeadId(null);
            fetchData();
          }}
        />
      )}

    </>
  );
}

function OpsHeader({
  greeting,
  firstName,
  needsDecisionCount,
  aiWorkingCount,
  committedCount,
  followUpCount,
  health,
}: {
  greeting: string;
  firstName: string;
  needsDecisionCount: number;
  aiWorkingCount: number;
  committedCount: number;
  followUpCount: number;
  health: OverviewData["health"];
}) {
  const today = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return (
    <section className="rounded-xl border border-border bg-white shadow-sm">
      <div className="flex flex-col gap-4 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <OpsHeaderShell
          greeting={greeting}
          firstName={firstName}
          subtitle="Keep every lead moving to a clear next step."
        />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <HealthBadge
            label="Business texting"
            value={health.messaging.level === "error" ? "Needs attention" : health.messaging.level === "warn" ? "Setup pending" : "Ready"}
            tone={health.messaging.level === "error" ? "danger" : health.messaging.level === "warn" ? "warn" : "success"}
          />
          <HealthBadge
            label="Routing"
            value={health.routing.healthy ? "Ready" : "Needs attention"}
            tone={health.routing.healthy ? "success" : "warn"}
          />
          <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-600">
            <Clock3 className="h-3.5 w-3.5" />
            {today}
          </span>
        </div>
      </div>

      <div className="grid divide-y divide-border border-t border-border sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <HeaderMetric label="Needs attention" value={needsDecisionCount} tone={needsDecisionCount > 0 ? "warn" : "success"} />
        <HeaderMetric label="In progress" value={aiWorkingCount} tone="ai" />
        <HeaderMetric label="Scheduled" value={committedCount} tone="success" />
        <HeaderMetric label="Agent follow-up" value={followUpCount} tone={followUpCount > 0 ? "warn" : "neutral"} />
      </div>
    </section>
  );
}

function OpsHeaderShell({
  greeting,
  firstName,
  subtitle,
}: {
  greeting: string;
  firstName: string;
  subtitle: string;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {greeting}, {firstName}
      </p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
        Command Center
      </h1>
      <p className="mt-1 max-w-2xl text-sm text-slate-600">{subtitle}</p>
    </div>
  );
}

function HeaderMetric({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: LaneTone | "success";
}) {
  return (
    <Link
      href={metricHref(label)}
      className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50 sm:px-5"
    >
      <span className="text-xs font-medium text-slate-600">{label}</span>
      <span className={cn("text-lg font-semibold tabular-nums", toneText(tone))}>{value}</span>
    </Link>
  );
}

function OperationLane({
  title,
  description,
  count,
  tone,
  icon: Icon,
  items,
  emptyTitle,
  emptyBody,
  viewHref,
  compact = false,
  onOpenLead,
  onTriggerAi,
}: {
  title: string;
  description: string;
  count: number;
  tone: LaneTone | "success";
  icon: typeof AlertTriangle;
  items: OpsItem[];
  emptyTitle: string;
  emptyBody: string;
  viewHref: string;
  compact?: boolean;
  onOpenLead: (id: string, opts?: { focusAssign?: boolean }) => void;
  onTriggerAi?: (leadId: string) => void;
}) {
  return (
    <section className="rounded-xl border border-border bg-white shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex min-w-0 gap-3">
          <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", toneBg(tone))}>
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-950">{title}</h2>
              <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums", countTone(tone))}>
                {count}
              </span>
            </div>
            <p className="mt-0.5 text-xs leading-snug text-slate-500">{description}</p>
          </div>
        </div>
        <Link
          href={viewHref}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-950"
        >
          View
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="px-4 py-6">
          <div className="flex items-start gap-3 rounded-lg border border-emerald-100 bg-emerald-50/60 px-3 py-3">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <p className="text-sm font-semibold text-emerald-900">{emptyTitle}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-emerald-800/80">{emptyBody}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-border">
          {items.slice(0, compact ? 4 : 7).map((item) => (
            <OpsRow
              key={`${title}-${item.id}-${item.actionLabel}`}
              item={item}
              compact={compact}
              onOpenLead={onOpenLead}
              onTriggerAi={onTriggerAi}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** First letters of the first two alphabetic words, e.g. "Linda Lee" → "LL". */
function rowInitials(name: string): string {
  const letters = name
    .split(/\s+/)
    .map((word) => word.replace(/[^a-zA-Z]/g, "").charAt(0))
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return letters || "•";
}

function OpsRow({
  item,
  compact,
  onOpenLead,
  onTriggerAi,
}: {
  item: OpsItem;
  compact?: boolean;
  onOpenLead: (id: string, opts?: { focusAssign?: boolean }) => void;
  onTriggerAi?: (leadId: string) => void;
}) {
  // Lead rows get an initials avatar with a status dot; system rows (href)
  // keep the plain dot layout since they aren't people.
  const isLeadRow = !item.href;
  const body = (
    <>
      {isLeadRow ? (
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
          {rowInitials(item.name)}
          <span
            className={cn(
              "absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white",
              dotClass(item.tone),
            )}
          />
        </span>
      ) : (
        <span className={cn("h-2 w-2 shrink-0 rounded-full", dotClass(item.tone))} />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-950">{item.name}</p>
        <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{item.detail}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {item.meta ? (
          <span className="hidden text-[11px] text-slate-400 sm:block">{item.meta}</span>
        ) : null}
        <span className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold",
          item.tone === "danger" ? "border border-rose-200 bg-rose-50 text-rose-700" : "border border-slate-200 text-slate-700",
        )}>
          {item.actionLabel}
          <ArrowRight className="h-3 w-3" />
        </span>
      </div>
    </>
  );

  if (item.href) {
    return (
      <Link href={item.href} className={cn("flex items-center gap-3 px-4 hover:bg-slate-50", compact ? "py-3" : "py-3.5")}>
        {body}
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        if (item.triggerAi) {
          onTriggerAi?.(item.id);
          return;
        }
        onOpenLead(item.id, { focusAssign: item.focusAssign });
      }}
      className={cn("flex w-full items-center gap-3 px-4 text-left hover:bg-slate-50", compact ? "py-3" : "py-3.5")}
    >
      {body}
    </button>
  );
}

function ProofStrip({ data }: { data: OverviewData }) {
  const avgResponse = data.adoption_score?.avg_response_minutes;
  const avgResponseLabel =
    typeof avgResponse === "number" ? `${Math.round(avgResponse)}m` : "No data";

  return (
    <section className="rounded-xl border border-border bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-950">This month</h2>
          <p className="text-xs text-slate-500">Lead conversion activity at a glance.</p>
        </div>
        <Link href="/app/analytics" className="hidden text-xs font-semibold text-slate-600 hover:text-slate-950 sm:inline-flex">
          View reporting
        </Link>
      </div>
      <div className="grid divide-y divide-border sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <ProofMetric label="Qualified leads" value={data.stats.qualified_this_month ?? 0} />
        <ProofMetric label="Scheduled today" value={data.stats.booked_count ?? data.stats.appointments_today ?? 0} />
        <ProofMetric label="Average reply" value={avgResponseLabel} />
        <ProofMetric label="Assistant messages" value={data.time_saved?.ai_messages_this_month ?? 0} />
      </div>
    </section>
  );
}

function ProofMetric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="px-4 py-3">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-950 tabular-nums">{value}</p>
    </div>
  );
}

function ReliabilityStrip({
  data,
  pilotReport,
  pilotReportError,
}: {
  data: OverviewData;
  pilotReport: PilotReadinessReport | null;
  pilotReportError: boolean;
}) {
  const issues =
    data.health.failedSends +
    data.health.failedNotifications +
    data.health.crm.failedSyncs +
    (data.health.routing.healthy ? 0 : 1) +
    (data.health.messaging.level === "ok" ? 0 : 1);
  const blockedCount = pilotReport ? pilotReport.total - pilotReport.passed : 0;
  const pilotReady = pilotReport?.decision === "monitored_pilot";
  const pilotPaused = pilotReport?.decision === "paused";
  const pilotBlocked = pilotReport?.decision === "blocked";
  const heading = pilotReportError
    ? "Pilot readiness unavailable"
    : pilotReady
      ? "Ready for one monitored pilot"
      : pilotPaused
        ? "Pilot paused"
        : pilotBlocked
          ? `Setup blocked — ${blockedCount} required check${blockedCount === 1 ? "" : "s"}`
          : "Checking pilot readiness";
  const nextBlocker = pilotReport?.gates.find((gate) => gate.status !== "pass");
  const detail = pilotReportError
    ? "Open the Trust Center before sending real brokerage traffic."
    : pilotReady
      ? "Every required launch gate has fresh production evidence. Monitor every lead."
      : pilotPaused
        ? "Automated texting and routing are stopped; leads, tasks, transcripts, and opt-outs are preserved."
        : nextBlocker?.nextAction ??
          (issues > 0
            ? "Business texting, routing, or delivery needs attention."
            : "Production evidence is still loading.");
  const healthy = pilotReady && issues === 0;

  return (
    <section className="rounded-xl border border-border bg-white px-4 py-3 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className={cn(
            "flex h-8 w-8 items-center justify-center rounded-lg",
            healthy ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
          )}>
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-950">
              {heading}
            </h2>
            <p className="text-xs text-slate-500">
              {detail}
            </p>
          </div>
        </div>
        <Link
          href="/app/settings/trust-center"
          className="inline-flex items-center gap-1 self-start rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:self-auto"
        >
          Open Trust Center
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </section>
  );
}

function CommandCenterSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-40 rounded-xl" />
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.85fr)]">
        <Skeleton className="h-[420px] rounded-xl" />
        <div className="grid gap-3">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
        </div>
      </div>
      <Skeleton className="h-24 rounded-xl" />
    </div>
  );
}

function buildDecisionItems(data: OverviewData): OpsItem[] {
  const rows = new Map<string, OpsItem>();

  for (const item of data.action_queue ?? []) {
    rows.set(item.id, mapActionQueueItem(item));
  }
  for (const item of data.needs_attention ?? []) {
    rows.set(item.id, mapNeedsAttentionItem(item));
  }
  for (const item of data.urgent_committed ?? []) {
    rows.set(item.id, mapUrgentCommittedItem(item));
  }

  return [...rows.values()].sort((a, b) => toneRank(a.tone) - toneRank(b.tone));
}

function buildAiItems(data: OverviewData, count: number): OpsItem[] {
  const hot = (data.hot_leads_today ?? []).map((item: HotLeadTodayItem) => ({
    id: item.id,
    name: item.name,
    detail: "Lead is being contacted and qualified.",
    meta: [item.source ? formatSourceLabel(item.source) : "Lead source", formatShortDate(item.createdAt)].join(" - "),
    tone: "ai" as LaneTone,
    actionLabel: "Open",
  }));

  if (hot.length > 0 || count === 0) return hot;

  return [{
    id: "ai-working-summary",
    name: `${count} active conversations`,
    detail: "The assistant is contacting and qualifying new leads.",
    meta: "Open the queue to review individual leads.",
    tone: "ai",
    actionLabel: "View",
    href: "/app/leads?tab=ai_working",
  }];
}

function buildCommittedItems(data: OverviewData, count: number): OpsItem[] {
  const rows: OpsItem[] = [];

  for (const item of data.appointments_today ?? []) {
    rows.push(mapAppointmentItem(item));
  }
  for (const item of data.committed_leads ?? []) {
    rows.push(mapCommittedLeadItem(item));
  }

  if (rows.length > 0 || count === 0) return dedupeOpsRows(rows);

  return [{
    id: "committed-summary",
    name: `${count} scheduled follow-ups`,
    detail: "Callbacks and appointments are ready for confirmation.",
    meta: "Open the queue to confirm ownership.",
    tone: "success",
    actionLabel: "View",
    href: "/app/leads?tab=committed",
  }];
}

function buildFollowUpItems(data: OverviewData, count: number): OpsItem[] {
  const rows: OpsItem[] = [];

  for (const item of data.urgent_committed ?? []) {
    rows.push(mapUrgentCommittedItem(item));
  }

  if (rows.length > 0 || count === 0) return dedupeOpsRows(rows);

  return [{
    id: "agent-follow-up-summary",
    name: `${count} follow-up items`,
    detail: "Agent accountability items are waiting in the queue.",
    meta: "Open the queue to review ownership.",
    tone: "warn",
    actionLabel: "View",
    href: "/app/leads?tab=agent_follow_up",
  }];
}

function mapActionQueueItem(item: ActionQueueItem): OpsItem {
  const isSystem = item.id.startsWith("system-");
  return {
    id: item.id,
    name: item.name,
    detail: humanizeDashboardCopy(item.detail, actionTypeLabel(item.type)),
    meta: item.timeSinceActivity,
    tone: item.priority === "hot" ? "warn" : item.priority === "warm" ? "warn" : "neutral",
    actionLabel: item.type === "stale_lead" ? "Re-engage" : item.type === "unassigned_qualified" ? "Assign" : "Resolve",
    href: isSystem ? SYSTEM_ROW_HREF[item.id] ?? "/app/settings" : undefined,
    focusAssign: item.type === "unassigned_qualified",
    triggerAi: item.type === "stale_lead",
  };
}

function mapNeedsAttentionItem(item: NeedsAttentionItem): OpsItem {
  return {
    id: item.id,
    name: item.name,
    detail: humanizeDashboardCopy(item.reason, "Needs your attention."),
    meta: item.timeSinceActivity,
    tone: item.priority === "hot" ? "warn" : item.priority === "warm" ? "warn" : "neutral",
    actionLabel: "Resolve",
  };
}

function mapUrgentCommittedItem(item: UrgentCommittedItem): OpsItem {
  return {
    id: item.id,
    name: item.name,
    detail: item.commitmentDetail ? humanizeCommitmentDetail(item.commitmentDetail) : reasonLabel(item.reason),
    meta: item.agentName ? `Owner: ${item.agentName}` : "No assigned owner",
    tone: item.reason === "no_assigned_agent" ? "warn" : "danger",
    actionLabel: item.reason === "no_assigned_agent" ? "Assign" : "Review",
    focusAssign: item.reason === "no_assigned_agent",
  };
}

function mapAppointmentItem(item: AppointmentTodayItem): OpsItem {
  return {
    id: item.id,
    name: item.name,
    detail: humanizeCommitmentDetail(item.commitmentDetail),
    meta: item.agentName ? `Owner: ${item.agentName}` : "No assigned owner",
    tone: item.taskStatus === "overdue" ? "danger" : "success",
    actionLabel: "Open",
  };
}

function mapCommittedLeadItem(item: CommittedLeadItem): OpsItem {
  return {
    id: item.id,
    name: item.name,
    detail: humanizeCommitmentDetail(item.commitmentDetail),
    meta: item.agentName ? `Owner: ${item.agentName}` : "No assigned owner",
    tone: item.taskStatus === "overdue" || item.escalated ? "danger" : "success",
    actionLabel: "Open",
  };
}

function dedupeOpsRows(rows: OpsItem[]): OpsItem[] {
  const byId = new Map<string, OpsItem>();
  for (const row of rows) {
    const existing = byId.get(row.id);
    if (!existing || toneRank(row.tone) < toneRank(existing.tone)) {
      byId.set(row.id, row);
    }
  }
  return [...byId.values()].sort((a, b) => toneRank(a.tone) - toneRank(b.tone));
}

function HealthBadge({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: LaneTone | "success";
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium", healthClass(tone))}>
      <span className={cn("h-1.5 w-1.5 rounded-full", dotClass(tone))} />
      {label}: {value}
    </span>
  );
}

function metricHref(label: string): string {
  if (label === "In progress") return "/app/leads?tab=ai_working";
  if (label === "Scheduled") return "/app/leads?tab=committed";
  if (label === "Agent follow-up") return "/app/leads?tab=agent_follow_up";
  return "/app/leads?tab=now";
}

function toneRank(tone: LaneTone): number {
  if (tone === "danger") return 0;
  if (tone === "warn") return 1;
  if (tone === "ai") return 2;
  if (tone === "success") return 3;
  return 4;
}

function toneBg(tone: LaneTone | "success"): string {
  if (tone === "danger") return "bg-rose-50 text-rose-700";
  if (tone === "warn") return "bg-amber-50 text-amber-700";
  if (tone === "ai") return "bg-blue-50 text-blue-700";
  if (tone === "success") return "bg-emerald-50 text-emerald-700";
  return "bg-slate-100 text-slate-600";
}

function toneText(tone: LaneTone | "success"): string {
  if (tone === "danger") return "text-rose-600";
  if (tone === "warn") return "text-amber-600";
  if (tone === "ai") return "text-blue-600";
  if (tone === "success") return "text-emerald-600";
  return "text-slate-700";
}

function countTone(tone: LaneTone | "success"): string {
  if (tone === "danger") return "bg-rose-50 text-rose-700";
  if (tone === "warn") return "bg-amber-50 text-amber-700";
  if (tone === "ai") return "bg-blue-50 text-blue-700";
  if (tone === "success") return "bg-emerald-50 text-emerald-700";
  return "bg-slate-100 text-slate-600";
}

function healthClass(tone: LaneTone | "success"): string {
  if (tone === "danger") return "border-rose-200 bg-rose-50 text-rose-700";
  if (tone === "warn") return "border-amber-200 bg-amber-50 text-amber-700";
  if (tone === "success") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  return "border-slate-200 bg-slate-50 text-slate-700";
}

function dotClass(tone: LaneTone | "success"): string {
  if (tone === "danger") return "bg-rose-500";
  if (tone === "warn") return "bg-amber-500";
  if (tone === "ai") return "bg-blue-500";
  if (tone === "success") return "bg-emerald-500";
  return "bg-slate-400";
}

function actionTypeLabel(type: string): string {
  switch (type) {
    case "unassigned_qualified":
      return "Qualified lead needs an owner.";
    case "handoff_waiting":
      return "Agent follow-up has not been confirmed.";
    case "stale_lead":
      return "Lead has gone quiet and needs re-engagement.";
    case "failed_notification":
      return "Notification delivery needs attention.";
    case "failed_crm_sync":
      return "Account setup needs attention.";
    case "failed_send":
      return "Message delivery needs attention.";
    default:
      return "Needs your attention before qualification can continue.";
  }
}

function reasonLabel(reason: UrgentCommittedItem["reason"]): string {
  switch (reason) {
    case "committed_callback_overdue":
      return "Scheduled callback is overdue.";
    case "claim_timeout":
      return "Lead still needs an owner.";
    case "no_assigned_agent":
      return "Scheduled follow-up needs an agent.";
    case "no_agent_response":
      return "Agent follow-up is still unconfirmed.";
    case "human_review_required":
      return "Conversation needs your attention.";
  }
}

function formatShortDate(value: string | null | undefined): string {
  if (!value) return "No activity yet";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "No activity yet";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatSourceLabel(source: string): string {
  const normalized = source.replace(/[_-]+/g, " ");
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function humanizeDashboardCopy(value: string | null | undefined, fallback: string): string {
  const text = value?.trim();
  if (!text) return fallback;
  if (/^callback_window:/i.test(text) || /^confirmed_consult:/i.test(text)) {
    return humanizeCommitmentDetail(text) || fallback;
  }
  return humanizeText(text) || fallback;
}
