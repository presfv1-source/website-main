"use client";

import { useState, useTransition, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  Shield,
  Play,
  Trash2,
  CalendarPlus,
  Sparkles,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Phone,
  Users,
  Repeat,
  ShieldCheck,
  BarChart2,
  Download,
  PauseCircle,
  FlaskConical,
} from "lucide-react";
import { DetailCard } from "@/components/app/DetailCard";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { ChecklistItem, TrustCenterReport, TrustCenterSection } from "@/lib/trust-center/signals";
import { BROKER_STATUS_META } from "@/lib/trust-center/copy-map";
import type { BrokerStatus } from "@/lib/trust-center/copy-map";
import type { PilotReadinessReport } from "@/lib/pilot-readiness";

const LAST_SIM_RESULT_KEY = "lh.trustCenter.lastSimResult";

interface SimulatorResult {
  leadId: string;
  phone: string;
  timeline: Array<{ step: string; at: string; detail?: string }>;
  pipelineResult: { success: boolean; error?: string };
  task: {
    id: string;
    taskType: string;
    agentId: string | null;
    deadline: string | null;
    escalationAt: string | null;
    status: string;
  } | null;
  calendarEvent?: {
    id: string;
    htmlLink: string | null;
    startTime: string;
    endTime: string;
  };
  savedAt?: string;
}

interface ComplianceData {
  optedOut30Days: number;
  optedOut90Days: number;
  gateBlocked30Days: number;
  stopKeywords30Days: number;
}

interface TrustCenterClientProps {
  initialReport: TrustCenterReport;
  initialPilotReport: PilotReadinessReport;
  canRunSimulator: boolean;
  canControlPilot?: boolean;
  initialSendTestTrafficToRealNumbers?: boolean;
}

const SECTION_ICONS: Record<string, typeof Shield> = {
  lead_sources: BarChart2,
  text_messaging: MessageSquare,
  voice_assistant: Phone,
  team_assignment: Users,
  follow_up_protection: Repeat,
  texting_permission: ShieldCheck,
  reports: FlaskConical,
};

const STATUS_ICON: Record<BrokerStatus, typeof CheckCircle2> = {
  ready: CheckCircle2,
  needs_setup: XCircle,
  needs_attention: AlertTriangle,
  paused: PauseCircle,
  test_mode: FlaskConical,
};

function StatusBadge({ status, size = "md" }: { status: BrokerStatus; size?: "sm" | "md" }) {
  const meta = BROKER_STATUS_META[status];
  const Icon = STATUS_ICON[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full font-medium",
        meta.bg,
        meta.color,
        size === "sm" ? "text-[10px] px-2 py-0.5 gap-0.5" : "text-xs px-2.5 py-1",
      )}
    >
      <Icon className={size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3"} />
      {meta.label}
    </span>
  );
}

