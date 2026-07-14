"use client";

import { useState, useMemo, useRef, useTransition } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { PageHeader } from "@/components/app/PageHeader";
import { UpgradeCard } from "@/components/app/UpgradeCard";
import { StatCard } from "@/components/app/StatCard";
import { GlowCard } from "@/components/app/GlowCard";
import { useUser } from "@/hooks/useUser";
import {
  UserPlus,
  Clock,
  MessageCircle,
  Zap,
  Target,
  Info,
  BarChart3,
  PieChartIcon,
  Users,
  Layers,
  AlertTriangle,
  TrendingUp,
  Trophy,
  Bot,
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
} from "lucide-react";
import { WeeklySummary } from "./WeeklySummary";
import { MonthlySummary } from "./MonthlySummary";
import { LearningLoopInsights } from "./LearningLoopInsights";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { motion } from "framer-motion";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  Area,
  AreaChart,
} from "recharts";
import { avatarColor } from "@/lib/ui";
import { formatSource } from "@/lib/sms/formatters";
import {
  CHART_PALETTE,
  CHART_COLORS as COLORS,
  CHART_BAR_GRADIENTS as BAR_GRADIENT_COLORS,
} from "@/lib/ui/chart-tokens";

export interface PerformanceData {
  totalLeads: number;
  qualifiedLeads: number;
  medianResponseSeconds: number;
  avgTimeToQualificationMinutes?: number;
  leadReplyRate: number;
  autoAssignedPct: number;
  aiQualificationRate?: number;
  aiInfluencedPipeline?: number;
  funnel: {
    new: number;
    aiContacted: number;
    replied: number;
    qualified: number;
    assigned: number;
    handedOff: number;
    appointment: number;
    closed: number;
    dead: number;
  };
  byDay: { date: string; count: number }[];
  bySource: { source: string; count: number; qualified: number; qualificationRate: number }[];
  agentStats: {
    agentId: string;
    agentName: string;
    assignedLeads: number;
    qualifiedLeads: number;
    closedLeads: number;
    staleLeads: number;
    avgResponseSeconds: number;
  }[];
}

export type DateRange = "today" | "week" | "month";

interface AnalyticsPageContentProps {
  data: PerformanceData;
  dateRange: DateRange;
  demoEnabled?: boolean;
}

function formatDuration(seconds: number): string {
  if (seconds <= 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60);
    const s = Math.round(seconds % 60);
    return s > 0 ? `${m}m ${s}s` : `${m}m`;
  }
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return m > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${h}h`;
}

function getInitials(name: string) {
  return name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
}

function TooltipIcon({ text }: { text: string }) {
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const ref = useRef<HTMLDivElement>(null);

  function handleEnter() {
    if (ref.current) {
      const rect = ref.current.getBoundingClientRect();
      setPos({ x: rect.left + rect.width / 2, y: rect.top });
    }
    setShow(true);
  }

  return (
    <div
      ref={ref}
      className="ml-auto shrink-0"
      onMouseEnter={handleEnter}
      onMouseLeave={() => setShow(false)}
    >
      <Info className="h-3.5 w-3.5 text-muted-foreground/70 cursor-help" />
      {show && createPortal(
        <div
          className="fixed z-[9999] pointer-events-none"
          style={{ left: pos.x, top: pos.y }}
        >
          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-3 py-1.5 bg-popover text-popover-foreground text-xs rounded-lg shadow-xl border border-border whitespace-nowrap max-w-xs">
            {text}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

function ChartCardWrapper({
  title,
  tooltip,
  icon: IconComp,
  children,
  delay = 0,
  accent = "neutral",
  className,
}: {
  title: string;
  tooltip?: string;
  icon?: React.ElementType;
  children: React.ReactNode;
  delay?: number;
  accent?: "blue" | "green" | "amber" | "purple" | "rose" | "neutral";
  className?: string;
}) {
  return (
    <GlowCard accent={accent} delay={delay} className={className}>
      <div className="p-5 sm:p-6">
        <div className="flex items-center gap-2 mb-4">
          {IconComp && (
            <div className="h-6 w-6 rounded-md bg-muted flex items-center justify-center">
              <IconComp className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
          )}
          <h3 className="font-semibold text-foreground text-sm sm:text-base">{title}</h3>
          {tooltip && <TooltipIcon text={tooltip} />}
        </div>
        {children}
      </div>
    </GlowCard>
  );
}

function CustomTooltip({ active, payload, label, valueLabel = "Value" }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover text-popover-foreground text-xs rounded-xl px-4 py-3 shadow-2xl border border-border backdrop-blur-sm">
      <p className="font-medium mb-1.5 text-muted-foreground text-[10px] uppercase tracking-wider">{label}</p>
      {payload.map((entry: any, i: number) => (
        <div key={i} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: entry.color ?? "#fff" }} />
          <span className="text-muted-foreground/60">{entry.name ?? valueLabel}:</span>
          <span className="font-bold">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

function CustomPieTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const entry = payload[0];
  return (
    <div className="bg-popover text-popover-foreground text-xs rounded-xl px-4 py-3 shadow-2xl border border-border">
      <p className="font-medium mb-1 text-muted-foreground text-[10px] uppercase tracking-wider">{entry.name}</p>
      <p className="font-bold text-sm">{entry.value} <span className="text-muted-foreground font-normal">leads</span></p>
    </div>
  );
}

const stagger = {
  container: {
    hidden: { opacity: 0 },
    show: { opacity: 1, transition: { staggerChildren: 0.08, delayChildren: 0.1 } },
  },
  item: {
    hidden: { opacity: 0, y: 16 },
    show: { opacity: 1, y: 0, transition: { duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] as const } },
  },
};

function CustomBarShape(props: any) {
  const { x, y, width, height, index } = props;
  const gradColors = BAR_GRADIENT_COLORS[index % BAR_GRADIENT_COLORS.length];
  const gradId = `agentBarGrad-${index}`;
  const r = Math.min(6, width / 2);
  return (
    <g>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={gradColors.start} stopOpacity={1} />
          <stop offset="100%" stopColor={gradColors.end} stopOpacity={0.7} />
        </linearGradient>
      </defs>
      <path
        d={`M${x},${y + height} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${x + width},${y + r} L${x + width},${y + height} Z`}
        fill={`url(#${gradId})`}
        className="transition-opacity duration-200 hover:opacity-80"
      />
    </g>
  );
}

