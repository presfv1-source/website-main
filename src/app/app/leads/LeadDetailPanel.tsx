"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Send, X, CalendarCheck, ArrowRight, Sparkles, Check, Circle,
  UserCheck, Users, ChevronDown, ChevronUp, Loader2, Phone,
  RotateCcw, CheckSquare, Bot, AlertTriangle, PhoneCall, DollarSign,
} from "lucide-react";
import { TriggerAiActionModal } from "@/components/app/TriggerAiActionModal";
import { SLACountdown } from "@/components/app/SLACountdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import type { Lead } from "@/lib/types";
import type { HandoffPacket } from "@/lib/handoff/packet";
import type { ScoreBreakdown } from "@/lib/pipeline/scoring";
import { cn } from "@/lib/utils";

const OUTCOME_OPTIONS = [
  { value: "converted", label: "Consultation Booked", color: "bg-green-50 border-green-300 text-green-700 hover:bg-green-100" },
  { value: "rescheduled", label: "Rescheduled", color: "bg-amber-50 border-amber-300 text-amber-700 hover:bg-amber-100" },
  { value: "no_show", label: "No Show", color: "bg-orange-50 border-orange-300 text-orange-700 hover:bg-orange-100" },
  { value: "lost", label: "Not Interested", color: "bg-red-50 border-red-300 text-red-700 hover:bg-red-100" },
  { value: "wrong_number", label: "Wrong Number", color: "bg-slate-50 border-slate-300 text-slate-600 hover:bg-slate-100" },
  { value: "referred_out", label: "Referred Out", color: "bg-purple-50 border-purple-300 text-purple-700 hover:bg-purple-100" },
] as const;

type OutcomeValue = typeof OUTCOME_OPTIONS[number]["value"];

function getSuggestedOutcome(nbaAction?: string | null, taskType?: string | null): OutcomeValue | "" {
  if (taskType === "consultation") return "converted";
  if (taskType === "callback") return "converted";
  if (nbaAction === "secure_commitment") return "converted";
  if (nbaAction === "await_agent_response") return "converted";
  return "";
}

const OWNERSHIP_CONFIG: Record<string, { label: string; dotColor: string; badgeCls: string }> = {
  ai_owned:    { label: "AI Active",         dotColor: "bg-blue-500",   badgeCls: "bg-blue-50 border-blue-200 text-blue-700" },
  human_owned: { label: "Waiting for Agent", dotColor: "bg-amber-500",  badgeCls: "bg-amber-50 border-amber-200 text-amber-700" },
  team_queue:  { label: "In Queue",          dotColor: "bg-purple-500", badgeCls: "bg-purple-50 border-purple-200 text-purple-700" },
  closed:      { label: "Closed",            dotColor: "bg-gray-400",   badgeCls: "bg-gray-50 border-gray-200 text-gray-500" },
};

const AI_PAUSED_CONFIG = {
  label: "AI Paused",
  dotColor: "bg-amber-500",
  badgeCls: "bg-amber-50 border-amber-200 text-amber-700",
};

interface LeadDetailPanelProps {
  lead: Lead;
  onClose: () => void;
  isOwner: boolean;
  role?: "owner" | "broker" | "agent";
  callbackSlaMins?: number;
}

interface AgentTaskLike {
  id: string;
  commitmentDetail: string | null;
  deadline: string | null;
  status: string;
  agentName: string | null;
  taskType?: string | null;
}

