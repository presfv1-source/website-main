"use client";

import { useState, useRef, useCallback, useMemo } from "react";
import { toast } from "sonner";
import {
  Sparkles, AlertTriangle, MessageSquare, Phone, XCircle,
  CheckCircle2, MoreHorizontal, ChevronDown, ChevronRight, Send, Loader2,
  User, Activity, CalendarCheck, Circle, Check, Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Tabs, TabsList, TabsTrigger, TabsContent,
} from "@/components/ui/tabs";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Timeline } from "@/components/app/Timeline";
import type { TimelineItem } from "@/components/app/Timeline";
import { cn } from "@/lib/utils";
import { formatSource } from "@/lib/sms/formatters";
import type { ScoreBreakdown } from "@/lib/pipeline/scoring";

const NBA_LABELS: Record<string, { headline: string; why: string; primaryLabel: string; primaryAction: string }> = {
  re_engage: { headline: "Re-engage lead", why: "This lead has gone cold and needs re-engagement.", primaryLabel: "Send AI re-engagement", primaryAction: "re_engage_ai" },
  route_now: { headline: "Route to agent", why: "Lead is ready for human follow-up.", primaryLabel: "Qualify lead", primaryAction: "qualify" },
  secure_commitment: { headline: "Book consultation", why: "Lead is warm — time to lock in a meeting.", primaryLabel: "Call now", primaryAction: "call" },
  escalate: { headline: "Escalate lead", why: "This lead needs immediate attention.", primaryLabel: "Flag for review", primaryAction: "escalate" },
  mark_stale: { headline: "Archive this lead", why: "No engagement after multiple attempts.", primaryLabel: "Mark as dead", primaryAction: "mark_dead" },
  continue_qualifying: { headline: "Continue qualifying", why: "AI is gathering missing details.", primaryLabel: "Return to AI", primaryAction: "re_engage_ai" },
  await_agent_response: { headline: "Agent follow-up needed", why: "Lead is waiting on an agent response.", primaryLabel: "Call now", primaryAction: "call" },
  flag_review: { headline: "Review this lead", why: "Lead has flags requiring human review.", primaryLabel: "Flag for review", primaryAction: "escalate" },
  hold: { headline: "Lead is on hold", why: "Lead is paused pending more information.", primaryLabel: "Call now", primaryAction: "call" },
};

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function qualificationPath(scoreBreakdown: ScoreBreakdown | null, meta: Record<string, unknown>): {
  steps: string[];
  currentStep: number;
} {
  const steps = ["Contact made", "Partial qualification", "Missing details", "No next step booked"];
  if (!scoreBreakdown) return { steps, currentStep: 0 };
  const { hardGates, missingFields } = scoreBreakdown;
  const gatesPassed = Object.values(hardGates).filter(Boolean).length;
  const totalGates = Object.keys(hardGates).length;
  const hasNextStep = !!(meta.appointment_openness || meta.next_step);
  if (gatesPassed === 0) return { steps, currentStep: 0 };
  if (gatesPassed === totalGates && hasNextStep) return { steps, currentStep: 3 };
  if (gatesPassed === totalGates) return { steps, currentStep: 2 };
  if (missingFields.length > 0 && gatesPassed > 0) return { steps, currentStep: 2 };
  if (gatesPassed >= Math.ceil(totalGates / 2)) return { steps, currentStep: 1 };
  return { steps, currentStep: 0 };
}

export interface LeadOperationalFlowProps {
  leadId: string;
  status?: string | null;
  phone: string;
  source?: string;
  assignedToName?: string;
  ownershipState?: "ai_owned" | "human_owned" | "team_queue" | "closed" | null;
  lastMessageAt?: string | null;
  intent?: string | null;
  timeline?: string | null;
  budget?: string | null;
  area?: string | null;
  metadata?: Record<string, unknown>;
  nba: { action: string; reason: string | null } | null;
  blockers: { label: string; prefillMessage: string }[];
  latestInbound: { body: string; createdAt: string } | null;
  latestOutbound: { body: string; createdAt: string } | null;
  aiSummary: string | null;
  scoreBreakdown: ScoreBreakdown | null;
  urgency: number;
  agentFeedback: string | null;
  notes?: string;
  msgs: { id: string; direction: "in" | "out"; body: string; createdAt: string }[];
  timelineItems: TimelineItem[];
  demoEnabled?: boolean;
}

