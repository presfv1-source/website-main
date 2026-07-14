"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity as ActivityIcon,
  AlertTriangle,
  ArrowLeft,
  Bot,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Phone,
  PhoneCall,
  Sparkles,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getCanonicalLeadState,
  getLeadDisplay,
  type CanonicalStateLead,
} from "@/lib/leads/canonical-state";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  buildCommandSummary,
  TONE_BORDER,
  TONE_BG,
  TONE_ICON_BG,
  type CommandSummary,
} from "@/lib/ui/labels";
import { formatRelativePast } from "@/lib/ui/relative-time";
import type { NbaAction } from "@/lib/nba/engine";
import { triggerAiFollowUp } from "@/lib/leads/ai-follow-up-client";
import { toast } from "sonner";
import { MessagesThread, type ThreadMessage } from "./MessagesThread";
import { MessageComposer } from "./MessageComposer";
import { AssignAgentControl } from "./AssignAgentControl";
import { RescheduleDialog } from "@/components/app/RescheduleDialog";
import { formatSource } from "@/lib/sms/formatters";
import { buildLeadOperatingState, type LeadOperatingState } from "@/lib/leads/operating-state";
import { humanizeIntent } from "@/lib/humanize-status";

export interface LeadForScreen extends CanonicalStateLead {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  source?: string | null;
  assignedAgentName?: string | null;
  intent?: string | null;
  timeline?: string | null;
  budget?: string | null;
  area?: string | null;
  financing?: string | null;
  nextStep?: string | null;
  aiScore?: number | null;
  isTest?: boolean;
  latestInboundBody?: string | null;
  latestInboundAt?: string | null;
  missingFields?: string[];
}