function ChecklistRow({ item }: { item: ChecklistItem }) {
  const meta = BROKER_STATUS_META[item.status];
  const Icon = STATUS_ICON[item.status];
  const [advOpen, setAdvOpen] = useState(false);

  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border bg-white p-4",
        item.status === "needs_setup" ? "border-red-100" : "border-[#f0f0f0]",
        item.status === "needs_attention" ? "border-amber-100" : "",
      )}
    >
      <div className={cn("shrink-0 rounded-lg p-2 ring-1", meta.bg, meta.ring)}>
        <Icon className={cn("h-4 w-4", meta.color)} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <h4 className="text-sm font-semibold text-[#111]">{item.label}</h4>
          <StatusBadge status={item.status} size="sm" />
        </div>
        <p className="text-sm text-[#666] mt-0.5">{item.detail}</p>
        {item.status !== "ready" && item.remediation && (
          <p className="text-xs text-[#999] mt-1.5">
            <span className="font-medium text-[#666]">Fix: </span>
            {item.remediation}
          </p>
        )}
        {item.href && item.status !== "ready" && (
          <Link
            href={item.href}
            className="inline-block mt-1.5 text-xs font-medium text-blue-600 hover:underline"
          >
            Open settings →
          </Link>
        )}
        {item.vendorNote && (
          <div className="mt-2">
            <button
              type="button"
              className="inline-flex items-center gap-1 text-[10px] text-[#bbb] hover:text-[#888]"
              onClick={() => setAdvOpen((v) => !v)}
            >
              Advanced details
              {advOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </button>
            {advOpen && (
              <p className="mt-1 text-[11px] font-mono text-[#aaa]">{item.vendorNote}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SectionCard({
  section,
  children,
}: {
  section: TrustCenterSection;
  children?: React.ReactNode;
}) {
  const Icon = SECTION_ICONS[section.id] ?? Shield;
  const meta = BROKER_STATUS_META[section.sectionStatus];

  const statusBadgeClass = cn(
    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1",
    meta.bg,
    meta.color,
    meta.ring,
  );

  return (
    <DetailCard
      title={section.title}
      icon={<Icon className={cn("h-4 w-4", meta.color)} />}
      accentColor={
        section.sectionStatus === "ready"
          ? "green"
          : section.sectionStatus === "needs_setup"
          ? "rose"
          : section.sectionStatus === "paused"
          ? "amber"
          : section.sectionStatus === "test_mode"
          ? "blue"
          : "amber"
      }
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          {section.description && (
            <p className="text-xs text-[#888]">{section.description}</p>
          )}
          <span
            className={statusBadgeClass}
            data-testid={`section-status-${section.id}`}
            aria-label={`${section.title} status: ${meta.label}`}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", meta.dotColor)} />
            {meta.label}
          </span>
        </div>
        {section.items.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {section.items.map((item) => (
              <ChecklistRow key={item.id} item={item} />
            ))}
          </div>
        )}
        {children}
      </div>
    </DetailCard>
  );
}

function ComplianceCard() {
  const [data, setData] = useState<ComplianceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [csvLoading, setCsvLoading] = useState(false);

  useEffect(() => {
    fetch("/api/trust-center/compliance", { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.success) setData(d.data as ComplianceData);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function downloadCsv() {
    setCsvLoading(true);
    try {
      const res = await fetch("/api/trust-center/compliance?csv=1", {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to download");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `opted-out-leads-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to download CSV");
    } finally {
      setCsvLoading(false);
    }
  }

  return (
    <div
      data-testid="compliance-card"
      className="rounded-xl border border-[#f0f0f0] bg-[#fafafa] p-4"
    >
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-sm font-semibold text-[#111]">Compliance Overview</h4>
        <Button
          variant="outline"
          size="sm"
          onClick={downloadCsv}
          disabled={csvLoading}
          className="h-7 text-xs"
        >
          <Download className="h-3 w-3 mr-1.5" />
          {csvLoading ? "Exporting…" : "Export CSV"}
        </Button>
      </div>

      {loading ? (
        <p className="text-xs text-[#aaa]">Loading compliance data…</p>
      ) : !data ? (
        <p className="text-xs text-[#aaa]">Compliance data unavailable.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <ComplianceStat
            label="Opt-outs (30 d)"
            value={data.optedOut30Days}
            alert={data.optedOut30Days > 5}
          />
          <ComplianceStat
            label="Opt-outs (90 d)"
            value={data.optedOut90Days}
            alert={data.optedOut90Days > 10}
          />
          <ComplianceStat
            label="Blocked sends (30 d)"
            value={data.gateBlocked30Days}
            alert={data.gateBlocked30Days > 0}
          />
          <ComplianceStat
            label="STOP keywords (30 d)"
            value={data.stopKeywords30Days}
            alert={data.stopKeywords30Days > 0}
          />
        </div>
      )}
    </div>
  );
}

function ComplianceStat({
  label,
  value,
  alert,
}: {
  label: string;
  value: number;
  alert: boolean;
}) {
  return (
    <div className="rounded-lg border border-[#eee] bg-white p-3 text-center">
      <div
        className={cn(
          "text-2xl font-bold tabular-nums",
          alert ? "text-amber-600" : "text-[#111]",
        )}
      >
        {value}
      </div>
      <div className="text-[10px] text-[#888] mt-0.5 leading-tight">{label}</div>
    </div>
  );
}

function ScoreRing({ score, status }: { score: number; status: TrustCenterReport["status"] }) {
  const radius = 60;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - score / 100);
  const ringColor =
    status === "ready"
      ? "stroke-emerald-500"
      : status === "almost_ready"
      ? "stroke-amber-500"
      : "stroke-red-500";

  return (
    <div className="relative w-[160px] h-[160px]">
      <svg className="w-full h-full -rotate-90" viewBox="0 0 140 140">
        <circle cx="70" cy="70" r={radius} fill="none" strokeWidth="10" className="stroke-[#f0f0f0]" />
        <circle
          cx="70"
          cy="70"
          r={radius}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={cn("transition-all duration-700", ringColor)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl font-bold text-[#111] tabular-nums">{score}</span>
        <span className="text-[11px] uppercase tracking-wide text-[#999] mt-1">setup</span>
      </div>
    </div>
  );
}

function PilotDecisionCard({
  report,
  canControlPilot,
  actionRunning,
  onAction,
}: {
  report: PilotReadinessReport;
  canControlPilot: boolean;
  actionRunning: boolean;
  onAction: (action: "pause" | "resume") => void;
}) {
  const ready = report.decision === "monitored_pilot";
  const paused = report.decision === "paused";
  const tone = ready
    ? "border-emerald-200 bg-emerald-50"
    : paused
      ? "border-slate-200 bg-slate-50"
      : "border-red-200 bg-red-50";
  const badge = ready
    ? "bg-emerald-700 text-white"
    : paused
      ? "bg-slate-700 text-white"
      : "bg-red-700 text-white";
  const label = ready ? "READY FOR ONE MONITORED PILOT" : paused ? "PILOT PAUSED" : "PILOT BLOCKED";

  return (
    <section aria-live="polite" aria-labelledby="pilot-decision-title" className={cn("rounded-2xl border p-4 sm:p-6", tone)}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <span className={cn("inline-flex rounded-full px-3 py-1 text-[11px] font-bold tracking-wide", badge)}>
            {label}
          </span>
          <h2 id="pilot-decision-title" className="mt-3 text-xl font-semibold text-foreground">
            Monitored pilot decision
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{report.summary}</p>
          <p className="mt-2 text-xs font-medium text-foreground">
            {report.passed} of {report.total} required evidence gates passed
          </p>
        </div>
        {canControlPilot && (
          paused ? (
            <Button
              type="button"
              onClick={() => onAction("resume")}
              disabled={actionRunning || !report.resumeAllowed}
              className="min-h-11 shrink-0 bg-[#111] px-4 text-white hover:bg-[#2a2a2a]"
              title={!report.resumeAllowed ? "Complete every required gate before resuming" : undefined}
            >
              <Play className="mr-2 h-4 w-4" />
              Resume monitored pilot
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => onAction("pause")}
              disabled={actionRunning}
              className="min-h-11 shrink-0 border-slate-300 bg-white px-4 text-slate-800"
            >
              <PauseCircle className="mr-2 h-4 w-4" />
              Pause pilot safely
            </Button>
          )
        )}
      </div>

      <div className="mt-5 grid gap-3">
        {report.gates.map((item, index) => {
          const passed = item.status === "pass";
          const GateIcon = passed ? CheckCircle2 : item.status === "paused" ? PauseCircle : XCircle;
          return (
            <div key={item.id} className="rounded-xl border border-white/80 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
              <div className="flex items-start gap-3">
                <div className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", passed ? "bg-emerald-50 text-emerald-700" : item.status === "paused" ? "bg-slate-100 text-slate-600" : "bg-red-50 text-red-700")}>
                  <GateIcon className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-foreground">{index + 1}. {item.title}</h3>
                    <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide", passed ? "bg-emerald-50 text-emerald-700" : item.status === "paused" ? "bg-slate-100 text-slate-600" : "bg-red-50 text-red-700")}>
                      {passed ? "Passed" : item.status === "paused" ? "Paused" : "Blocked"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{item.detail}</p>
                  {!passed && (
                    <div className="mt-3 rounded-lg bg-muted/40 p-3 text-xs">
                      <p><span className="font-semibold text-foreground">Why it matters:</span> <span className="text-muted-foreground">{item.why}</span></p>
                      <p className="mt-1"><span className="font-semibold text-foreground">Next action:</span> <span className="text-muted-foreground">{item.nextAction}</span></p>
                      {item.href && (
                        <Link href={item.href} className="mt-2 inline-flex min-h-11 items-center font-semibold text-blue-700 hover:underline">
                          Open the right screen <span aria-hidden="true" className="ml-1">→</span>
                        </Link>
                      )}
                    </div>
                  )}
                  <dl className="mt-3 grid gap-1 text-[11px] text-muted-foreground sm:grid-cols-3">
                    <div><dt className="inline font-semibold text-foreground">Owner: </dt><dd className="inline">{item.owner}</dd></div>
                    <div><dt className="inline font-semibold text-foreground">Due: </dt><dd className="inline">{item.due}</dd></div>
                    <div><dt className="inline font-semibold text-foreground">Evidence: </dt><dd className="inline">{item.evidenceAt ? new Date(item.evidenceAt).toLocaleString() : "Not recorded"}</dd></div>
                  </dl>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {report.latestTask && (
        <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">Latest controlled outcome</p>
          <p className="mt-1 text-sm text-blue-950">
            {report.latestTask.leadName}: {report.latestTask.taskType ?? "no task"} · owner {report.latestTask.taskOwner} · due {report.latestTask.dueAt ? new Date(report.latestTask.dueAt).toLocaleString() : "not set"}
          </p>
          <Link href={`/app/leads/${report.latestTask.leadId}`} className="mt-2 inline-flex min-h-11 items-center text-xs font-semibold text-blue-800 hover:underline">
            Review transcript and next action <span aria-hidden="true" className="ml-1">→</span>
          </Link>
        </div>
      )}

      {paused && !report.resumeAllowed && (
        <p className="mt-4 text-xs font-medium text-slate-700">
          Resume stays locked until every required gate passes. Inbound records continue to be kept; queued texts are held without consuming retries.
        </p>
      )}
    </section>
  );
}

function TestActivityPanel({
  canRunSimulator,
  lastResult,
  simRunning,
  cleanupRunning,
  calendarRunning,
  onRun,
  onCalendarTest,
  onCleanup,
}: {
  canRunSimulator: boolean;
  lastResult: SimulatorResult | null;
  simRunning: boolean;
  cleanupRunning: boolean;
  calendarRunning: boolean;
  onRun: () => void;
  onCalendarTest: () => void;
  onCleanup: () => void;
}) {
  if (!canRunSimulator) return null;

  return (
    <div data-testid="test-activity-panel" className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={onRun}
          disabled={simRunning || cleanupRunning || calendarRunning}
          className="h-9 px-4 text-sm bg-[#111] hover:bg-[#222] text-white"
        >
          <Play className="h-3.5 w-3.5 mr-2" />
          {simRunning ? "Running test lead…" : "Run a test lead"}
        </Button>
        <Button
          variant="outline"
          onClick={onCalendarTest}
          disabled={simRunning || cleanupRunning || calendarRunning}
          className="h-9 px-4 text-sm"
        >
          <CalendarPlus className="h-3.5 w-3.5 mr-2" />
          {calendarRunning ? "Creating appointment..." : "Create Calendar test"}
        </Button>
        <Button
          variant="outline"
          onClick={onCleanup}
          disabled={simRunning || cleanupRunning || calendarRunning}
          className="h-9 px-4 text-sm border-red-200 text-red-700 hover:bg-red-50"
        >
          <Trash2 className="h-3.5 w-3.5 mr-2" />
          {cleanupRunning ? "Cleaning up…" : "Clean up test leads"}
        </Button>
      </div>

      {lastResult && (
        <div className="rounded-xl border border-[#eee] bg-[#fafafa] p-4">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <div>
              <p className="text-sm font-semibold text-[#111]">Last test run</p>
              <p className="text-xs text-[#888] font-mono mt-0.5">
                lead {lastResult.leadId.slice(0, 8)} · {lastResult.phone}
                {lastResult.savedAt && (
                  <span className="ml-2 text-[#bbb]">
                    saved {new Date(lastResult.savedAt).toLocaleString()}
                  </span>
                )}
              </p>
            </div>
            {lastResult.task ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                Task {lastResult.task.taskType} created
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
                <XCircle className="h-3 w-3" />
                No task created
              </span>
            )}
          </div>

          {lastResult.calendarEvent?.htmlLink && (
            <div className="mb-3 rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs">
              <p className="font-semibold text-blue-900">Google Calendar event created</p>
              <a
                href={lastResult.calendarEvent.htmlLink}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex text-blue-700 hover:text-blue-900"
              >
                Open event in Google Calendar
              </a>
            </div>
          )}

          <div className="space-y-1">
            <p className="text-[10px] uppercase tracking-wide text-[#bbb] mb-2">Timeline</p>
            <ol className="space-y-1.5">
              {lastResult.timeline.map((evt, i) => (
                <li key={i} className="text-xs text-[#666] flex items-start gap-2">
                  <span className="font-mono text-[#bbb] w-3 text-center shrink-0">{i + 1}</span>
                  <div>
                    <span className="font-medium text-[#222]">{evt.step}</span>
                    {evt.detail && <span className="text-[#888]"> — {evt.detail}</span>}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}

export function TrustCenterClient({ initialReport, initialPilotReport, canRunSimulator, canControlPilot = false, initialSendTestTrafficToRealNumbers = false }: TrustCenterClientProps) {
  const router = useRouter();
  const [report, setReport] = useState<TrustCenterReport>(initialReport);
  const [pilotReport, setPilotReport] = useState<PilotReadinessReport>(initialPilotReport);
  const [isRefreshing, startRefresh] = useTransition();
  const [simRunning, setSimRunning] = useState(false);
  const [cleanupRunning, setCleanupRunning] = useState(false);
  const [calendarRunning, setCalendarRunning] = useState(false);
  const [lastResult, setLastResult] = useState<SimulatorResult | null>(null);
  const [sendTestToReal, setSendTestToReal] = useState(initialSendTestTrafficToRealNumbers);
  const [updatingTestTraffic, setUpdatingTestTraffic] = useState(false);
  const [pilotActionRunning, setPilotActionRunning] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LAST_SIM_RESULT_KEY);
      if (saved) {
        setLastResult(JSON.parse(saved) as SimulatorResult);
      }
    } catch {
    }
  }, []);

  const persistResult = useCallback((result: SimulatorResult) => {
    const withTs = { ...result, savedAt: new Date().toISOString() };
    setLastResult(withTs);
    try {
      localStorage.setItem(LAST_SIM_RESULT_KEY, JSON.stringify(withTs));
    } catch {
    }
  }, []);

  function refresh() {
    startRefresh(async () => {
      try {
        const [trustRes, pilotRes] = await Promise.all([
          fetch("/api/trust-center", { credentials: "include", cache: "no-store" }),
          fetch("/api/pilot-readiness", { credentials: "include", cache: "no-store" }),
        ]);
        const [trustData, pilotData] = await Promise.all([trustRes.json(), pilotRes.json()]);
        if (trustRes.ok && trustData.success) setReport(trustData.data as TrustCenterReport);
        else toast.error(trustData.error?.message ?? "Failed to refresh setup checks");
        if (pilotRes.ok && pilotData.success) setPilotReport(pilotData.data as PilotReadinessReport);
        else toast.error(pilotData.error?.message ?? pilotData.error ?? "Failed to refresh pilot checks");
      } catch {
        toast.error("Failed to refresh");
      }
      router.refresh();
    });
  }

  async function pilotAction(action: "pause" | "resume") {
    const prompt = action === "pause"
      ? "Pause automated texting and lead routing? Existing leads, transcripts, tasks, and opt-outs will be preserved."
      : "Resume the monitored pilot? Every evidence gate will be checked again first.";
    if (!confirm(prompt)) return;
    setPilotActionRunning(true);
    try {
      const res = await fetch("/api/pilot-readiness", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          confirm: action === "pause" ? "PAUSE_MONITORED_PILOT" : "RESUME_MONITORED_PILOT",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message ?? data.error ?? "Pilot state could not be changed");
      }
      setPilotReport(data.data as PilotReadinessReport);
      toast.success(action === "pause" ? "Pilot paused safely" : "Monitored pilot resumed");
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Pilot state could not be changed");
    } finally {
      setPilotActionRunning(false);
    }
  }

  async function runSimulator() {
    setSimRunning(true);
    try {
      const res = await fetch("/api/owner/test-lead", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "RUN_TEST_LEAD" }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        persistResult(data.data as SimulatorResult);
        toast.success("Test lead complete — accountability task created");
        refresh();
      } else {
        toast.error(data.error?.message ?? "Simulator failed");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Simulator failed");
    } finally {
      setSimRunning(false);
    }
  }

  async function createCalendarVerificationAppointment() {
    setCalendarRunning(true);
    try {
      const res = await fetch("/api/owner/qa/calendar-verification-appointment", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "CREATE_CALENDAR_TEST_APPOINTMENT" }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        persistResult(data.data as SimulatorResult);
        toast.success("Calendar test appointment created");
        refresh();
      } else {
        toast.error(data.error?.message ?? "Calendar test failed");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Calendar test failed");
    } finally {
      setCalendarRunning(false);
    }
  }

  async function cleanup() {
    if (!confirm("Delete every test lead (and their messages/tasks) for this brokerage?")) return;
    setCleanupRunning(true);
    try {
      const res = await fetch("/api/owner/test-lead", {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(`Cleaned up ${data.data.removed} test lead${data.data.removed === 1 ? "" : "s"}`);
        setLastResult(null);
        try { localStorage.removeItem(LAST_SIM_RESULT_KEY); } catch { }
        refresh();
      } else {
        toast.error(data.error?.message ?? "Cleanup failed");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Cleanup failed");
    } finally {
      setCleanupRunning(false);
    }
  }

  async function toggleSendTestToReal(enabled: boolean) {
    setUpdatingTestTraffic(true);
    try {
      const res = await fetch("/api/trust-center", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sendTestTrafficToRealNumbers: enabled }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSendTestToReal(enabled);
        toast.success(enabled ? "Test traffic will reach real numbers" : "Test traffic sandboxed to simulator range");
      } else {
        toast.error(data.error?.message ?? "Failed to update setting");
      }
    } catch {
      toast.error("Failed to update setting");
    } finally {
      setUpdatingTestTraffic(false);
    }
  }

  const statusCopy =
    report.status === "ready"
      ? "Core setup items are complete."
      : report.status === "almost_ready"
      ? "Core setup is almost complete."
      : "Core setup still needs attention.";

  const readyCount = report.items.filter((i) => i.status === "ready" || i.status === "test_mode").length;

  return (
    <div className="-m-4 sm:-m-6 lg:-m-8 min-h-screen bg-[#fafafa]">
      <div className="border-b border-[#e8e8e8] bg-white">
        <div className="max-w-5xl mx-auto px-6 sm:px-8 lg:px-10 pt-8 pb-6">
          <Link
            href="/app/settings"
            className="inline-flex items-center gap-1.5 text-xs text-[#888] hover:text-[#222]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Settings
          </Link>
          <div className="mt-3 flex items-center gap-3">
            <Shield className="h-6 w-6 text-blue-600" />
            <h1 className="text-3xl font-bold text-[#111] tracking-tight">Trust Center</h1>
          </div>
          <p className="text-sm text-[#888] mt-2 max-w-2xl">
            Is LeadHandler ready to safely handle your real leads? Everything you need to check is below.
          </p>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-6 sm:px-8 lg:px-10 py-8 sm:py-10 space-y-6">
        <PilotDecisionCard
          report={pilotReport}
          canControlPilot={canControlPilot}
          actionRunning={pilotActionRunning}
          onAction={pilotAction}
        />

        <DetailCard
          title="Setup progress"
          icon={<Sparkles className="h-4 w-4 text-blue-500" />}
          accentColor="blue"
          headerAction={
            <Button
              variant="outline"
              size="sm"
              onClick={refresh}
              disabled={isRefreshing}
              className="h-8 text-xs"
            >
              <RefreshCw className={cn("h-3.5 w-3.5 mr-1.5", isRefreshing && "animate-spin")} />
              Refresh
            </Button>
          }
        >
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
              <ScoreRing score={report.score} status={report.status} />
            <div className="flex-1 min-w-0">
              <p className="text-base font-semibold text-[#111]">{statusCopy.replace(/'/g, "\u2019")}</p>
              <p className="text-sm text-[#666] mt-1">
                This score helps finish configuration. It does not override the evidence-based pilot decision above.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
                  <XCircle className="h-3 w-3" />
                  {report.itemsFailing} needs setup
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
                  <AlertTriangle className="h-3 w-3" />
                  {report.itemsWarning} needs attention
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" />
                  {readyCount} ready
                </span>
                {report.a2pLiveStatus === "degraded" && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                    <Info className="h-3 w-3" />
                    Texting approval: estimated (provider offline)
                  </span>
                )}
              </div>
            </div>
          </div>
        </DetailCard>

        {report.sections.map((section) => {
          if (section.id === "texting_permission") {
            return (
              <div id="consent" className="scroll-mt-6" key={section.id} data-testid={`section-${section.id}`}>
                <SectionCard section={section}>
                  <ComplianceCard />
                </SectionCard>
              </div>
            );
          }

          if (section.id === "reports") {
            return (
              <div id="controlled-test" className="scroll-mt-6" key={section.id} data-testid={`section-${section.id}`}>
                <SectionCard section={section}>
                  {canRunSimulator && (
                    <div className="mt-2 space-y-4">
                      <p className="text-xs text-[#888]">
                        Runs a fake inbound text → AI offers two slots → reply selects one → accountability
                        task is created and routed. Texts are sandboxed and never reach a real device.
                      </p>
                      {canControlPilot && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex items-start gap-3">
                          <FlaskConical className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <p className="text-[13px] font-semibold text-amber-900">Send test traffic to real numbers</p>
                            <p className="text-[11px] text-amber-700 mt-0.5">
                              When enabled, SMS from test leads will reach real phone numbers instead of the sandbox range.
                              Only enable this for explicit end-to-end testing with your own number.
                            </p>
                          </div>
                          <Switch
                            checked={sendTestToReal}
                            onCheckedChange={toggleSendTestToReal}
                            disabled={updatingTestTraffic}
                            aria-label="Send test traffic to real numbers"
                          />
                        </div>
                      )}
                      <TestActivityPanel
                        canRunSimulator={canRunSimulator}
                        lastResult={lastResult}
                        simRunning={simRunning}
                        cleanupRunning={cleanupRunning}
                        calendarRunning={calendarRunning}
                        onRun={runSimulator}
                        onCalendarTest={createCalendarVerificationAppointment}
                        onCleanup={cleanup}
                      />
                    </div>
                  )}
                </SectionCard>
              </div>
            );
          }

          return (
            <div
              id={section.id === "text_messaging" ? "delivery" : undefined}
              className={section.id === "text_messaging" ? "scroll-mt-6" : undefined}
              key={section.id}
              data-testid={`section-${section.id}`}
            >
              <SectionCard section={section} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