export function LeadOperationalFlow({
  leadId,
  status,
  phone,
  source,
  assignedToName,
  ownershipState,
  lastMessageAt,
  intent,
  timeline,
  budget,
  area,
  metadata = {},
  nba,
  blockers,
  latestInbound,
  latestOutbound,
  aiSummary,
  scoreBreakdown,
  urgency,
  notes,
  msgs,
  timelineItems,
}: LeadOperationalFlowProps) {
  const [activeTab, setActiveTab] = useState("overview");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [localMsgs, setLocalMsgs] = useState(msgs);
  const composeRef = useRef<HTMLTextAreaElement>(null);

  const nbaInfo = nba ? (NBA_LABELS[nba.action] ?? { headline: "Review lead", why: "Check this lead for next steps.", primaryLabel: "Call now", primaryAction: "call" }) : null;
  const nbaWhy = nba?.reason ?? nbaInfo?.why ?? "";

  const qualPath = useMemo(() => qualificationPath(scoreBreakdown, metadata), [scoreBreakdown, metadata]);

  const handleReturnToAi = useCallback(async () => {
    try {
      const res = await fetch(`/api/v2/leads/${leadId}/return-to-ai`, { method: "POST", credentials: "include" });
      if (res.ok) toast.success("Lead returned to AI — re-engagement triggered");
      else toast.error("Failed to trigger re-engagement");
    } catch { toast.error("Failed to trigger re-engagement"); }
  }, [leadId]);

  const handleQualify = useCallback(async () => {
    try {
      const res = await fetch(`/api/v2/leads/${leadId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ status: "qualified" }),
      });
      if (res.ok) toast.success("Lead marked as qualified");
      else toast.error("Failed to update lead status");
    } catch { toast.error("Failed to update lead status"); }
  }, [leadId]);

  const handleMarkDead = useCallback(async () => {
    if (!confirm("Mark this lead as dead?")) return;
    try {
      const res = await fetch(`/api/v2/leads/${leadId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ status: "dead" }),
      });
      if (res.ok) toast.success("Lead marked as dead");
      else toast.error("Failed to update lead status");
    } catch { toast.error("Failed to update lead status"); }
  }, [leadId]);

  const handleEscalate = useCallback(async () => {
    const reason = window.prompt("Reason for flagging this lead (optional):");
    if (reason === null) return;
    try {
      const payload: Record<string, unknown> = { status: "needs_action" };
      if (reason.trim()) payload.needsActionReason = reason.trim();
      const res = await fetch(`/api/v2/leads/${leadId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify(payload),
      });
      if (res.ok) toast.success("Lead flagged for review");
      else toast.error("Failed to flag lead");
    } catch { toast.error("Failed to flag lead"); }
  }, [leadId]);

  const handlePrimaryAction = useCallback(() => {
    if (!nbaInfo) return;
    switch (nbaInfo.primaryAction) {
      case "re_engage_ai": handleReturnToAi(); break;
      case "qualify": handleQualify(); break;
      case "call": if (phone) window.open(`tel:${phone}`, "_self"); break;
      case "mark_dead": handleMarkDead(); break;
      case "escalate": handleEscalate(); break;
      default: break;
    }
  }, [nbaInfo, handleReturnToAi, handleQualify, handleMarkDead, handleEscalate, phone]);

  function handleBlockerClick(prefillMessage: string) {
    setBody(prefillMessage);
    setActiveTab("messages");
  }

  async function handleSend(e: React.FormEvent, draftOverride?: string): Promise<boolean> {
    e.preventDefault();
    const trimmed = (draftOverride ?? body).trim();
    if (!trimmed) return false;
    setSending(true);
    const optimistic = { id: `optimistic-${Date.now()}`, direction: "out" as const, body: trimmed, createdAt: new Date().toISOString() };
    setLocalMsgs((prev) => [...prev, optimistic]);
    setBody("");
    try {
      const res = await fetch(`/api/v2/leads/${leadId}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: trimmed }),
      });
      if (res.ok) {
        toast.success("Message sent");
        const data = await res.json().catch(() => null);
        if (data?.id) {
          setLocalMsgs((prev) => prev.map((m) => m.id === optimistic.id ? { ...m, id: data.id } : m));
        }
        return true;
      } else {
        setLocalMsgs((prev) => prev.filter((m) => m.id !== optimistic.id));
        setBody(trimmed);
        toast.error("Failed to send message");
        return false;
      }
    } catch {
      setLocalMsgs((prev) => prev.filter((m) => m.id !== optimistic.id));
      setBody(trimmed);
      toast.error("Failed to send message");
      return false;
    }
    finally { setSending(false); }
  }

  async function sendDraftAndResume(draft: string): Promise<void> {
    const trimmed = draft.trim();
    if (!trimmed) {
      await handleReturnToAi();
      return;
    }
    setSending(true);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: trimmed }),
      });
      if (!res.ok) {
        toast.error("Failed to send message — AI not resumed");
        return;
      }
      const data = await res.json().catch(() => null);
      const sent = { id: data?.id ?? `sent-${Date.now()}`, direction: "out" as const, body: trimmed, createdAt: new Date().toISOString() };
      setLocalMsgs((prev) => [...prev, sent]);
      setBody("");
      toast.success("Message sent");
      await handleReturnToAi();
    } catch {
      toast.error("Failed to send message — AI not resumed");
    } finally {
      setSending(false);
    }
  }

  const apptStatus = metadata.appointment_openness as string | undefined;
  const engagementLabel = (() => {
    if (!lastMessageAt) return null;
    const days = Math.floor((Date.now() - new Date(lastMessageAt).getTime()) / 86400000);
    if (days === 0) return "Active today";
    if (days < 7) return `${days}d ago`;
    return `${days}d cold`;
  })();

  const handledByLabel = (() => {
    if (assignedToName && ownershipState === "human_owned") return assignedToName;
    if (ownershipState === "human_owned") return "Agent";
    if (ownershipState === "team_queue") return "Shared Queue";
    if (ownershipState === "ai_owned" || !assignedToName) return "AI (automated)";
    return assignedToName;
  })();

  const isAiResponsible = ownershipState === "ai_owned" || (!assignedToName && ownershipState !== "human_owned" && ownershipState !== "team_queue");

  const nextStepLabel = nbaInfo?.headline ?? (nba?.reason ? nba.reason.slice(0, 60) : null);

  const lastEventLabel = (() => {
    const latest = latestInbound ?? latestOutbound;
    if (!latest) return null;
    const who = latestInbound ? "Lead said" : "You sent";
    const preview = latest.body.slice(0, 80);
    return `${who}: "${preview}${latest.body.length > 80 ? "…" : ""}"`;
  })();

  const dueDateLabel = (() => {
    const raw =
      (metadata.committedAt as string | undefined) ??
      (metadata.appointmentDate as string | undefined) ??
      (metadata.targetDate as string | undefined);
    if (!raw) return null;
    try {
      return new Date(raw).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    } catch {
      return null;
    }
  })();

  return (
    <>
      {/* ── Top Summary — desktop only; mobile uses condensed Overview ── */}
      <div className="hidden md:block rounded-xl border border-[#e8e8e8] bg-white p-4 mb-4">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-3">At a Glance</p>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
          <SummaryCell
            label="Handled By"
            value={handledByLabel}
            highlight={isAiResponsible ? "ai" : "agent"}
          />
          {intent && (
            <SummaryCell
              label="Intent"
              value={intent.charAt(0).toUpperCase() + intent.slice(1)}
            />
          )}
          {dueDateLabel && (
            <SummaryCell
              label="Due / Committed"
              value={dueDateLabel}
              highlight="next"
            />
          )}
          {nextStepLabel && (
            <SummaryCell
              label="Next Step"
              value={nextStepLabel}
              highlight="next"
            />
          )}
          {engagementLabel && (
            <SummaryCell
              label="Last Activity"
              value={engagementLabel}
            />
          )}
          {(budget || timeline) && (
            <SummaryCell
              label="Lead Details"
              value={[budget, timeline].filter(Boolean).join(" · ")}
            />
          )}
          {lastEventLabel && (
            <SummaryCell
              label="Last Message"
              value={lastEventLabel}
              truncate
            />
          )}
        </div>
      </div>

    <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
      <TabsList className="mb-4 w-full md:w-auto">
        <TabsTrigger value="overview" className="flex-1 md:flex-none">Overview</TabsTrigger>
        <TabsTrigger value="messages" className="flex-1 md:flex-none">
          Messages
          {msgs.length > 0 && (
            <span className="ml-1.5 text-[10px] font-semibold bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded-full">
              {msgs.length}
            </span>
          )}
        </TabsTrigger>
        <TabsTrigger value="timeline" className="hidden md:inline-flex">Timeline</TabsTrigger>
        <TabsTrigger value="notes" className="hidden md:inline-flex">Notes</TabsTrigger>
      </TabsList>

      {/* ── OVERVIEW TAB ── */}
      <TabsContent value="overview" className="space-y-4 mt-0">

        {/* 1. Action card — always present on mobile so the 3-section contract holds */}
        <div className="rounded-xl border border-[#e2e2e2] bg-white p-5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">Next Best Action</p>
          <p className="text-[15px] font-semibold text-[#111] mb-1">{nbaInfo?.headline ?? "Review and respond"}</p>
          {(nbaWhy || !nbaInfo) && <p className="text-xs text-[#666] leading-relaxed mb-3">{nbaWhy ?? "Open the conversation, review context, and continue the lead."}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {(status === "human_review" || status === "needs_action") && (
              <Button
                size="sm"
                className="h-8 text-xs bg-amber-600 hover:bg-amber-700 text-white rounded-lg gap-1"
                onClick={() => { setActiveTab("messages"); setTimeout(() => composeRef.current?.focus(), 100); }}
              >
                <AlertTriangle className="h-3 w-3" />
                Review &amp; Respond
              </Button>
            )}
            <Button
              size="sm"
              variant={status === "human_review" || status === "needs_action" ? "outline" : "default"}
              className={cn(
                "h-8 text-xs rounded-lg gap-1",
                !(status === "human_review" || status === "needs_action") && "bg-[#111] hover:bg-[#2a2a2a] text-white"
              )}
              onClick={() => setActiveTab("messages")}
            >
              <MessageSquare className="h-3 w-3" />
              Open Messages
            </Button>
            {nbaInfo && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs rounded-lg"
                onClick={handlePrimaryAction}
              >
                {nbaInfo.primaryLabel}
              </Button>
            )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="h-8 text-xs gap-1">
                    <MoreHorizontal className="h-3.5 w-3.5" />
                    More actions
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onClick={handleQualify}>
                    <CheckCircle2 className="h-3.5 w-3.5 mr-2 text-green-600" />
                    Qualify lead
                  </DropdownMenuItem>
                  {phone && (
                    <DropdownMenuItem onClick={() => window.open(`tel:${phone}`, "_self")}>
                      <Phone className="h-3.5 w-3.5 mr-2 text-[#555]" />
                      Call now
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={handleReturnToAi}>
                    <Sparkles className="h-3.5 w-3.5 mr-2 text-[#555]" />
                    Return to AI
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setActiveTab("messages")}>
                    <MessageSquare className="h-3.5 w-3.5 mr-2 text-[#555]" />
                    Send message
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleMarkDead} className="text-red-600">
                    <XCircle className="h-3.5 w-3.5 mr-2" />
                    Mark as dead
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
          </div>
        </div>

        {/* 2. Lead Snapshot */}
        <div className="rounded-xl border border-[#f0f0f0] bg-[#fafafa] p-5">
          <div className="flex items-center gap-2 mb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gray-100">
              <User className="h-4 w-4 text-gray-500" />
            </div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Lead Snapshot</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5">
            {(() => {
              const listingAddress = (metadata.listing_address ?? metadata.propertyAddress ?? metadata.address) as string | undefined;
              const listingPriceRaw = (metadata.listing_price ?? metadata.propertyPrice ?? metadata.price) as string | number | undefined;
              const financing = (metadata.financing ?? metadata.financingStatus) as string | undefined;
              const isZillow = (source ?? "").toLowerCase() === "zillow" || !!listingAddress;
              const listingPriceLabel = listingPriceRaw == null
                ? null
                : (typeof listingPriceRaw === "number" ? `$${listingPriceRaw.toLocaleString()}` : String(listingPriceRaw));
              const budgetVsListing = (() => {
                if (!isZillow || !budget || !listingPriceLabel) return null;
                const budgetNum = Number(String(budget).replace(/[^0-9.]/g, ""));
                const priceNum = typeof listingPriceRaw === "number"
                  ? listingPriceRaw
                  : Number(String(listingPriceRaw).replace(/[^0-9.]/g, ""));
                if (!budgetNum || !priceNum) return null;
                const diffPct = Math.round(((budgetNum - priceNum) / priceNum) * 100);
                if (Math.abs(diffPct) <= 3) return "matches list";
                return diffPct > 0 ? `+${diffPct}% vs list` : `${diffPct}% vs list`;
              })();
              return (
                <>
                  {isZillow && listingAddress && <SnapshotCell label="Listing" value={String(listingAddress)} />}
                  {isZillow && listingPriceLabel && <SnapshotCell label="List Price" value={listingPriceLabel} />}
                  {intent && <SnapshotCell label="Type" value={intent.charAt(0).toUpperCase() + intent.slice(1)} />}
                  {timeline && <SnapshotCell label="Timeline" value={timeline} />}
                  {budget && (
                    <SnapshotCell
                      label={isZillow ? "Buyer Budget" : "Budget"}
                      value={budgetVsListing ? `${budget} (${budgetVsListing})` : budget}
                    />
                  )}
                  {area && <SnapshotCell label="Area" value={area} />}
                  {financing && <SnapshotCell label="Financing" value={String(financing)} />}
                  {engagementLabel && <SnapshotCell label="Engagement" value={engagementLabel} />}
                  {assignedToName && <SnapshotCell label="Agent" value={assignedToName} />}
                  {source && <SnapshotCell label="Source" value={formatSource(source)} />}
                  {apptStatus && <SnapshotCell label="Appointment" value={apptStatus === "yes" ? "Open" : apptStatus === "no" ? "Declined" : apptStatus} />}
                </>
              );
            })()}
          </div>
        </div>

        {/* 3. Blockers — desktop only on this layout; mobile uses Snapshot + Messages */}
        {blockers.length > 0 && (
          <div className="hidden md:block rounded-xl border border-[#f0f0f0] bg-white p-5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2.5">
              What&rsquo;s blocking handoff
            </p>
            <div className="flex flex-wrap gap-1.5">
              {blockers.map((b) => (
                <button
                  key={b.label}
                  onClick={() => handleBlockerClick(b.prefillMessage)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 transition-colors cursor-pointer"
                >
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  {b.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 4. Messages preview — ALWAYS rendered so the 3-section mobile contract is consistent */}
        <div className="rounded-xl border border-[#f0f0f0] bg-white p-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Messages</p>
            <button
              onClick={() => setActiveTab("messages")}
              className="text-[11px] text-gray-500 hover:text-gray-800 font-medium hover:underline"
            >
              View full conversation
            </button>
          </div>
          {(latestInbound || latestOutbound || aiSummary) ? (
            <div className="space-y-2">
              {aiSummary && (
                <div className="flex items-start gap-2 rounded-lg bg-gray-50 px-3 py-2.5">
                  <Sparkles className="h-3.5 w-3.5 text-gray-400 mt-0.5 shrink-0" />
                  <p className="text-xs text-muted-foreground leading-relaxed">{aiSummary}</p>
                </div>
              )}
              {latestInbound && (
                <div className="rounded-lg border border-[#e8e8e8] bg-white px-3 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">Latest from lead</p>
                  <p className="text-xs text-[#333] line-clamp-2 leading-relaxed">{latestInbound.body}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{timeAgo(latestInbound.createdAt)}</p>
                </div>
              )}
              {latestOutbound && (
                <div className="rounded-lg border border-[#e8e8e8] bg-[#f9f9f9] px-3 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">Latest sent</p>
                  <p className="text-xs text-[#333] line-clamp-2 leading-relaxed">{latestOutbound.body}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{timeAgo(latestOutbound.createdAt)}</p>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg bg-gray-50 px-3 py-3 text-center">
              <MessageSquare className="h-4 w-4 text-gray-400 mx-auto mb-1.5" />
              <p className="text-[11px] text-muted-foreground">No messages yet — start the conversation.</p>
              <button
                type="button"
                onClick={() => { setActiveTab("messages"); setTimeout(() => composeRef.current?.focus(), 100); }}
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#111] hover:underline"
              >
                Open Messages
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {/* 5. Qualification Details — collapsed by default; desktop only */}
        <div className="hidden md:block rounded-xl border border-[#f0f0f0] bg-white overflow-hidden">
          <button
            onClick={() => setDetailsOpen((v) => !v)}
            className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-gray-50 transition-colors"
          >
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gray-50">
                <Sparkles className="h-4 w-4 text-gray-400" />
              </div>
              <span className="text-sm font-semibold text-[#111]">Qualification Details</span>
            </div>
            <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", detailsOpen && "rotate-180")} />
          </button>
          {detailsOpen && (
            <div className="px-5 pb-5 space-y-4 border-t border-[#f0f0f0] bg-[#fafafa]">

              {/* Qualification path */}
              <div className="pt-4">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-3">Path to handoff</p>
                <div className="flex gap-0">
                  {qualPath.steps.map((step, i) => {
                    const isActive = i === qualPath.currentStep;
                    const isDone = i < qualPath.currentStep;
                    return (
                      <div key={step} className="flex-1 flex flex-col items-center">
                        <div className={cn(
                          "h-2 w-full",
                          i === 0 ? "rounded-l-full" : "",
                          i === qualPath.steps.length - 1 ? "rounded-r-full" : "",
                          isDone ? "bg-green-500" : isActive ? "bg-blue-500" : "bg-[#e8e8e8]"
                        )} />
                        <p className={cn(
                          "text-[9px] mt-1.5 text-center leading-tight px-0.5",
                          isActive ? "font-bold text-blue-600" : isDone ? "text-green-600 font-medium" : "text-muted-foreground"
                        )}>
                          {step}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Score bar (demoted) */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Score</p>
                  <span className={cn(
                    "text-sm font-bold tabular-nums",
                    urgency >= 70 ? "text-green-600" : urgency >= 40 ? "text-amber-500" : "text-red-500"
                  )}>
                    {urgency}/100
                  </span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden bg-[#e8e8e8]">
                  <div
                    className={cn("h-full rounded-full", urgency >= 70 ? "bg-green-500" : urgency >= 40 ? "bg-amber-500" : "bg-red-400")}
                    style={{ width: `${urgency}%` }}
                  />
                </div>
              </div>

              {/* Score breakdown */}
              {scoreBreakdown && Object.keys(scoreBreakdown.components).length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Breakdown</p>
                  {Object.entries(scoreBreakdown.components)
                    .filter(([key]) => key !== "representationModifier")
                    .map(([key, value]) => {
                      const maxPoints: Record<string, number> = {
                        timeline: scoreBreakdown.intentType === "seller" ? 30 : 25,
                        financing: 25, location: 15, budget: 15,
                        motivation: scoreBreakdown.intentType === "seller" ? 15 : 10,
                        engagement: scoreBreakdown.intentType === "seller" ? 15 : 10,
                        property: 20, priceExpectation: 10, appointmentOpenness: 10,
                      };
                      const max = maxPoints[key] ?? 25;
                      const pct = Math.min(100, (value / max) * 100);
                      const label = key.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
                      return (
                        <div key={key} className="flex items-center gap-3">
                          <span className="text-xs text-muted-foreground w-24 shrink-0">{label}</span>
                          <div className="flex-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                            <div className="h-full rounded-full bg-gray-400" style={{ width: pct + "%" }} />
                          </div>
                          <span className="text-xs font-medium tabular-nums text-muted-foreground w-10 text-right">{value}/{max}</span>
                        </div>
                      );
                    })}
                  {scoreBreakdown.components.representationModifier !== undefined &&
                    scoreBreakdown.components.representationModifier !== 0 && (
                    <div className="flex items-center gap-3 pt-1 border-t border-[#ebebeb]">
                      <span className="text-xs text-muted-foreground w-24 shrink-0">Representation</span>
                      <span className="text-xs font-medium text-red-500">{scoreBreakdown.components.representationModifier} pts</span>
                    </div>
                  )}
                </div>
              )}

              {/* Missing fields */}
              {scoreBreakdown && scoreBreakdown.missingFields.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {scoreBreakdown.missingFields.map((field) => (
                    <span key={field} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-50 text-muted-foreground border border-[#e0e0e0]">
                      <Circle className="h-2.5 w-2.5 shrink-0" />
                      {field}
                    </span>
                  ))}
                </div>
              )}

              {/* AI summary inside details */}
              {(aiSummary ?? notes) && (
                <div className="rounded-xl bg-gray-50/80 border border-[#eee] px-4 py-3">
                  <p className="text-xs text-muted-foreground leading-relaxed">{aiSummary ?? notes}</p>
                </div>
              )}
            </div>
          )}
        </div>

      </TabsContent>

      {/* ── MESSAGES TAB ── */}
      <TabsContent value="messages" className="mt-0">
        <div className="rounded-xl border border-[#f0f0f0] bg-white overflow-hidden">
          <div className="max-h-[480px] overflow-y-auto p-4 space-y-3">
            {localMsgs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
                <Clock className="h-8 w-8 mb-2 opacity-40" />
                <p className="text-sm">No messages yet.</p>
              </div>
            ) : (
              localMsgs.map((m) => {
                const isOut = m.direction === "out";
                return (
                  <div key={m.id} className={cn("flex", isOut ? "justify-end" : "justify-start")}>
                    <div className={cn(
                      "max-w-[75%] rounded-xl px-3.5 py-2.5",
                      isOut ? "bg-[#111] text-white" : "bg-gray-100 text-[#222]"
                    )}>
                      <p className="text-sm leading-relaxed">{m.body}</p>
                      <p className={cn("text-[10px] mt-1", isOut ? "text-gray-400" : "text-gray-500")}>
                        {timeAgo(m.createdAt)}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          {(status === "human_review" || status === "needs_action") && (() => {
            const reason = nba?.reason ?? aiSummary ?? "AI escalated this conversation for human review.";
            const suggestion = latestOutbound?.body
              ?? (nbaInfo ? `${nbaInfo.headline}.` : null)
              ?? aiSummary
              ?? "";
            return (
              <div className="border-t border-[#f0f0f0] bg-amber-50/60 px-4 py-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-amber-900">Review &amp; respond</p>
                    <p className="text-[11px] text-amber-800/90 leading-relaxed mt-0.5">
                      <span className="font-medium">Why:</span> {reason}
                    </p>
                    {suggestion && (
                      <div className="mt-2 rounded-lg border border-amber-200 bg-white px-2.5 py-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 mb-1">Suggested reply</p>
                        <p className="text-[12px] text-[#333] leading-relaxed line-clamp-3">{suggestion}</p>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {suggestion && (
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 text-[11px] px-2.5 bg-amber-600 hover:bg-amber-700 text-white"
                          onClick={() => { setBody(suggestion); composeRef.current?.focus(); }}
                        >
                          Use suggestion
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px] px-2.5 border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
                        onClick={() => sendDraftAndResume(body || (suggestion ?? ""))}
                      >
                        <Sparkles className="h-3 w-3 mr-1" />
                        Send &amp; resume AI
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 text-[11px] px-2.5 text-amber-900 hover:bg-amber-100"
                        onClick={() => composeRef.current?.focus()}
                      >
                        Keep paused
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
          <div className="border-t border-[#f0f0f0] p-4">
            <form onSubmit={handleSend} className="flex gap-2">
              <Textarea
                ref={composeRef}
                placeholder="Type a message…"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={2}
                className="resize-none flex-1 text-sm"
              />
              <Button
                type="submit"
                disabled={sending || !body.trim()}
                size="icon"
                className="self-end h-10 w-10 shrink-0"
                aria-label="Send"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </form>
          </div>
        </div>
      </TabsContent>

      {/* ── NOTES TAB ── */}
      <TabsContent value="notes" className="mt-0">
        <div className="rounded-xl border border-[#f0f0f0] bg-white p-5">
          {notes ? (
            <p className="text-sm text-[#333] leading-relaxed whitespace-pre-wrap">{notes}</p>
          ) : (
            <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
              <p className="text-sm">No notes yet.</p>
            </div>
          )}
        </div>
      </TabsContent>

      {/* ── TIMELINE TAB ── */}
      <TabsContent value="timeline" className="mt-0">
        <div className="rounded-xl border border-[#f0f0f0] bg-white p-5">
          {timelineItems.length ? (
            <Timeline items={timelineItems} />
          ) : (
            <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
              <Activity className="h-8 w-8 mb-2 opacity-40" />
              <p className="text-sm">No activity yet.</p>
            </div>
          )}
        </div>
        <div className="mt-4 rounded-xl border border-[#f0f0f0] bg-[#fafafa] p-5">
          <div className="flex items-center gap-2 mb-3">
            <CalendarCheck className="h-4 w-4 text-gray-500" />
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Confirmed facts</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              intent && { label: "Intent", value: intent },
              timeline && { label: "Timeline", value: timeline },
              budget && { label: "Budget", value: budget },
              area && { label: "Area", value: area },
            ].filter(Boolean).map((item) => (
              <span key={(item as { label: string }).label} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-green-50 text-green-800 border border-green-200">
                <Check className="h-2.5 w-2.5 shrink-0" />
                {(item as { label: string; value: string }).label}: {(item as { label: string; value: string }).value}
              </span>
            ))}
            {![intent, timeline, budget, area].some(Boolean) && (
              <p className="text-xs text-muted-foreground">No confirmed data yet.</p>
            )}
          </div>
        </div>
      </TabsContent>
    </Tabs>
    </>
  );
}

function SummaryCell({
  label,
  value,
  highlight,
  truncate,
}: {
  label: string;
  value: string;
  highlight?: "ai" | "agent" | "next";
  truncate?: boolean;
}) {
  const valueClass = cn(
    "text-xs font-medium mt-0.5 leading-snug",
    truncate && "truncate block",
    highlight === "ai" && "text-sky-700",
    highlight === "agent" && "text-emerald-700",
    highlight === "next" && "text-indigo-700",
    !highlight && "text-[#111]",
  );
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={valueClass}>{value}</p>
    </div>
  );
}

function SnapshotCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="text-xs font-medium text-[#111] truncate mt-0.5">{value}</p>
    </div>
  );
}