export interface ActivityItem {
  id: string;
  type: string;
  actor: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

type CanonicalState = ReturnType<typeof getCanonicalLeadState>;

interface MenuAction {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  disabled?: boolean;
  danger?: boolean;
}

export function LeadDetailScreen({
  lead,
  messages,
  activity = [],
  isOwner,
  technicalDetails,
}: {
  lead: LeadForScreen;
  messages: ThreadMessage[];
  activity?: ActivityItem[];
  isOwner: boolean;
  technicalDetails?: ReactNode;
  demoEnabled?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [aiSending, setAiSending] = useState(false);
  const [markingDead, setMarkingDead] = useState(false);
  const [markingFollowedUp, setMarkingFollowedUp] = useState(false);
  const [assignOpenSignal, setAssignOpenSignal] = useState(0);
  const assignActionHandledRef = useRef(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [, startTransition] = useTransition();

  const display = getLeadDisplay(lead);
  const canonicalState = getCanonicalLeadState(lead);
  const optedOut = lead.optedOut === true;
  const closed = canonicalState === "DEAD" || canonicalState === "COMPLETED";
  const messagingPausedReason = optedOut
    ? "This lead opted out. Outbound messaging is paused."
    : closed
      ? "Messaging is paused because this lead is closed."
      : null;

  const latestMessage = messages.at(-1) ?? null;
  const latestLeadReply =
    lead.latestInboundAt ??
    messages
      .filter((m) => m.direction === "in")
      .map((m) => m.createdAt)
      .at(-1) ??
    null;
  const latestOutboundAt =
    messages
      .filter((m) => m.direction === "out")
      .map((m) => m.createdAt)
      .at(-1) ??
    null;
  const operating = buildLeadOperatingState({
    ...lead,
    assignedAgentName: lead.assignedAgentName ?? null,
    latestInboundAt: latestLeadReply,
    latestOutboundAt,
  });

  // Same source of truth as the ISA state box — keeps the hero banner from
  // contradicting the qualification gates (see LeadDrawer for the same rule).
  const summary = buildCommandSummary({
    canonicalState,
    nbaAction: (lead.nbaAction as NbaAction | null) ?? null,
    hasAssignedAgent: !!lead.assignedAgentId,
    agentName: lead.assignedAgentName,
    missingFields: operating.missingQualificationFields,
  });

  const snapshot: { label: string; value: string; emphasis?: boolean }[] = [
    { label: "Intent", value: formatIntent(lead.intent) ?? "Not captured" },
    { label: "Timeline", value: formatFactValue(lead.timeline) },
    { label: "Budget", value: formatFactValue(lead.budget) },
    { label: "Area", value: formatFactValue(lead.area) },
    { label: "Financing", value: formatFactValue(lead.financing) },
    {
      label: "Assigned Agent",
      value: lead.assignedAgentName ?? "Unassigned",
      emphasis: !!lead.assignedAgentName,
    },
    { label: "Next Step", value: lead.nextStep ?? "Needs follow-up" },
  ];

  const quickFacts = [
    {
      label: "Owner",
      value: lead.assignedAgentName ?? summary.ownerLabel ?? "AI assistant",
      emphasis: !!lead.assignedAgentName,
    },
    {
      label: "Last lead reply",
      value: latestLeadReply ? formatRelative(latestLeadReply) : "No reply yet",
    },
    {
      label: "Intent",
      value: formatIntent(lead.intent) ?? "Not captured",
    },
    {
      label: "Next step",
      value: lead.nextStep ?? nextStepLabel(canonicalState, summary),
    },
  ];

  async function handleAiFollowUp() {
    if (aiSending) return;
    setAiSending(true);
    try {
      const result = await triggerAiFollowUp(lead.id);
      if (result.sent) {
        startTransition(() => router.refresh());
        scrollToConversation();
      }
    } finally {
      setAiSending(false);
    }
  }

  async function handleMarkFollowedUp() {
    if (markingFollowedUp) return;
    setMarkingFollowedUp(true);
    try {
      const res = await fetch(`/api/v2/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status: "qualified" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data?.error?.message ?? data?.error ?? "Couldn't update lead");
        return;
      }
      toast.success("Marked as followed up");
      startTransition(() => router.refresh());
    } catch {
      toast.error("Couldn't update lead");
    } finally {
      setMarkingFollowedUp(false);
    }
  }

  async function handleMarkDead() {
    if (markingDead) return;
    if (!confirm("Mark this lead as closed? This stops follow-up.")) return;
    setMarkingDead(true);
    try {
      const res = await fetch(`/api/v2/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status: "dead" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data?.error?.message ?? data?.error ?? "Couldn't close lead");
        return;
      }
      toast.success("Lead closed");
      startTransition(() => router.refresh());
    } catch {
      toast.error("Couldn't close lead");
    } finally {
      setMarkingDead(false);
    }
  }

  function scrollToConversation() {
    document
      .getElementById("lead-conversation")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function openAssignPicker() {
    setAssignOpenSignal((n) => n + 1);
    setTimeout(() => {
      document
        .getElementById("lead-assignment-anchor")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  }

  useEffect(() => {
    if (
      searchParams.get("action") !== "assign" ||
      !isOwner ||
      closed ||
      assignActionHandledRef.current
    ) {
      return;
    }
    assignActionHandledRef.current = true;
    openAssignPicker();
  }, [closed, isOwner, searchParams]);

  function handleSummaryCta() {
    switch (summary.ctaKey) {
      case "send_followup":
      case "return_to_ai":
      case "view_handoff":
        handleAiFollowUp();
        break;
      case "open_messages":
      case "review_conversation":
        scrollToConversation();
        break;
      case "reschedule":
        setRescheduleOpen(true);
        break;
      case "call_now":
        if (lead.phone) window.location.href = `tel:${lead.phone}`;
        break;
      case "assign_agent":
      case "reassign_agent":
        if (isOwner) openAssignPicker();
        else scrollToConversation();
        break;
      case "mark_dead":
        handleMarkDead();
        break;
      case "none":
      default:
        break;
    }
  }

  const assignmentAction =
    !closed &&
    (summary.ctaKey === "assign_agent" ||
      summary.ctaKey === "reassign_agent" ||
      canonicalState === "QUALIFIED" ||
      canonicalState === "COMMITTED_UNASSIGNED");

  const aiFollowUpAvailable =
    !optedOut &&
    !closed &&
    !assignmentAction &&
    summary.ctaKey !== "none";

  const menuActions: MenuAction[] = [];
  if (lead.phone) {
    menuActions.push({
      label: "Call lead",
      onClick: () => {
        window.location.href = `tel:${lead.phone}`;
      },
      icon: <Phone className="h-3.5 w-3.5" />,
    });
  }
  menuActions.push({
    label: "Open conversation",
    onClick: scrollToConversation,
    icon: <MessageSquare className="h-3.5 w-3.5" />,
  });
  if (!optedOut && !closed && aiFollowUpAvailable) {
    menuActions.push({
      label: aiSending ? "Sending..." : "AI follow-up",
      onClick: handleAiFollowUp,
      disabled: aiSending,
      icon: aiSending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Sparkles className="h-3.5 w-3.5" />
      ),
    });
  }
  if (isOwner && !closed) {
    menuActions.push({
      label: lead.assignedAgentId ? "Change agent" : "Assign agent",
      onClick: openAssignPicker,
      icon: <Users className="h-3.5 w-3.5" />,
    });
  }
  if (!closed) {
    menuActions.push({
      label: markingFollowedUp ? "Updating..." : "Mark followed up",
      onClick: handleMarkFollowedUp,
      disabled: markingFollowedUp,
      icon: markingFollowedUp ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <CheckCircle2 className="h-3.5 w-3.5" />
      ),
    });
    menuActions.push({
      label: markingDead ? "Closing..." : "Close lead",
      onClick: handleMarkDead,
      disabled: markingDead,
      danger: true,
      icon: markingDead ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <XCircle className="h-3.5 w-3.5" />
      ),
    });
  }

  const primaryDisabled =
    (summary.ctaKey === "assign_agent" || summary.ctaKey === "reassign_agent") &&
    !isOwner;

  return (
    <div className="min-h-[100dvh] bg-slate-50 md:min-h-0 md:bg-transparent">
      <RescheduleDialog
        open={rescheduleOpen}
        onOpenChange={setRescheduleOpen}
        leadId={lead.id}
        onRescheduled={() => startTransition(() => router.refresh())}
      />

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85 md:static md:rounded-xl md:border md:shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-2.5 sm:px-4">
          <Link
            href="/app/leads"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Back to leads"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>

          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-[18px] font-semibold leading-tight text-slate-950 sm:text-xl">
                {lead.name}
              </h1>
              {lead.isTest && (
                <span className="shrink-0 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                  Test
                </span>
              )}
            </div>
            <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-slate-500">
              <StatusPill tone={operating.tone === "ai" ? "info" : operating.tone}>
                {operating.currentStateLabel}
              </StatusPill>
              {lead.source && (
                <span className="truncate">via {formatSource(lead.source)}</span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {lead.phone && (
              <Button
                asChild
                size="icon"
                variant="outline"
                className="h-10 w-10 rounded-xl"
              >
                <a href={`tel:${lead.phone}`} aria-label="Call lead">
                  <Phone className="h-4 w-4" />
                </a>
              </Button>
            )}
            <MoreActionsDropdown actions={menuActions} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-3 px-3 py-3 pb-[calc(9rem+env(safe-area-inset-bottom,0px))] sm:px-4 md:px-0 md:pb-28">
        {display.note && (
          <div className="inline-flex w-full items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{display.note}</span>
          </div>
        )}

        <CommandPanel
          summary={summary}
          canonicalState={canonicalState}
          onPrimary={summary.ctaKey !== "none" ? handleSummaryCta : undefined}
          primaryDisabled={primaryDisabled}
          primaryLabel={primaryDisabled ? "Open conversation" : summary.ctaLabel}
          onPrimaryFallback={scrollToConversation}
          onConversation={scrollToConversation}
          latestMessage={latestMessage}
        />

        <QuickFacts facts={quickFacts} />

        <LeadOperatingPanel operating={operating} />

        <QualificationChecklist operating={operating} />

        <CommitmentAccountabilityPanel operating={operating} lead={lead} />

        <div id="lead-assignment-anchor">
          {isOwner && !closed && (
            <AssignAgentControl
              leadId={lead.id}
              fullWidth
              hideTrigger
              openSignal={assignOpenSignal}
              currentAgentId={lead.assignedAgentId ?? null}
            />
          )}
        </div>

        <ConversationPanel
          leadName={lead.name}
          assignedAgentName={lead.assignedAgentName ?? null}
          messages={messages}
          messagingPausedReason={messagingPausedReason}
          optedOut={optedOut}
          closed={closed}
        />

        <LeadSnapshotSection snapshot={snapshot} />

        <ActivitySection activity={activity} onOpenMessages={scrollToConversation} />

        {isOwner && technicalDetails && (
          <details className="rounded-xl border border-slate-200 bg-white shadow-sm group">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 [&::-webkit-details-marker]:hidden">
              Technical Details
              <ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-6 border-t border-slate-100 bg-slate-50/60 px-4 py-4">
              {technicalDetails}
            </div>
          </details>
        )}
      </main>

      <div className="fixed bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] left-0 right-0 z-40 border-t border-slate-200 bg-white/95 px-3 py-2 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur md:sticky md:bottom-0 md:left-auto md:right-auto md:border md:shadow-sm">
        <div className="mx-auto max-w-5xl">
          {messagingPausedReason ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
              {messagingPausedReason}
            </div>
          ) : (
            <MessageComposer leadId={lead.id} leadName={lead.name} compact />
          )}
        </div>
      </div>
    </div>
  );
}

function CommandPanel({
  summary,
  canonicalState,
  onPrimary,
  primaryDisabled,
  primaryLabel,
  onPrimaryFallback,
  onConversation,
  latestMessage,
}: {
  summary: CommandSummary;
  canonicalState: CanonicalState;
  onPrimary?: () => void;
  primaryDisabled: boolean;
  primaryLabel: string;
  onPrimaryFallback: () => void;
  onConversation: () => void;
  latestMessage: ThreadMessage | null;
}) {
  const icon = commandIcon(summary.tone);
  return (
    <section
      className={cn(
        "rounded-xl border p-3 shadow-sm sm:p-4",
        TONE_BG[summary.tone],
        TONE_BORDER[summary.tone],
      )}
    >
      <div className="flex gap-3">
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
            TONE_ICON_BG[summary.tone],
          )}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold leading-snug text-slate-950">
                {summary.headline}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {summary.description}
              </p>
            </div>
          </div>

          {latestMessage && (
            <p className="mt-2 line-clamp-2 rounded-lg bg-white/60 px-2.5 py-2 text-xs leading-relaxed text-slate-700">
              {latestMessage.direction === "in" ? "Latest from lead: " : "Latest sent: "}
              {latestMessage.body}
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {summary.ctaKey !== "none" && onPrimary && (
              <Button
                size="sm"
                onClick={primaryDisabled ? onPrimaryFallback : onPrimary}
                className="h-9 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
              >
                {primaryLabel}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={onConversation}
              className="h-9 rounded-lg bg-white/80 px-3 text-xs"
            >
              <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
              Conversation
            </Button>
            <span className="ml-auto hidden text-[11px] text-slate-500 sm:inline">
              {canonicalState ? summary.ownerLabel : "Lead"}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

function QuickFacts({
  facts,
}: {
  facts: { label: string; value: string; emphasis?: boolean }[];
}) {
  return (
    <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {facts.map((fact) => (
        <div
          key={fact.label}
          className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {fact.label}
          </p>
          <p
            className={cn(
              "mt-1 truncate text-sm font-medium",
              fact.emphasis ? "text-slate-950" : "text-slate-800",
            )}
          >
            {fact.value}
          </p>
        </div>
      ))}
    </section>
  );
}

function operatingToneClass(operating: LeadOperatingState): string {
  switch (operating.tone) {
    case "success":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "warn":
      return "border-amber-200 bg-amber-50 text-amber-700";
    case "danger":
      return "border-rose-200 bg-rose-50 text-rose-700";
    case "ai":
    case "info":
      return "border-blue-200 bg-blue-50 text-blue-700";
    default:
      return "border-slate-200 bg-slate-50 text-slate-700";
  }
}

function LeadOperatingPanel({ operating }: { operating: LeadOperatingState }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Lead status
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className={cn("inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold", operatingToneClass(operating))}>
              {operating.currentStateLabel}
            </span>
            <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">
              Owner: {operating.owner}
            </span>
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-950">
            Next action: {operating.nextActionLabel}
          </p>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
            {operating.why}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:w-[240px]">
          <MiniState label="Assistant" value={assistantStatusLabel(operating.aiStatus)} />
          <MiniState label="Follow-up" value={commitmentStatusLabel(operating.commitmentStatus)} />
          <MiniState label="Owner" value={handoffStatusLabel(operating.handoffStatus)} />
          <MiniState label="Timing" value={timingStatusLabel(operating.slaStatus)} />
        </div>
      </div>
    </section>
  );
}

function MiniState({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
        {label}
      </p>
      <p className="mt-0.5 truncate text-xs font-semibold text-slate-900">{value}</p>
    </div>
  );
}

function QualificationChecklist({ operating }: { operating: LeadOperatingState }) {
  const missing = operating.missingQualificationFields;
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-950">Qualification checklist</h2>
          <p className="text-xs text-slate-500">
            We need these details before offering callback times.
          </p>
        </div>
        {missing.length === 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700">
            <CheckCircle2 className="h-3 w-3" />
            Complete
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-700">
            <AlertTriangle className="h-3 w-3" />
            {missing.length} missing
          </span>
        )}
      </div>
      <div className="px-4 py-3">
        {missing.length === 0 ? (
          <p className="text-sm text-slate-700">
            Required facts are complete. The assistant can move toward a committed callback or appointment.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {missing.map((field) => (
              <span
                key={field}
                className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800"
              >
                <CircleDot className="h-3 w-3" />
                {field}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function CommitmentAccountabilityPanel({
  operating,
  lead,
}: {
  operating: LeadOperatingState;
  lead: LeadForScreen;
}) {
  const committed = operating.commitmentStatus === "committed" || operating.commitmentStatus === "awaiting_lead";
  return (
    <section className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-2 text-slate-700">
          <CalendarIcon className="h-4 w-4" />
          <h2 className="text-sm font-semibold text-slate-950">Next step</h2>
        </div>
        <p className="mt-2 text-sm font-medium text-slate-900">
          {committed ? lead.nextStep ?? "Callback or appointment secured" : "Not scheduled"}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          {committed
            ? "The callback or appointment is recorded and assigned."
            : "The assistant will collect the remaining details before offering callback times."}
        </p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-2 text-slate-700">
          <Users className="h-4 w-4" />
          <h2 className="text-sm font-semibold text-slate-950">Agent ownership</h2>
        </div>
        <p className="mt-2 text-sm font-medium text-slate-900">
          {operating.owner}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          {operating.handoffStatus === "overdue"
            ? "Follow-up has not been confirmed yet."
            : operating.handoffStatus === "needs_assignment"
              ? "Assign an agent so the committed next step has a clear owner."
              : "Ownership is clear for this lead."}
        </p>
      </div>
    </section>
  );
}

function assistantStatusLabel(value: LeadOperatingState["aiStatus"]): string {
  return { working: "Working", paused: "Paused", blocked: "Needs attention", complete: "Complete" }[value];
}

function commitmentStatusLabel(value: LeadOperatingState["commitmentStatus"]): string {
  return {
    none: "Not started",
    eligible: "Ready to offer",
    awaiting_lead: "Waiting for lead",
    committed: "Scheduled",
    blocked: "Not ready",
  }[value];
}

function handoffStatusLabel(value: LeadOperatingState["handoffStatus"]): string {
  return {
    none: "Not assigned",
    needs_assignment: "Needs assignment",
    assigned: "Assigned",
    overdue: "Overdue",
    complete: "Complete",
  }[value];
}

function timingStatusLabel(value: LeadOperatingState["slaStatus"]): string {
  return { ok: "On track", watch: "Watch", overdue: "Overdue", blocked: "Blocked" }[value];
}

function ConversationPanel({
  leadName,
  assignedAgentName,
  messages,
  messagingPausedReason,
  optedOut,
  closed,
}: {
  leadName: string;
  assignedAgentName: string | null;
  messages: ThreadMessage[];
  messagingPausedReason: string | null;
  optedOut: boolean;
  closed: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const visibleMessages = showAll ? messages : messages.slice(-10);
  const hiddenCount = Math.max(0, messages.length - visibleMessages.length);

  return (
    <section
      id="lead-conversation"
      className="scroll-mt-24 rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-950">Conversation</h2>
          <p className="text-xs text-slate-500">
            {messages.length === 0
              ? "No messages yet"
              : `${messages.length} message${messages.length === 1 ? "" : "s"}`}
          </p>
        </div>
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50"
          >
            {showAll ? "Show latest" : `Show all ${messages.length}`}
          </button>
        )}
      </div>

      <div className="px-3 py-3 sm:px-4">
        {hiddenCount > 0 && !showAll && (
          <div className="mb-3 text-center text-[11px] font-medium text-slate-500">
            Showing latest 10
          </div>
        )}
        <MessagesThread
          compact
          messages={visibleMessages}
          leadName={leadName}
          fallbackAgentName={assignedAgentName}
          emptyHint={
            messagingPausedReason ??
            (optedOut
              ? "This lead opted out. Outbound messaging is paused."
              : closed
                ? "Messaging is paused because this lead is closed."
                : "Start the conversation below.")
          }
        />
      </div>
      {messagingPausedReason && (
        <div className="border-t border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          {messagingPausedReason}
        </div>
      )}
    </section>
  );
}

const ACTIVITY_PREVIEW_SIZE = 5;

function ActivitySection({
  activity,
  onOpenMessages,
}: {
  activity: ActivityItem[];
  onOpenMessages: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const sorted = [...activity].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const shown = showAll ? sorted : sorted.slice(0, ACTIVITY_PREVIEW_SIZE);
  const remaining = sorted.length - shown.length;

  if (sorted.length === 0) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500 shadow-sm">
        <ActivityIcon className="mx-auto mb-2 h-7 w-7 opacity-40" />
        No activity yet.
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-950">Activity</h2>
          <p className="text-xs text-slate-500">
            Lead events and handoffs
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenMessages}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          Messages
        </button>
      </div>

      <ol className="px-4 py-3">
        {shown.map((event, idx) => {
          const meta = activityMeta(event.type);
          const isLast = idx === shown.length - 1;
          return (
            <li key={`event-${event.id}`} className="flex gap-3">
              <div className="flex flex-col items-center">
                <div className={cn("rounded-full p-1.5", meta.bg, meta.color)}>
                  <meta.Icon className="h-3.5 w-3.5" />
                </div>
                {!isLast && <div className="mt-1 h-8 w-px bg-slate-200" />}
              </div>
              <div className="min-w-0 flex-1 pb-3">
                <p className="text-xs text-slate-500">
                  {actorLabel(event.actor)} - {formatRelative(event.createdAt)}
                </p>
                <p className="mt-0.5 text-sm text-slate-800">
                  {humanizeEvent(event)}
                </p>
              </div>
            </li>
          );
        })}
      </ol>

      {(remaining > 0 || showAll) && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="w-full border-t border-slate-100 px-4 py-3 text-center text-xs font-medium text-blue-600 hover:bg-blue-50"
        >
          {showAll ? "Show latest activity" : `Show ${remaining} more`}
        </button>
      )}
    </section>
  );
}

function LeadSnapshotSection({
  snapshot,
}: {
  snapshot: { label: string; value: string; emphasis?: boolean }[];
}) {
  const primary = snapshot.slice(0, 4);
  const secondary = snapshot.slice(4);

  const renderRow = (row: { label: string; value: string; emphasis?: boolean }) => (
    <div key={row.label} className="min-w-0">
      <dt className="text-[11px] font-medium text-slate-500">{row.label}</dt>
      <dd
        className={cn(
          "mt-0.5 truncate text-sm font-medium",
          row.emphasis ? "text-slate-950" : "text-slate-800",
        )}
      >
        {row.value}
      </dd>
    </div>
  );

  const renderSheetRow = (row: { label: string; value: string; emphasis?: boolean }) => (
    <div key={row.label} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        {row.label}
      </dt>
      <dd
        className={cn(
          "mt-1 whitespace-pre-wrap break-words text-sm font-medium leading-snug",
          row.emphasis ? "text-slate-950" : "text-slate-800",
        )}
      >
        {row.value}
      </dd>
    </div>
  );

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-950">Lead facts</h2>
        {secondary.length > 0 && (
          <Sheet>
            <SheetTrigger asChild>
              <button
                type="button"
                className="sm:hidden rounded-lg px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50"
              >
                See all
              </button>
            </SheetTrigger>
            <SheetContent
              side="bottom"
              className="max-h-[min(82dvh,34rem)] gap-0 overflow-hidden rounded-t-2xl pb-[max(1rem,calc(1rem+env(safe-area-inset-bottom,0px)))]"
            >
              <SheetHeader className="shrink-0 border-b border-slate-100 pr-12">
                <SheetTitle>Lead facts</SheetTitle>
              </SheetHeader>
              <div className="min-h-0 overflow-y-auto px-4 py-4">
                <dl className="grid grid-cols-1 gap-3">
                  {snapshot.map(renderSheetRow)}
                </dl>
              </div>
            </SheetContent>
          </Sheet>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
        {primary.map(renderRow)}
        {secondary.map((row) => (
          <div key={row.label} className="hidden min-w-0 sm:block">
            <dt className="text-[11px] font-medium text-slate-500">{row.label}</dt>
            <dd
              className={cn(
                "mt-0.5 truncate text-sm font-medium",
                row.emphasis ? "text-slate-950" : "text-slate-800",
              )}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function MoreActionsDropdown({ actions }: { actions: MenuAction[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="h-10 w-10 rounded-xl"
          aria-label="More lead actions"
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[220px]">
        {actions.map((action) => (
          <DropdownMenuItem
            key={action.label}
            onClick={action.onClick}
            disabled={action.disabled}
            className={cn(action.danger && "text-rose-600 focus:text-rose-700")}
          >
            {action.icon ? <span className="mr-2">{action.icon}</span> : null}
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function commandIcon(tone: CommandSummary["tone"]) {
  switch (tone) {
    case "ai":
      return <Bot className="h-4 w-4" />;
    case "success":
      return <CheckCircle2 className="h-4 w-4" />;
    case "warn":
      return <CalendarIcon className="h-4 w-4" />;
    case "danger":
      return <AlertTriangle className="h-4 w-4" />;
    default:
      return <CircleDot className="h-4 w-4" />;
  }
}

function activityMeta(type: string): {
  Icon: typeof ActivityIcon;
  color: string;
  bg: string;
} {
  const normalized = type.toLowerCase();
  if (normalized.includes("assigned") || normalized.includes("assign")) {
    return { Icon: UserPlus, color: "text-violet-600", bg: "bg-violet-50" };
  }
  if (normalized.includes("call") || normalized.includes("voice")) {
    return { Icon: PhoneCall, color: "text-emerald-600", bg: "bg-emerald-50" };
  }
  if (normalized.includes("appointment") || normalized.includes("commit")) {
    return { Icon: CalendarIcon, color: "text-amber-600", bg: "bg-amber-50" };
  }
  if (
    normalized.includes("status") ||
    normalized.includes("qualified") ||
    normalized.includes("sms") ||
    normalized.includes("reply")
  ) {
    return { Icon: MessageSquare, color: "text-blue-600", bg: "bg-blue-50" };
  }
  return { Icon: ActivityIcon, color: "text-slate-500", bg: "bg-slate-100" };
}

function humanizeEvent(event: ActivityItem): string {
  const normalized = event.type.toLowerCase().replace(/[._-]+/g, " ");
  if (normalized.includes("sms received")) return "Lead replied";
  if (normalized.includes("ai replied")) return "AI assistant replied";
  if (normalized.includes("agent notified")) return "Agent notified";
  if (normalized.includes("commitment accepted")) return "Committed callback accepted";
  if (normalized.includes("task created")) return "Agent follow-up task created";
  if (normalized.includes("voice")) return "Voice call logged";

  const base = event.type
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
  const note = typeof event.metadata?.note === "string" ? ` - ${event.metadata.note}` : "";
  return `${base}${note}`;
}

function actorLabel(actor: string): string {
  const normalized = actor.toLowerCase();
  if (normalized === "ai") return "AI";
  if (normalized === "lead") return "Lead";
  if (normalized === "system") return "System";
  return actor || "System";
}

function nextStepLabel(
  canonicalState: CanonicalState,
  summary: CommandSummary,
): string {
  switch (canonicalState) {
    case "COMMITTED_UNASSIGNED":
      return "Assign agent";
    case "COMMITTED_ASSIGNED":
      return "Committed callback";
    case "AGENT_WORKING":
      return "Agent follow-up";
    case "QUALIFIED":
      return "Agent follow-up";
    case "AWAITING_COMMITMENT":
      return "Secure callback";
    case "QUALIFYING":
      return "Finish qualifying";
    case "AI_CONTACTING":
      return "Awaiting reply";
    case "STALE":
      return "Re-engage";
    case "HUMAN_REVIEW":
      return "Needs your attention";
    case "COMPLETED":
    case "DEAD":
      return "Closed";
    case "OPTED_OUT":
      return "Messaging paused";
    case "NEW":
    default:
      return summary.headline;
  }
}

function StatusPill({
  tone,
  children,
}: {
  tone: "neutral" | "info" | "warn" | "success" | "danger";
  children: React.ReactNode;
}) {
  const toneStyles: Record<typeof tone, string> = {
    neutral: "bg-slate-100 text-slate-700 border-slate-200",
    info: "bg-blue-50 text-blue-700 border-blue-200",
    warn: "bg-amber-50 text-amber-800 border-amber-200",
    success: "bg-emerald-50 text-emerald-700 border-emerald-200",
    danger: "bg-rose-50 text-rose-700 border-rose-200",
  };
  return (
    <span
      className={cn(
        "inline-flex max-w-[60vw] items-center truncate rounded-full border px-2 py-0.5 text-[11px] font-medium",
        toneStyles[tone],
      )}
    >
      {children}
    </span>
  );
}

function formatIntent(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const label = humanizeIntent(raw);
  return label === "Not captured" ? null : label;
}

function formatFactValue(value: string | null | undefined): string {
  if (!value?.trim()) return "Not captured";
  const normalized = value.trim().toLowerCase().replace(/_/g, "-");
  if (normalized === "in-progress") return "In progress";
  if (normalized === "pre-approved") return "Pre-approved";
  return value.trim();
}

function formatRelative(iso: string): string {
  return formatRelativePast(iso);
}