const funnelStages: { key: keyof PerformanceData["funnel"]; label: string; color: string }[] = [
  { key: "new", label: "New", color: CHART_PALETTE.blue },
  { key: "aiContacted", label: "AI Contacted", color: CHART_PALETTE.cyan },
  { key: "replied", label: "Responded", color: CHART_PALETTE.green },
  { key: "qualified", label: "Qualified", color: CHART_PALETTE.amber },
  { key: "handedOff", label: "Assigned to Agent", color: CHART_PALETTE.violet },
  { key: "appointment", label: "Next Step Scheduled", color: CHART_PALETTE.sky },
  { key: "closed", label: "Closed / Won", color: CHART_PALETTE.emerald },
];

export function AnalyticsPageContent({
  data: rawData,
  dateRange: initialRange,
  demoEnabled = false,
}: AnalyticsPageContentProps) {
  const { entitlements } = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const isDark = false;
  const [dateRange, setDateRange] = useState<DateRange>(initialRange);
  const [activePieIndex, setActivePieIndex] = useState<number | undefined>(undefined);

  const data: PerformanceData = useMemo(() => ({
    totalLeads: rawData?.totalLeads ?? 0,
    qualifiedLeads: rawData?.qualifiedLeads ?? 0,
    medianResponseSeconds: rawData?.medianResponseSeconds ?? 0,
    avgTimeToQualificationMinutes: rawData?.avgTimeToQualificationMinutes ?? undefined,
    leadReplyRate: rawData?.leadReplyRate ?? 0,
    autoAssignedPct: rawData?.autoAssignedPct ?? 0,
    aiQualificationRate: rawData?.aiQualificationRate ?? 0,
    aiInfluencedPipeline: rawData?.aiInfluencedPipeline ?? 0,
    funnel: {
      new: rawData?.funnel?.new ?? 0,
      aiContacted: rawData?.funnel?.aiContacted ?? 0,
      replied: rawData?.funnel?.replied ?? 0,
      qualified: rawData?.funnel?.qualified ?? 0,
      assigned: rawData?.funnel?.assigned ?? 0,
      handedOff: rawData?.funnel?.handedOff ?? 0,
      appointment: rawData?.funnel?.appointment ?? 0,
      closed: rawData?.funnel?.closed ?? 0,
      dead: rawData?.funnel?.dead ?? 0,
    },
    byDay: Array.isArray(rawData?.byDay) ? rawData.byDay : [],
    bySource: Array.isArray(rawData?.bySource) ? rawData.bySource : [],
    agentStats: Array.isArray(rawData?.agentStats) ? rawData.agentStats : [],
  }), [rawData]);

  const sourceRows = useMemo(
    () => data.bySource.map((s) => ({ ...s, displaySource: formatSource(s.source) })),
    [data.bySource],
  );

  const totalSourceLeads = sourceRows.reduce((s, d) => s + d.count, 0);

  const agentBarData = useMemo(() => data.agentStats.map((a) => ({
    name: a.agentName.split(" ")[0] ?? a.agentName,
    leads: a.assignedLeads,
  })), [data.agentStats]);

  const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const leadsByDay = useMemo(() => data.byDay.map((d) => ({
    date: d.date,
    label: dayLabels[new Date(d.date + "T12:00:00").getDay()] ?? "",
    leads: d.count,
  })), [data.byDay]);

  const totalFunnel = Math.max(data.totalLeads, 1);

  function handleDateChange(range: DateRange) {
    setDateRange(range);
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    params.set("range", range);
    startTransition(() => {
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    });
  }

  if (!entitlements.canSeeAnalyticsPage) {
    return (
      <div className="p-8">
        <PageHeader title="Analytics" subtitle="Track lead coverage, response speed, and routing health." />
        <UpgradeCard feature="Analytics Dashboard" />
      </div>
    );
  }

  return (
    <motion.div
      className="space-y-6 sm:space-y-8"
      variants={stagger.container}
      initial="hidden"
      animate="show"
    >
      <PageHeader
        title="Analytics"
        subtitle="Track lead coverage, response speed, and routing health."
        right={
          <div
            className={`flex gap-1 font-sans text-sm bg-muted p-1 rounded-xl border border-border transition-opacity ${
              isPending ? "opacity-70" : ""
            }`}
          >
            {(["today", "week", "month"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => handleDateChange(r)}
                disabled={isPending}
                className={`px-3.5 py-1.5 rounded-lg capitalize transition-all duration-200 disabled:cursor-wait ${
                  dateRange === r
                    ? "bg-white text-foreground shadow-sm font-medium border border-border"
                    : "text-muted-foreground hover:text-muted-foreground border border-transparent"
                }`}
              >
                {r === "week" ? "This Week" : r === "month" ? "This Month" : "Today"}
              </button>
            ))}
          </div>
        }
      />

      {demoEnabled && (
        <motion.p variants={stagger.item} className="text-xs text-muted-foreground font-sans flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
          Viewing demo data
        </motion.p>
      )}

      {!demoEnabled && data.totalLeads === 0 && (
        <motion.div variants={stagger.item} className="rounded-2xl border border-border bg-white p-10 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 mb-5">
            <BarChart3 className="h-7 w-7 text-blue-500" />
          </div>
          <h3 className="text-xl font-semibold mb-2">No data for this period yet</h3>
          <p className="text-sm text-muted-foreground max-w-lg mx-auto mb-6 leading-relaxed">
            Your performance dashboard will populate automatically as leads come in. Charts, metrics, and agent stats all update in real time — no setup needed beyond connecting your lead sources.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <a
              href="/app/settings/webhook"
              className="inline-flex items-center gap-2 rounded-lg bg-[#111] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#333] transition-colors"
            >
              Connect a lead source
            </a>
            <button
              type="button"
              onClick={() => handleDateChange("month")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-5 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted transition-colors"
            >
              Try a wider date range
            </button>
          </div>
        </motion.div>
      )}

      {(demoEnabled || data.totalLeads > 0) && (<>
      <motion.div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" variants={stagger.item}>
        <StatCard
          title="Total Leads"
          value={data.totalLeads}
          numericValue={data.totalLeads}
          format="number"
          icon={UserPlus}
          accent="blue"
          sparklineData={leadsByDay.map((d) => d.leads)}
          delay={0}
        />
        <StatCard
          title="Qualified"
          value={data.qualifiedLeads}
          numericValue={data.qualifiedLeads}
          format="number"
          icon={Target}
          accent="green"
          delay={0.06}
        />
        <StatCard
          title="AI Response"
          value={formatDuration(data.medianResponseSeconds)}
          numericValue={data.medianResponseSeconds}
          format="duration"
          icon={Clock}
          accent="amber"
          tooltip="Median time from lead created to first AI message sent"
          delay={0.12}
        />
        <StatCard
          title="Reply Rate"
          value={data.totalLeads > 0 ? `${data.leadReplyRate}%` : "—"}
          numericValue={data.leadReplyRate}
          format="percent"
          icon={MessageCircle}
          accent="purple"
          tooltip="Percent of new leads that replied after the AI's first message"
          delay={0.18}
        />
        <StatCard
          title="Auto-Routed"
          value={`${data.autoAssignedPct}%`}
          numericValue={data.autoAssignedPct}
          format="percent"
          icon={Zap}
          accent="rose"
          tooltip="Percent of qualified leads routed automatically"
          delay={0.24}
        />
        <StatCard
          title="Time to Qualify"
          value={data.avgTimeToQualificationMinutes ? `${data.avgTimeToQualificationMinutes} min` : "—"}
          numericValue={(data.avgTimeToQualificationMinutes ?? 0) * 60}
          format="duration"
          icon={Target}
          accent="green"
          tooltip="Average time from lead creation to qualification"
          delay={0.3}
        />
      </motion.div>

      <motion.div variants={stagger.item}>
        <ChartCardWrapper
          title="Leads Over Time"
          tooltip="New leads received per day"
          icon={BarChart3}
          accent="blue"
          delay={0.2}
        >
          <div className="h-72 min-w-0">
            {leadsByDay.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={leadsByDay} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="leadsAreaFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={CHART_PALETTE.blue} stopOpacity={0.25} />
                      <stop offset="50%" stopColor={CHART_PALETTE.blue} stopOpacity={0.08} />
                      <stop offset="100%" stopColor={CHART_PALETTE.blue} stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="leadsStroke" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor={CHART_PALETTE.blue} />
                      <stop offset="100%" stopColor={CHART_PALETTE.blueSoft} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_PALETTE.grid} vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: CHART_PALETTE.axisText }} axisLine={{ stroke: CHART_PALETTE.axisLine }} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: CHART_PALETTE.axisText }} axisLine={false} tickLine={false} width={32} />
                  <RechartsTooltip content={<CustomTooltip valueLabel="Leads" />} />
                  <Area
                    type="monotone"
                    dataKey="leads"
                    stroke="url(#leadsStroke)"
                    strokeWidth={2.5}
                    fill="url(#leadsAreaFill)"
                    dot={{ r: 3.5, fill: CHART_PALETTE.blue, stroke: CHART_PALETTE.surface, strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: CHART_PALETTE.blue, stroke: CHART_PALETTE.surface, strokeWidth: 2.5, className: "drop-shadow-md" }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <p className="text-sm font-medium text-muted-foreground">No leads in this date range</p>
                <p className="text-xs text-muted-foreground/70 mt-1">Charts will appear once leads start coming in.</p>
              </div>
            )}
          </div>
        </ChartCardWrapper>
      </motion.div>

      <motion.div variants={stagger.item}>
        <ChartCardWrapper
          title="Lead Pipeline"
          tooltip="Full funnel from source to close with conversion rates between each stage"
          icon={Layers}
          accent="amber"
          delay={0.32}
        >
          {data.totalLeads > 0 ? (
            <FunnelStages
              stages={funnelStages.map((stage, i) => {
                const count = data.funnel[stage.key];
                const prevCount = i > 0 ? data.funnel[funnelStages[i - 1].key] : data.totalLeads;
                const conversionRate = prevCount > 0 ? Math.round((count / prevCount) * 100) : 0;
                const widthPct = totalFunnel ? (count / totalFunnel) * 100 : 0;
                return { stage, i, count, prevCount, conversionRate, widthPct };
              })}
              totalFunnel={totalFunnel}
            />
          ) : null}
          {data.totalLeads > 0 ? null : (
            <div className="py-12 text-center">
              <p className="text-sm text-muted-foreground">No funnel data yet</p>
              <p className="text-xs text-muted-foreground/70 mt-1">The pipeline will populate as leads progress through stages.</p>
            </div>
          )}
        </ChartCardWrapper>
      </motion.div>

      <motion.div variants={stagger.item}>
        <ChartCardWrapper
          title="AI Value Proof"
          tooltip="Key metrics demonstrating AI-driven value"
          icon={Bot}
          accent="blue"
          delay={0.34}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-gradient-to-br from-blue-50 to-cyan-50 border border-blue-100 p-4">
              <div className="flex items-center gap-2 mb-2">
                <Clock className="h-4 w-4 text-blue-500" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">First Response</span>
              </div>
              <div className="text-2xl font-bold text-foreground">
                {data.medianResponseSeconds > 0 ? formatDuration(data.medianResponseSeconds) : "—"}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">Median AI response time</p>
            </div>

            <div className="rounded-xl bg-gradient-to-br from-green-50 to-emerald-50 border border-green-100 p-4">
              <div className="flex items-center gap-2 mb-2">
                <CheckCircle2 className="h-4 w-4 text-green-500" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-green-600">AI Qualification</span>
              </div>
              <div className="text-2xl font-bold text-foreground">
                {data.funnel.aiContacted > 0 ? `${data.aiQualificationRate}%` : "—"}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                {data.funnel.aiContacted > 0
                  ? "Qualified without human intervention"
                  : "Not enough data yet"}
              </p>
            </div>

            <div className="rounded-xl bg-gradient-to-br from-purple-50 to-indigo-50 border border-purple-100 p-4">
              <div className="flex items-center gap-2 mb-2">
                <TrendingUp className="h-4 w-4 text-purple-500" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-purple-600">AI Pipeline</span>
              </div>
              <div className="text-2xl font-bold text-foreground">
                {(data.aiInfluencedPipeline ?? 0) > 0 ? data.aiInfluencedPipeline : "—"}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                {(data.aiInfluencedPipeline ?? 0) > 0
                  ? "Leads AI qualified before close"
                  : "Not enough data yet"}
              </p>
            </div>

            <div className="rounded-xl bg-gradient-to-br from-amber-50 to-yellow-50 border border-amber-100 p-4">
              <div className="flex items-center gap-2 mb-2">
                <CalendarCheck className="h-4 w-4 text-amber-500" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-600">Appointments</span>
              </div>
              <div className="text-2xl font-bold text-foreground">
                {data.funnel.appointment > 0 ? data.funnel.appointment : "—"}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                {data.funnel.appointment > 0
                  ? "Appointments booked"
                  : "Mark leads as 'Appointment Booked' to track"}
              </p>
            </div>
          </div>
        </ChartCardWrapper>
      </motion.div>

      <motion.div className="grid grid-cols-1 lg:grid-cols-2 gap-6" variants={stagger.item}>
        <ChartCardWrapper
          title="Best Lead Sources"
          tooltip="Sources ranked by qualification rate, not just volume"
          icon={Trophy}
          accent="green"
          delay={0.36}
        >
          {sourceRows.length > 0 ? (
            <div className="space-y-3">
              {[...sourceRows]
                .sort((a, b) => b.qualificationRate - a.qualificationRate)
                .map((source, i) => (
                  <motion.div
                    key={source.source}
                    className="flex items-center gap-3 font-sans"
                    initial={{ opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.35, delay: 0.4 + i * 0.05 }}
                  >
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-xs font-bold text-muted-foreground shrink-0">
                      {i + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between text-sm mb-1">
                        <span className="font-medium text-foreground truncate">{source.displaySource}</span>
                        <span className="text-muted-foreground tabular-nums shrink-0 ml-2">
                          {source.qualificationRate}% qual
                          <span className="text-muted-foreground/70 ml-1">({source.qualified}/{source.count})</span>
                        </span>
                      </div>
                      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                        <motion.div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-green-500"
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.max(source.qualificationRate, source.qualificationRate > 0 ? 4 : 0)}%` }}
                          transition={{ duration: 0.8, delay: 0.5 + i * 0.05 }}
                        />
                      </div>
                    </div>
                  </motion.div>
                ))}
            </div>
          ) : (
            <div className="py-12 text-center">
              <p className="text-sm text-muted-foreground">No source data yet</p>
              <p className="text-xs text-muted-foreground/70 mt-1">Source rankings will appear as leads arrive and get qualified.</p>
            </div>
          )}
        </ChartCardWrapper>

        <ChartCardWrapper
          title="Best Agents"
          tooltip="Agents ranked by response time and close rate"
          icon={Users}
          accent="purple"
          delay={0.38}
        >
          {data.agentStats.filter((a) => a.assignedLeads > 0).length > 0 ? (
            <div className="space-y-3">
              {[...data.agentStats]
                .filter((a) => a.assignedLeads > 0)
                .sort((a, b) => {
                  const aCloseRate = a.assignedLeads > 0 ? a.closedLeads / a.assignedLeads : 0;
                  const bCloseRate = b.assignedLeads > 0 ? b.closedLeads / b.assignedLeads : 0;
                  if (bCloseRate !== aCloseRate) return bCloseRate - aCloseRate;
                  return (a.avgResponseSeconds || Infinity) - (b.avgResponseSeconds || Infinity);
                })
                .map((agent, i) => {
                  const color = avatarColor(agent.agentName);
                  const initials = getInitials(agent.agentName);
                  const closeRate = agent.assignedLeads > 0 ? Math.round((agent.closedLeads / agent.assignedLeads) * 100) : 0;
                  return (
                    <motion.div
                      key={agent.agentId}
                      className="flex items-center gap-3 font-sans"
                      initial={{ opacity: 0, x: -12 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.35, delay: 0.4 + i * 0.05 }}
                    >
                      <div
                        className="h-8 w-8 rounded-full flex items-center justify-center text-white text-[10px] font-bold shrink-0"
                        style={{ backgroundColor: color }}
                      >
                        {initials}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-col gap-0.5 text-sm sm:flex-row sm:justify-between sm:gap-2">
                          <span className="font-medium text-foreground truncate">{agent.agentName}</span>
                          <div className="flex gap-3 sm:shrink-0 sm:ml-2 text-muted-foreground tabular-nums text-xs sm:text-sm">
                            {agent.avgResponseSeconds > 0 && (
                              <span className="flex items-center gap-1">
                                <Clock className="h-3 w-3" />
                                {formatDuration(agent.avgResponseSeconds)}
                              </span>
                            )}
                            <span>{closeRate}% close</span>
                          </div>
                        </div>
                        <div className="flex gap-2 mt-1 text-[11px] text-muted-foreground">
                          <span>{agent.assignedLeads} assigned</span>
                          <span>·</span>
                          <span>{agent.qualifiedLeads} qualified</span>
                          <span>·</span>
                          <span>{agent.closedLeads} closed</span>
                          {agent.staleLeads > 0 && (
                            <>
                              <span>·</span>
                              <span className="text-red-500 font-medium">{agent.staleLeads} stale</span>
                            </>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
            </div>
          ) : (
            <div className="py-12 text-center">
              <p className="text-sm text-muted-foreground">No agent data yet</p>
              <p className="text-xs text-muted-foreground/70 mt-1">Agent rankings will show once leads are assigned.</p>
            </div>
          )}
        </ChartCardWrapper>
      </motion.div>

      <motion.div className="grid grid-cols-1 lg:grid-cols-2 gap-6" variants={stagger.item}>
        <ChartCardWrapper
          title="Agent Workload"
          tooltip="How many leads each agent received"
          icon={Users}
          accent="green"
          delay={0.4}
        >
          <div className="h-64 min-w-0">
            {agentBarData.length > 0 && agentBarData.some((a) => a.leads > 0) ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={agentBarData} margin={{ top: 8, right: 8, left: 0, bottom: 24 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_PALETTE.grid} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: CHART_PALETTE.axisText }}
                    axisLine={{ stroke: CHART_PALETTE.axisLine }}
                    tickLine={false}
                    interval={0}
                    angle={-35}
                    textAnchor="end"
                    height={50}
                  />
                  <YAxis tick={{ fontSize: 11, fill: CHART_PALETTE.axisText }} axisLine={false} tickLine={false} width={32} />
                  <RechartsTooltip content={<CustomTooltip valueLabel="Leads" />} cursor={{ fill: "rgba(0,0,0,0.04)", rx: 6, ry: 6 }} />
                  <Bar dataKey="leads" shape={<CustomBarShape />} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <p className="text-sm font-medium text-muted-foreground">No agent data yet</p>
                <p className="text-xs text-muted-foreground/70 mt-1">Agent workload will show once leads are assigned.</p>
              </div>
            )}
          </div>
        </ChartCardWrapper>

        <ChartCardWrapper
          title="Lead Sources"
          tooltip="Distribution of leads by source"
          icon={PieChartIcon}
          accent="purple"
          delay={0.42}
        >
          <div className="h-64 min-w-0">
            {sourceRows.length > 0 ? (
              <div className="flex flex-col h-full">
                <div className="flex-1 relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={sourceRows.map((s) => ({ name: s.displaySource, value: s.count }))}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={activePieIndex !== undefined ? 40 : 42}
                        outerRadius={68}
                        strokeWidth={2}
                        stroke="#fff"
                        paddingAngle={2}
                        onMouseLeave={() => setActivePieIndex(undefined)}
                      >
                        {sourceRows.map((_, i) => (
                          <Cell
                            key={i}
                            fill={COLORS[i % COLORS.length]}
                            style={{
                              opacity: activePieIndex !== undefined && activePieIndex !== i ? 0.5 : 1,
                              transform: activePieIndex === i ? "scale(1.05)" : "scale(1)",
                              transformOrigin: "center",
                              transition: "all 0.2s ease",
                              cursor: "pointer",
                            }}
                            onMouseEnter={() => setActivePieIndex(i)}
                          />
                        ))}
                      </Pie>
                      <RechartsTooltip content={<CustomPieTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="text-center transition-all duration-200">
                      {activePieIndex !== undefined && sourceRows[activePieIndex] ? (
                        <>
                          <div className="text-xl font-bold text-foreground">{sourceRows[activePieIndex].count}</div>
                          <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium max-w-[70px] truncate">{sourceRows[activePieIndex].displaySource}</div>
                        </>
                      ) : (
                        <>
                          <div className="text-xl font-bold text-foreground">{totalSourceLeads}</div>
                          <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Total</div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 justify-center">
                  {sourceRows.map((s, i) => (
                    <div
                      key={s.source}
                      className={`flex items-center gap-1.5 text-xs cursor-default transition-all duration-200 ${
                        activePieIndex !== undefined && activePieIndex !== i
                          ? "text-muted-foreground/70 opacity-60"
                          : activePieIndex === i
                          ? "text-foreground scale-105"
                          : "text-muted-foreground"
                      }`}
                      onMouseEnter={() => setActivePieIndex(i)}
                      onMouseLeave={() => setActivePieIndex(undefined)}
                    >
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                      <span className="font-medium">{s.displaySource}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <p className="text-sm font-medium text-muted-foreground">No source data yet</p>
                <p className="text-xs text-muted-foreground/70 mt-1">Source breakdown will appear as leads arrive.</p>
              </div>
            )}
          </div>
        </ChartCardWrapper>
      </motion.div>

      {sourceRows.length > 0 && (
        <motion.div variants={stagger.item}>
          <ChartCardWrapper
            title="Source Performance"
            tooltip="Qualification and conversion rates by lead source"
            icon={Target}
            accent="purple"
            delay={0.44}
          >
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm font-sans">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left py-3 px-4 font-medium text-muted-foreground text-xs uppercase tracking-wider">Source</th>
                    <th className="text-left py-3 px-4 font-medium text-muted-foreground text-xs uppercase tracking-wider">Leads</th>
                    <th className="text-left py-3 px-4 font-medium text-muted-foreground text-xs uppercase tracking-wider">% of Total</th>
                    <th className="text-left py-3 px-4 font-medium text-muted-foreground text-xs uppercase tracking-wider">Qual. Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {sourceRows.map((s, i) => {
                    const pct = totalSourceLeads > 0 ? Math.round((s.count / totalSourceLeads) * 100) : 0;
                    const qualRate = data.totalLeads > 0 && s.count > 0
                      ? Math.round((data.qualifiedLeads / data.totalLeads) * (s.count / totalSourceLeads) * 100)
                      : 0;
                    return (
                      <tr key={s.source} className="border-b border-border last:border-0 hover:bg-muted/40 transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                            <span className="font-medium text-foreground">{s.displaySource}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-muted-foreground tabular-nums font-medium">{s.count}</td>
                        <td className="py-3 px-4 text-muted-foreground tabular-nums">{pct}%</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-16 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full bg-purple-500"
                                style={{ width: `${Math.min(qualRate, 100)}%` }}
                              />
                            </div>
                            <span className="text-muted-foreground tabular-nums text-xs">{qualRate}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="md:hidden space-y-2.5">
              {sourceRows.map((s, i) => {
                const pct = totalSourceLeads > 0 ? Math.round((s.count / totalSourceLeads) * 100) : 0;
                const qualRate = data.totalLeads > 0 && s.count > 0
                  ? Math.round((data.qualifiedLeads / data.totalLeads) * (s.count / totalSourceLeads) * 100)
                  : 0;
                return (
                  <div
                    key={s.source}
                    className="rounded-xl border border-border bg-white p-3.5 font-sans"
                  >
                    <div className="flex items-center gap-2 mb-2.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: COLORS[i % COLORS.length] }}
                      />
                      <span className="font-medium text-foreground text-sm truncate">{s.displaySource}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">Leads</div>
                        <div className="text-foreground tabular-nums font-semibold text-sm">{s.count}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">% Total</div>
                        <div className="text-foreground tabular-nums font-semibold text-sm">{pct}%</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">Qual. Rate</div>
                        <div className="flex items-center gap-1.5">
                          <div className="h-1.5 flex-1 min-w-0 bg-muted rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full bg-purple-500"
                              style={{ width: `${Math.min(qualRate, 100)}%` }}
                            />
                          </div>
                          <span className="text-foreground tabular-nums text-xs font-semibold">{qualRate}%</span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </ChartCardWrapper>
        </motion.div>
      )}

      {/* Bottom-of-page summaries — collapsed-by-default accordion on
          mobile so the page doesn't end in an endless scroll; inline
          on sm+ where vertical space isn't a concern. (Task #199) */}
      <div className="sm:hidden">
        <Accordion type="multiple" className="space-y-3">
          <AccordionItem
            value="learning-loop"
            className="border border-border rounded-2xl bg-white shadow-sm overflow-hidden"
          >
            <AccordionTrigger className="px-4 py-3 hover:no-underline text-sm font-semibold text-foreground">
              Learning Loop
            </AccordionTrigger>
            <AccordionContent className="px-4 pb-4">
              <LearningLoopInsights dateRange={dateRange} />
            </AccordionContent>
          </AccordionItem>
          <AccordionItem
            value="monthly"
            className="border border-border rounded-2xl bg-white shadow-sm overflow-hidden"
          >
            <AccordionTrigger className="px-4 py-3 hover:no-underline text-sm font-semibold text-foreground">
              Monthly Summary
            </AccordionTrigger>
            <AccordionContent className="px-4 pb-4">
              <MonthlySummary />
            </AccordionContent>
          </AccordionItem>
          <AccordionItem
            value="weekly"
            className="border border-border rounded-2xl bg-white shadow-sm overflow-hidden"
          >
            <AccordionTrigger className="px-4 py-3 hover:no-underline text-sm font-semibold text-foreground">
              Weekly Summary
            </AccordionTrigger>
            <AccordionContent className="px-4 pb-4">
              <WeeklySummary />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>
      <div className="hidden sm:contents">
        <LearningLoopInsights dateRange={dateRange} />
        <MonthlySummary />
        <WeeklySummary />
      </div>
      </>)}
    </motion.div>
  );
}

interface FunnelStageRow {
  stage: { key: string; label: string; color: string };
  i: number;
  count: number;
  prevCount: number;
  conversionRate: number;
  widthPct: number;
}

function FunnelStages({
  stages,
  totalFunnel,
}: {
  stages: FunnelStageRow[];
  totalFunnel: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const mobileVisible = expanded ? stages : stages.slice(0, 3);
  const hiddenCount = stages.length - 3;

  const renderRow = (row: FunnelStageRow) => {
    const { stage, i, count, prevCount, conversionRate, widthPct } = row;
    return (
      <div key={stage.key}>
        {i > 0 && count > 0 && prevCount > 0 && (
          <div className="flex items-center gap-2 py-1 pl-6">
            <ArrowRight className="h-3 w-3 text-muted-foreground/60" />
            <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              {conversionRate}% conversion
            </span>
          </div>
        )}
        <motion.div
          className="font-sans"
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.35, delay: 0.4 + i * 0.05 }}
        >
          <div className="flex justify-between text-sm mb-1.5">
            <span className="text-foreground font-medium flex items-center gap-2">
              <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: stage.color }} />
              {stage.label}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {count}
              <span className="text-muted-foreground/70 ml-1">
                ({totalFunnel ? Math.round((count / totalFunnel) * 100) : 0}% of total)
              </span>
            </span>
          </div>
          <div className="h-2.5 bg-muted rounded-full overflow-hidden">
            <motion.div
              className="h-full rounded-full"
              style={{ background: `linear-gradient(90deg, ${stage.color}, ${stage.color}cc)` }}
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(widthPct, count > 0 ? 4 : 0)}%` }}
              transition={{ duration: 0.8, delay: 0.5 + i * 0.05, ease: [0.25, 0.46, 0.45, 0.94] as const }}
            />
          </div>
        </motion.div>
      </div>
    );
  };

  return (
    <>
      {/* Mobile: top 3 stages + "View full funnel" expand. (Task #199) */}
      <div className="sm:hidden space-y-1">
        {mobileVisible.map(renderRow)}
        {!expanded && hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="mt-3 w-full text-center text-xs font-medium text-blue-600 hover:text-blue-700 py-2 rounded-lg hover:bg-blue-50 transition-colors"
          >
            View full funnel ({hiddenCount} more stages) →
          </button>
        )}
      </div>
      {/* sm+: full funnel always visible. */}
      <div className="hidden sm:block space-y-1">
        {stages.map(renderRow)}
      </div>
    </>
  );
}