export function LeadDetailPanel({ lead, onClose, isOwner, role = "agent", callbackSlaMins = 30 }: LeadDetailPanelProps) {
  const [messages, setMessages] = useState<{ id: string; direction: "in" | "out"; body: string; createdAt: string }[]>([]);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [handoffPacket, setHandoffPacket] = useState<HandoffPacket | null>(null);
  const [scoreBreakdown, setScoreBreakdown] = useState<ScoreBreakdown | null>(null);
  const [tasks, setTasks] = useState<AgentTaskLike[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showCompose, setShowCompose] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [handingBack, setHandingBack] = useState(false);
  const [showOutcomePanel, setShowOutcomePanel] = useState(false);
  const [selectedOutcome, setSelectedOutcome] = useState<OutcomeValue | "">(getSuggestedOutcome(lead.nbaAction, lead.activeTaskType));
  const [outcomeNote, setOutcomeNote] = useState("");
  const [submittingOutcome, setSubmittingOutcome] = useState(false);
  const [localOutcomeType, setLocalOutcomeType] = useState<string>(lead.outcomeType ?? "");

  const isBrokerOrAbove = isOwner || role === "broker" || role === "owner";
  const reassignmentNote = typeof (lead.metadata as Record<string, unknown> | null)?.reassignmentNote === "string"
    ? (lead.metadata as Record<string, unknown>).reassignmentNote as string
    : null;

  const fetchState = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/v2/leads/${lead.id}/state`, { credentials: "include" });
      const data = await res.json();
      if (data.success && data.data) {
        setHandoffPacket(data.data.handoffPacket ?? null);
        setScoreBreakdown(data.data.scoreBreakdown ?? null);
        setTasks(data.data.tasks ?? []);
        const mapped = (data.data.messages ?? []).map((m: { id: string; direction: string; body: string; createdAt: string }) => ({
          id: m.id,
          direction: m.direction === "inbound" ? "in" : "out",
          body: m.body,
          createdAt: m.createdAt,
        }));
        setMessages(mapped);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, [lead.id]);

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  // Update suggested outcome from fetched active task if not already set from lead props
  useEffect(() => {
    if (tasks.length > 0) {
      const activeTask = tasks.find((t) => t.status === "pending" || t.status === "overdue");
      if (activeTask?.taskType) {
        setSelectedOutcome((prev) => prev || getSuggestedOutcome(lead.nbaAction, activeTask.taskType));
      }
    }
  }, [tasks, lead.nbaAction]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: lead.phone ?? "", body: body.trim(), leadId: lead.id }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Message sent");
        setBody("");
        setMessages((prev) => [
          ...prev,
          { id: `msg-${Date.now()}`, direction: "out", body: body.trim(), createdAt: new Date().toISOString() },
        ]);
      } else {
        toast.error(data.error?.message ?? "Failed to send");
      }
    } catch {
      toast.error("Failed to send");
    } finally {
      setSending(false);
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
        fetchState();
      } else {
        toast.error("Failed to return lead to AI");
      }
    } catch {
      toast.error("Failed to return lead to AI");
    } finally {
      setHandingBack(false);
    }
  }

  async function handleOutcomeSubmit() {
    if (submittingOutcome || !selectedOutcome) return;
    setSubmittingOutcome(true);
    const activeTaskId = tasks.find((t) => t.status === "pending" || t.status === "overdue")?.id;
    try {
      const res = await fetch(`/api/v2/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          outcomeType: selectedOutcome,
          outcomeNote: outcomeNote.trim() || undefined,
          ...(activeTaskId ? { agentTaskId: activeTaskId } : {}),
        }),
      });
      if (res.ok) {
        setLocalOutcomeType(selectedOutcome);
        setShowOutcomePanel(false);
        setSelectedOutcome("");
        setOutcomeNote("");
        toast.success("Outcome recorded");
        fetchState();
      } else {
        toast.error("Failed to record outcome");
      }
    } catch {
      toast.error("Failed to record outcome");
    } finally {
      setSubmittingOutcome(false);
    }
  }

  function handleCopyOpener() {
    if (!handoffPacket?.suggestedOpener) return;
    navigator.clipboard.writeText(handoffPacket.suggestedOpener).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => undefined);
  }

  const ownershipState = lead.ownershipState;
  const aiPaused = lead.status === "human_review" || lead.status === "needs_action";
  const ownerCfg = ownershipState
    ? (ownershipState === "ai_owned" && aiPaused ? AI_PAUSED_CONFIG : OWNERSHIP_CONFIG[ownershipState])
    : null;
  const primaryTask = tasks.find((t) => t.status === "pending" || t.status === "overdue");

  return (
    <>
      {showAiModal && (
        <TriggerAiActionModal
          leadId={lead.id}
          leadName={lead.name ?? undefined}
          leadPhone={lead.phone ?? undefined}
          onClose={() => setShowAiModal(false)}
          onSent={() => {
            setShowAiModal(false);
            fetchState();
          }}
        />
      )}
      <div className="fixed inset-0 z-50 bg-black/20" aria-hidden onClick={onClose} />
      <div className="fixed right-0 top-0 z-50 h-full w-full md:w-[400px] bg-white shadow-2xl border-l border-[#f0f0f0] flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#f0f0f0] shrink-0">
          <div className="min-w-0">
            <h2 className="font-display font-semibold text-lg text-[#111] truncate">{lead.name}</h2>
            <p className="text-sm text-[#999] mt-0.5 truncate">{lead.phone ?? "—"}</p>
          </div>
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={onClose} aria-label="Close">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-[#ccc]" />
            </div>
          ) : (
            <div className="p-5 space-y-5">

              {/* Ownership Badge */}
              {ownerCfg && (
                <div className="flex items-center gap-2 flex-wrap">
                  <div className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold", ownerCfg.badgeCls)}>
                    <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", ownerCfg.dotColor)} />
                    {ownerCfg.label}
                  </div>
                  {ownershipState === "human_owned" && (
                    <SLACountdown ownershipChangedAt={lead.ownershipChangedAt ?? null} slaMins={callbackSlaMins} />
                  )}
                </div>
              )}

              {/* Reassignment context note */}
              {reassignmentNote && (
                <div className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-blue-500 mb-0.5">Reassignment context</p>
                  <p className="text-[12px] text-blue-800">{reassignmentNote}</p>
                </div>
              )}

              {/* Financing Status */}
              {(() => {
                const meta = lead.metadata as Record<string, unknown> | null;
                const financing = meta?.financing as string | undefined;
                if (!financing) return null;
                const preapprovalAmount = meta?.preapproval_amount as string | undefined;
                const lenderName = meta?.lender_name as string | undefined;
                const isStrong = financing === "pre-approved" || financing === "cash";
                return (
                  <div className={cn("rounded-2xl border px-4 py-3", isStrong ? "border-emerald-200 bg-emerald-50" : "border-[#f0f0f0] bg-[#fafafa]")}>
                    <div className="flex items-center gap-2 mb-1">
                      <DollarSign className="h-3.5 w-3.5 text-emerald-600" />
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#999]">Financing</p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={cn(
                        "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold border",
                        financing === "pre-approved" ? "bg-emerald-100 text-emerald-700 border-emerald-200" :
                        financing === "cash" ? "bg-green-100 text-green-700 border-green-200" :
                        financing === "in-progress" ? "bg-blue-50 text-blue-600 border-blue-200" :
                        "bg-gray-50 text-gray-500 border-gray-200"
                      )}>
                        {financing === "pre-approved" ? "Pre-Approved" : financing === "cash" ? "Cash Buyer" : financing === "in-progress" ? "In Progress" : financing === "not-yet" ? "Not Yet" : financing}
                      </span>
                      {preapprovalAmount && (
                        <span className="text-[12px] font-semibold text-[#333]">${Number(preapprovalAmount).toLocaleString()}</span>
                      )}
                    </div>
                    {lenderName && (
                      <p className="text-[11px] text-[#777] mt-1">Lender: {lenderName}</p>
                    )}
                  </div>
                );
              })()}

              {/* AI Operations Card */}
              <div className="rounded-2xl border border-[#f0f0f0] bg-white overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-[#f0f0f0]">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#999]">Conversion summary</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {handoffPacket && handoffPacket.qualificationPct > 0 && (
                      <span className="text-[11px] font-bold text-[#555] tabular-nums">{handoffPacket.qualificationPct}%</span>
                    )}
                    {handoffPacket && (
                      <button onClick={() => setExpanded((v) => !v)} className="text-[#aaa] hover:text-[#555] transition-colors">
                        {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                {/* Suggested Opener — only for human_owned leads */}
                {handoffPacket?.suggestedOpener && ownershipState === "human_owned" && (
                  <div className="px-4 py-3">
                    <p className="text-[10px] font-semibold text-[#aaa] uppercase tracking-wider mb-1.5">Suggested Opener</p>
                    <div className="flex items-start gap-2">
                      <p className="text-[12px] text-[#444] leading-relaxed flex-1 italic">&ldquo;{handoffPacket.suggestedOpener}&rdquo;</p>
                      <button
                        onClick={handleCopyOpener}
                        className={cn(
                          "shrink-0 text-[10px] font-medium px-2 py-1 rounded-md border transition-colors",
                          copied ? "text-green-700 border-green-200 bg-green-50" : "text-[#999] border-[#f0f0f0] hover:text-[#555] hover:border-[#ddd]"
                        )}
                      >
                        {copied ? "Copied!" : "Copy"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Expanded facts */}
                {expanded && handoffPacket && (
                  <div className="border-t border-[#f0f0f0] px-4 py-3 space-y-3 bg-[#fafafa]">
                    {handoffPacket.confirmedFacts.length > 0 && (
                      <div>
                        <p className="text-[10px] font-semibold text-[#aaa] uppercase tracking-wider mb-1.5">What we know</p>
                        <div className="flex flex-wrap gap-1.5">
                          {handoffPacket.confirmedFacts.map((fact) => (
                            <span key={fact.field} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-green-50 text-green-800 border border-green-200">
                              <Check className="h-2.5 w-2.5 shrink-0" />
                              {fact.label}: {fact.value}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {handoffPacket.missingFacts.length > 0 && (
                      <div>
                        <p className="text-[10px] font-semibold text-[#aaa] uppercase tracking-wider mb-1.5">Still needed</p>
                        <div className="flex flex-wrap gap-1.5">
                          {handoffPacket.missingFacts.map((field) => (
                            <span key={field} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                              <Circle className="h-2.5 w-2.5 shrink-0" />
                              {field}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {handoffPacket.pendingLeadQuestions.length > 0 && (
                      <div>
                        <p className="text-[10px] font-semibold text-[#aaa] uppercase tracking-wider mb-1.5">Pending questions</p>
                        <ul className="space-y-1">
                          {handoffPacket.pendingLeadQuestions.map((q, i) => (
                            <li key={i} className="text-[12px] text-[#444] flex items-start gap-1.5">
                              <span className="text-sky-500 mt-0.5 shrink-0">•</span>{q}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {handoffPacket.promisedNextStep && (
                      <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
                        <p className="text-[10px] font-semibold text-blue-600 uppercase tracking-wider mb-0.5">Promised next step</p>
                        <p className="text-[12px] text-blue-900">{handoffPacket.promisedNextStep}</p>
                        {handoffPacket.deadline && (
                          <p className="text-[10px] font-medium text-red-600 mt-1">
                            Deadline: {new Date(handoffPacket.deadline).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                          </p>
                        )}
                      </div>
                    )}
                    {handoffPacket.recommendedTask && (
                      <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                        <ArrowRight className="h-3.5 w-3.5 text-slate-500 mt-0.5 shrink-0" />
                        <div>
                          <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-0.5">Recommended action</p>
                          <p className="text-[12px] text-[#222] font-medium">{handoffPacket.recommendedTask}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Active task callout */}
              {primaryTask && (
                <div className={cn("rounded-xl border p-4", primaryTask.status === "overdue" ? "bg-red-50 border-red-200" : "bg-blue-50 border-blue-200")}>
                  <div className="flex items-center gap-2">
                    <CalendarCheck className={cn("h-4 w-4 shrink-0", primaryTask.status === "overdue" ? "text-red-600" : "text-blue-600")} />
                    <p className={cn("text-[11px] font-bold uppercase tracking-wider", primaryTask.status === "overdue" ? "text-red-700" : "text-blue-700")}>
                      {primaryTask.status === "overdue" ? "Overdue Task" : "Committed Task"}
                    </p>
                  </div>
                  {primaryTask.commitmentDetail && (
                    <p className="text-[13px] font-medium text-[#222] mt-1">{primaryTask.commitmentDetail}</p>
                  )}
                  <div className="flex items-center gap-3 mt-1 flex-wrap">
                    {primaryTask.agentName && <span className="text-[11px] text-[#666]">Agent: {primaryTask.agentName}</span>}
                    {primaryTask.deadline && (
                      <span className="text-[11px] text-[#999]">
                        Due: {new Date(primaryTask.deadline).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Role-aware Primary Actions */}
              {isBrokerOrAbove ? (
                /* Broker/Owner Actions */
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#999] mb-2">Actions</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs h-8 gap-1.5 justify-start"
                      onClick={() => window.open(`/app/leads?id=${lead.id}`, "_self")}
                    >
                      <Users className="h-3.5 w-3.5" />
                      Assign / Reassign
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs h-8 gap-1.5 justify-start"
                      onClick={() => window.open(`/app/leads?id=${lead.id}&action=escalate`, "_self")}
                    >
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                      Escalate
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs h-8 gap-1.5 justify-start"
                      onClick={() => setShowAiModal(true)}
                    >
                      <Bot className="h-3.5 w-3.5 text-blue-500" />
                      Trigger AI Action
                    </Button>
                    <Button
                      size="sm"
                      className="text-xs h-8 gap-1.5 justify-start bg-[#111] hover:bg-[#222] text-white"
                      onClick={() => window.open(`/app/leads?id=${lead.id}`, "_self")}
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                      Full View
                    </Button>
                  </div>

                  {/* Manual Override — broker/owner only, collapsible */}
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => setShowCompose((v) => !v)}
                      className="flex items-center gap-1.5 text-[11px] font-medium text-[#aaa] hover:text-[#555] transition-colors"
                    >
                      {showCompose ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                      Manual Override (send message)
                    </button>
                    {showCompose && (
                      <div className="mt-2 space-y-2">
                        <div className="space-y-2 max-h-32 overflow-y-auto">
                          {messages.slice(-4).map((m) => (
                            <div
                              key={m.id}
                              className={cn(
                                "rounded-xl px-3 py-2 text-[11px] max-w-[90%]",
                                m.direction === "out" ? "ml-auto bg-[#111] text-white" : "bg-[#f5f5f5] text-[#111]"
                              )}
                            >
                              {m.body}
                            </div>
                          ))}
                        </div>
                        <form onSubmit={handleSend} className="flex gap-2">
                          <Textarea
                            placeholder="Type your message..."
                            value={body}
                            onChange={(e) => setBody(e.target.value)}
                            rows={2}
                            className="resize-none flex-1 rounded-xl border-[#e2e2e2] text-sm"
                          />
                          <Button
                            type="submit"
                            disabled={sending || !body.trim()}
                            size="icon"
                            className="shrink-0 min-h-[40px] min-w-[40px] bg-[#111] hover:opacity-90"
                            aria-label="Send"
                          >
                            <Send className="h-4 w-4" />
                          </Button>
                        </form>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Agent Actions */
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#999] mb-2">Actions</p>
                  <div className="grid grid-cols-2 gap-2 mb-3">
                    <Button
                      size="sm"
                      className="text-xs h-8 gap-1.5 justify-start bg-[#111] hover:bg-[#222] text-white"
                      onClick={() => setShowCompose((v) => !v)}
                    >
                      <Phone className="h-3.5 w-3.5" />
                      Contact Lead
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!primaryTask}
                      title={!primaryTask ? "No active task — outcome recording requires a pending or overdue task" : undefined}
                      className={cn("text-xs h-8 gap-1.5 justify-start", showOutcomePanel && "border-blue-300 text-blue-600")}
                      onClick={() => setShowOutcomePanel((v) => !v)}
                    >
                      <CheckSquare className="h-3.5 w-3.5 text-green-600" />
                      {localOutcomeType ? "Change Outcome" : "Record Outcome"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs h-8 gap-1.5 justify-start"
                      onClick={handleHandBack}
                      disabled={handingBack}
                    >
                      {handingBack ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5 text-blue-500" />
                      )}
                      Hand Back to AI
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs h-8 gap-1.5 justify-start"
                      onClick={() => window.open(`/app/leads?id=${lead.id}`, "_self")}
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                      Full View
                    </Button>
                  </div>

                  {/* Outcome already recorded */}
                  {localOutcomeType && !showOutcomePanel && (
                    <p className="text-[11px] text-emerald-600 font-medium mb-3 flex items-center gap-1">
                      <CheckSquare className="h-3 w-3" />
                      Outcome: {OUTCOME_OPTIONS.find((o) => o.value === localOutcomeType)?.label ?? localOutcomeType}
                    </p>
                  )}

                  {/* Inline outcome selector */}
                  {showOutcomePanel && (
                    <div className="mb-3 rounded-xl border border-[#efefef] bg-[#fafafa] p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#aaa] flex items-center gap-1 mb-2">
                        <PhoneCall className="h-3 w-3" />
                        What happened on this contact?
                      </p>
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {(() => {
                          const activeTask = tasks.find((t) => t.status === "pending" || t.status === "overdue");
                          const taskType = activeTask?.taskType ?? lead.activeTaskType;
                          return OUTCOME_OPTIONS.filter((opt) =>
                            !(taskType === "consultation" && opt.value === "wrong_number")
                          );
                        })().map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={submittingOutcome}
                            onClick={() => setSelectedOutcome(selectedOutcome === opt.value ? "" : opt.value)}
                            className={cn(
                              "text-[10px] font-medium px-2 py-0.5 rounded-full border transition-colors disabled:opacity-50",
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
                          <Textarea
                            value={outcomeNote}
                            onChange={(e) => setOutcomeNote(e.target.value)}
                            placeholder="Optional note (e.g. follow up Tuesday at 2pm)"
                            rows={2}
                            className="resize-none text-[11px] mb-2 rounded-lg"
                          />
                          <Button
                            size="sm"
                            disabled={submittingOutcome}
                            onClick={handleOutcomeSubmit}
                            className="gap-1.5 text-xs bg-[#111] hover:bg-[#222] text-white"
                          >
                            {submittingOutcome ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckSquare className="h-3.5 w-3.5" />}
                            Confirm Outcome
                          </Button>
                        </>
                      )}
                    </div>
                  )}

                  {/* Agent: compose message (Contact Lead expands it) */}
                  {showCompose && (
                    <div className="space-y-2">
                      <div className="space-y-2 max-h-36 overflow-y-auto">
                        {messages.slice(-5).map((m) => (
                          <div
                            key={m.id}
                            className={cn(
                              "rounded-xl px-3 py-2 text-[11px] max-w-[90%]",
                              m.direction === "out" ? "ml-auto bg-[#111] text-white" : "bg-[#f5f5f5] text-[#111]"
                            )}
                          >
                            {m.body}
                          </div>
                        ))}
                        {messages.length === 0 && (
                          <p className="text-[11px] text-[#aaa]">No messages yet.</p>
                        )}
                      </div>
                      <form onSubmit={handleSend} className="flex gap-2">
                        <Textarea
                          placeholder="Type your message..."
                          value={body}
                          onChange={(e) => setBody(e.target.value)}
                          rows={2}
                          className="resize-none flex-1 rounded-xl border-[#e2e2e2] text-sm"
                        />
                        <Button
                          type="submit"
                          disabled={sending || !body.trim()}
                          size="icon"
                          className="shrink-0 min-h-[40px] min-w-[40px] bg-[#111] hover:opacity-90"
                          aria-label="Send"
                        >
                          <Send className="h-4 w-4" />
                        </Button>
                      </form>
                    </div>
                  )}
                </div>
              )}

              {/* Score */}
              {scoreBreakdown && (
                <div className="rounded-xl border border-[#f0f0f0] bg-[#fafafa] p-4">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#999]">Qualification Score</p>
                    <span className={cn("text-[28px] font-extrabold tabular-nums leading-none",
                      scoreBreakdown.total >= 70 ? "text-green-600" : scoreBreakdown.total >= 40 ? "text-amber-500" : "text-red-500"
                    )}>
                      {scoreBreakdown.total}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#f0f0f0] overflow-hidden">
                    <div
                      className={cn("h-full rounded-full", scoreBreakdown.total >= 70 ? "bg-green-500" : scoreBreakdown.total >= 40 ? "bg-amber-500" : "bg-red-500")}
                      style={{ width: `${scoreBreakdown.total}%` }}
                    />
                  </div>
                  {lead.aiSummary && (
                    <p className="text-[12px] text-[#777] mt-3 leading-relaxed">{lead.aiSummary}</p>
                  )}
                </div>
              )}

            </div>
          )}
        </div>
      </div>
    </>
  );
}
