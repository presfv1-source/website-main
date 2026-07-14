"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import {
  Send, X, CheckCircle2, AlertTriangle, AlertCircle, Clock, Check, Circle,
  ThumbsUp, ThumbsDown, Sparkles, Loader2, CalendarCheck,
  Activity, Phone, MessageSquare, User, MoreHorizontal,
  XCircle, Pencil, RotateCcw, Search,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { getCanonicalLeadState, type LeadCanonicalState } from "@/lib/leads/canonical-state";
import {
  formatRelativePast,
  formatDeadlineCountdown,
  formatLastSeen,
} from "@/lib/ui/relative-time";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetClose,
} from "@/components/ui/sheet";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { cn } from "@/lib/utils";
import { MessageThread } from "@/components/app/MessageThread";
import { buildThread, getMessageKind, formatCallDuration } from "@/lib/messages";
import type { Lead, LeadStatus, Message } from "@/lib/types";
import { computeLeadScore, generateQualificationExplanation, type ScoreBreakdown } from "@/lib/pipeline/scoring";
import type { NbaAction } from "@/lib/nba/engine";
import type { HandoffPacket } from "@/lib/handoff/packet";
import { useLivePoll } from "@/hooks/useLivePoll";
import {
  buildCommandSummary,
  buildPrimaryActions,
  buildStatusPill,
  humanizeField,
  STATUS_SELECT_OPTIONS,
  TONE_BG,
  TONE_BORDER,
  TONE_TEXT,
  TONE_ICON_BG,
  type PrimaryActionKey,
} from "@/lib/ui/labels";
import { triggerAiFollowUp } from "@/lib/leads/ai-follow-up-client";
import { RescheduleDialog } from "@/components/app/RescheduleDialog";
import { formatSource } from "@/lib/sms/formatters";
import { buildLeadOperatingState } from "@/lib/leads/operating-state";
import { OwnershipControls } from "@/app/app/leads/[id]/OwnershipControls";
import { NoteComposer } from "@/app/app/leads/[id]/NoteComposer";
import { ExportButton } from "@/app/app/leads/[id]/ExportButton";
import {
  leadWorkspaceErrorForStatus,
  resolveCrmLinkState,
  type LeadWorkspaceLoadError,
} from "@/lib/ui/lead-workspace";

interface AgentTask {
  id: string;
  leadId: string;
  agentId: string | null;
  taskType: string;
  commitmentDetail: string | null;
  deadline: string;
  status: "pending" | "completed" | "overdue" | "canceled" | "rescheduled" | "no_show";
  escalated: boolean;
  escalatedAt: string | null;
  completionNotes: string | null;
  completedAt: string | null;
  createdAt: string;
  agentName: string | null;
}

interface InternalLeadNote {
  id: string;
  content: string;
  createdAt: string;
  userName: string | null;
}

interface LeadDrawerProps {
  leadId: string | null;
  open: boolean;
  onClose: () => void;
  callbackSlaMins?: number;
  focusAssign?: boolean;
  initialTab?: "overview" | "messages";
}


// Manual status-change options — shared canonical list from
// lib/ui/labels.ts (UI audit 2026-06-11). The drawer, the lead detail
// page, and owner tools all offer the same statuses with the same words.
const STATUS_OPTIONS = STATUS_SELECT_OPTIONS;

const NEEDS_ACTION_REASONS: { value: string; label: string }[] = [
  { value: "no_response", label: "No response" },
  { value: "asked_for_call", label: "Asked for call" },
  { value: "invalid_number", label: "Invalid number" },
  { value: "schedule_request", label: "Scheduling request" },
  { value: "other", label: "Other" },
];

function intentLabel(intentType: string): string {
  if (intentType === "unknown") return "Unknown";
  return intentType.charAt(0).toUpperCase() + intentType.slice(1);
}

// Relative-time helpers are centralised in src/lib/ui/relative-time.ts so
// every surface (drawer, full page, SLA badge) coarsens the same way and
// never leaks raw minutes for long-overdue leads.
function timeAgo(dateStr: string | null | undefined): string {
  return formatRelativePast(dateStr);
}

/**
 * Compute the overdue suffix used in the consolidated header pill
 * (audit 2026-05-19, round 2). Returns null when the SLA has not been
 * breached — callers should suppress the suffix in that case rather
 * than rendering "0m". Mirrors the breach math previously inlined in
 * <SLACountdown>; coarsens to hours/days so we never render raw
 * minutes for long-overdue leads.
 */
function overdueSuffix(
  ownershipChangedAt: string | Date | null | undefined,
  slaMins: number,
): string | null {
  if (!ownershipChangedAt) return null;
  const startMs =
    typeof ownershipChangedAt === "string"
      ? new Date(ownershipChangedAt).getTime()
      : ownershipChangedAt.getTime();
  if (!Number.isFinite(startMs)) return null;
  const elapsedMs = Date.now() - startMs;
  const slaMs = slaMins * 60_000;
  const overdueMs = elapsedMs - slaMs;
  if (overdueMs <= 0) return null;
  const DAY = 24 * 60 * 60_000;
  // Task #181 spec — only "Overdue" (<1 day) or "Overdue Nd" (whole days).
  // No hour/minute granularity in the status pill.
  if (overdueMs < DAY) return "Overdue";
  return `Overdue ${Math.floor(overdueMs / DAY)}d`;
}

function deadlineCountdown(deadline: string | null | undefined): string | null {
  return formatDeadlineCountdown(deadline);
}

function formatAbsDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}

function deriveNbaDisplay(action: NbaAction | null | undefined, reason: string | null | undefined, lead: Lead): {
  headline: string;
  why: string;
  primaryLabel: string;
  primaryAction: "re_engage_ai" | "call" | "book" | "mark_dead" | "qualify" | "assign" | "escalate" | "none";
} {
  const daysCold = lead.lastMessageAt
    ? Math.floor((Date.now() - new Date(lead.lastMessageAt).getTime()) / 86400000)
    : null;

  const coldSuffix = daysCold !== null ? ` Last reply ${daysCold}d ago.` : "";

  switch (action) {
    case "re_engage":
      return {
        headline: "Re-engage lead",
        why: reason ?? `This lead has gone cold.${coldSuffix}`,
        primaryLabel: "Send AI re-engagement",
        primaryAction: "re_engage_ai",
      };
    case "route_now":
      return {
        headline: "Route to agent",
        why: reason ?? "This lead is ready for human follow-up.",
        primaryLabel: "Qualify lead",
        primaryAction: "qualify",
      };
    case "secure_commitment":
      return {
        headline: "Book consultation",
        why: reason ?? "Lead is warm — time to lock in a meeting.",
        primaryLabel: "Call now",
        primaryAction: "call",
      };
    case "escalate":
      return {
        headline: "Escalate lead",
        why: reason ?? "This lead needs immediate attention.",
        primaryLabel: "Flag for review",
        primaryAction: "escalate",
      };
    case "mark_stale":
      return {
        headline: "Archive this lead",
        why: reason ?? "No engagement after multiple attempts.",
        primaryLabel: "Mark as dead",
        primaryAction: "mark_dead",
      };
    case "continue_qualifying":
      return {
        headline: "Continue qualifying",
        why: reason ?? "AI is actively working to gather missing details.",
        primaryLabel: "Return to AI",
        primaryAction: "re_engage_ai",
      };
    case "await_agent_response":
      return {
        headline: "Agent follow-up needed",
        why: reason ?? "Lead is waiting on an agent response.",
        primaryLabel: "Call now",
        primaryAction: "call",
      };
    case "flag_review":
      return {
        headline: "Review this lead",
        why: reason ?? "Lead has flags requiring human review.",
        primaryLabel: "Flag for review",
        primaryAction: "escalate",
      };
    case "hold":
      return {
        headline: "Lead is on hold",
        why: reason ?? "Lead is paused pending more information.",
        primaryLabel: "Call now",
        primaryAction: "call",
      };
    default:
      return {
        headline: "Review lead",
        why: reason ?? "Check this lead for next steps.",
        primaryLabel: "Call now",
        primaryAction: "call",
      };
  }
}

function qualificationPath(scoreBreakdown: ScoreBreakdown | null, meta: Record<string, unknown>): {
  steps: string[];
  currentStep: number;
} {
  const steps = [
    "Contact made",
    "Partial qualification",
    "Missing details",
    "No next step booked",
  ];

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

export function LeadDrawer({
  leadId,
  open,
  onClose,
  callbackSlaMins = 30,
  focusAssign = false,
  initialTab = "overview",
}: LeadDrawerProps) {
  const [lead, setLead] = useState<Lead | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [handoffPacket, setHandoffPacket] = useState<HandoffPacket | null>(null);
  const [leadEvents, setLeadEvents] = useState<LeadEventRow[]>([]);
  const [notes, setNotes] = useState<InternalLeadNote[]>([]);
  const [viewer, setViewer] = useState({ canManageBrokerage: false, demoEnabled: false });
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<LeadWorkspaceLoadError | null>(null);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([]);
  const [showReasonPicker, setShowReasonPicker] = useState(false);
  const [justQualified, setJustQualified] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [justFlagged, setJustFlagged] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [highlightThreadId, setHighlightThreadId] = useState<string | null>(null);

  // When Activity deep-links into Messages, scroll the target item into view
  // and pulse a ring highlight for ~1.6s so the user sees where they landed.
  useEffect(() => {
    if (!highlightThreadId || activeTab !== "messages") return;
    const t = window.setTimeout(() => {
      const el = document.getElementById(highlightThreadId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 80);
    const clear = window.setTimeout(() => setHighlightThreadId(null), 1600);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(clear);
    };
  }, [highlightThreadId, activeTab]);

  const jumpToThreadItem = useCallback((domId: string) => {
    setActiveTab("messages");
    setHighlightThreadId(domId);
  }, []);
  const [drawerReassignmentNote, setDrawerReassignmentNote] = useState("");
  const [assignPickerOpen, setAssignPickerOpen] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const fetchState = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/v2/leads/${id}/state`, { credentials: "include" });
      const data = await res.json();
      if (res.ok && data.success && data.data) {
        const enrichedLead = {
          ...data.data.lead,
          ownershipState: data.data.ownershipState ?? data.data.lead?.ownershipState,
          conversationState: data.data.conversationState ?? data.data.lead?.conversationState,
          nbaAction: data.data.nbaAction ?? data.data.lead?.nbaAction,
          riskLevel: data.data.riskLevel ?? data.data.lead?.riskLevel,
        };
        setLead(enrichedLead as Lead);
        setMessages(data.data.messages as Message[]);
        setTasks(data.data.tasks as AgentTask[]);
        setHandoffPacket((data.data.handoffPacket ?? null) as HandoffPacket | null);
        setLeadEvents((data.data.events ?? []) as LeadEventRow[]);
        setNotes((data.data.notes ?? []) as InternalLeadNote[]);
        setViewer({
          canManageBrokerage: data.data.viewer?.canManageBrokerage === true,
          demoEnabled: data.data.viewer?.demoEnabled === true,
        });
        setLoadError(null);
        return true;
      }
      setLead(null);
      setLoadError(leadWorkspaceErrorForStatus(res.status));
      return false;
    } catch {
      setLead(null);
      setLoadError(leadWorkspaceErrorForStatus("network"));
      return false;
    }
  }, []);

  const fetchTasks = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/agent-tasks/lead/${id}`, { credentials: "include" });
      const data = await res.json();
      if (data.success && data.data) {
        setTasks(data.data as AgentTask[]);
      } else {
        setTasks([]);
      }
    } catch {
      setTasks([]);
    }
  }, []);

  const fetchAgents = useCallback(async () => {
    try {
      const res = await fetch("/api/v2/agents", { credentials: "include" });
      const data = await res.json();
      if (data.success && data.data) {
        setAgents(data.data.map((a: { id: string; name: string }) => ({ id: a.id, name: a.name })));
      }
    } catch {
      setAgents([]);
    }
  }, []);

  useEffect(() => {
    if (open && leadId) {
      setLoading(true);
      setLead(null);
      setMessages([]);
      setTasks([]);
      setHandoffPacket(null);
      setLeadEvents([]);
      setNotes([]);
      setViewer({ canManageBrokerage: false, demoEnabled: false });
      setLoadError(null);
      setActiveTab(initialTab);
      setEditingName(false);
      setNameDraft("");
      setSavingName(false);
      Promise.all([
        fetchState(leadId),
        fetchAgents(),
      ]).finally(() => setLoading(false));
    }
  }, [open, leadId, fetchState, fetchAgents, initialTab]);

  // Honor "focus assign" intent from callers (e.g. Exception Inbox "Assign"
  // CTA). Auto-open the assign picker once the drawer mounts for this lead.
  useEffect(() => {
    if (open && leadId && focusAssign) {
      setAssignPickerOpen(true);
    }
  }, [open, leadId, focusAssign]);

  useLivePoll(
    () => {
      if (open && leadId) {
        fetchState(leadId);
      }
    },
    3000,
    open && !!leadId,
    leadId ?? null,
  );

  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const initialScrollDoneRef = useRef<string | null>(null);
  const prevMessagesCountRef = useRef(0);

  // Overview mini-thread (UI pass 2026-06-12): keep the conversation tail
  // pinned to the newest message whenever the overview is visible or new
  // messages land.
  const miniThreadRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeTab !== "overview") return;
    const el = miniThreadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeTab, leadId, open]);
  const miniThreadCount = messages.length;
  useEffect(() => {
    const el = miniThreadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [miniThreadCount]);

  // Reset the "initial scroll done" marker whenever we switch leads, switch
  // away from messages, or close the drawer — so the next open jumps to the
  // bottom of the NEW thread (not the stale one).
  useEffect(() => {
    initialScrollDoneRef.current = null;
  }, [leadId, open, activeTab]);

  // Smart auto-scroll (Task #191 mobile audit):
  //   - On first open of a thread: jump to the bottom once after first paint,
  //     then release any pinning so the user is free to scroll up.
  //   - On new messages: only smooth-scroll when either (a) the freshly added
  //     message is an outbound send by the broker, or (b) the user is already
  //     within ~120px of the bottom. Otherwise leave the viewport alone so
  //     reading history isn't interrupted by background poll updates.
  useEffect(() => {
    if (activeTab !== "messages" || !leadId) return;
    const scroller = messagesScrollRef.current;
    if (!scroller) return;

    if (initialScrollDoneRef.current !== leadId) {
      if (messages.length === 0) return; // wait for fetch to land
      const target = leadId;

      const pinToBottom = () => {
        const el = messagesScrollRef.current;
        if (!el) return;
        el.scrollTop = el.scrollHeight;
      };

      pinToBottom();
      const raf = requestAnimationFrame(() => {
        pinToBottom();
        initialScrollDoneRef.current = target;
        prevMessagesCountRef.current = messages.length;
      });
      return () => cancelAnimationFrame(raf);
    }

    const prevCount = prevMessagesCountRef.current;
    const grew = messages.length > prevCount;
    prevMessagesCountRef.current = messages.length;
    if (!grew) return;

    const lastMessage = messages[messages.length - 1];
    const isOutbound = lastMessage?.direction === "outbound";
    const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (isOutbound || distanceFromBottom < 120) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, activeTab, leadId]);

  async function handleStatusChange(newStatus: string, reason?: string) {
    if (!lead || !leadId) return;
    if (newStatus === "needs_action" && !reason) {
      setShowReasonPicker(true);
      return;
    }
    const prev = lead.status;
    setLead({ ...lead, status: newStatus as LeadStatus });
    setShowReasonPicker(false);
    try {
      const payload: Record<string, unknown> = { status: newStatus };
      if (newStatus === "needs_action" && reason) {
        payload.needsActionReason = reason;
      }
      const res = await fetch(`/api/v2/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        setLead({ ...lead, status: prev });
      }
    } catch {
      setLead({ ...lead, status: prev });
    }
  }

  async function handleAgentChange(agentId: string) {
    if (!lead || !leadId) return;
    const prev = lead.assignedAgentId;
    const prevName = lead.assignedToName;
    const agent = agents.find((a) => a.id === agentId);
    setLead({ ...lead, assignedAgentId: agentId, assignedToName: agent?.name ?? "" });
    const note = drawerReassignmentNote.trim();
    try {
      const res = await fetch(`/api/v2/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assignedAgentId: agentId,
          ...(note ? { reassignmentNote: note } : {}),
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setLead({ ...lead, assignedAgentId: prev, assignedToName: prevName });
      } else {
        setDrawerReassignmentNote("");
      }
    } catch {
      setLead({ ...lead, assignedAgentId: prev, assignedToName: prevName });
    }
  }

  async function handleMarkQualified() {
    if (!leadId) return;
    setJustQualified(true);
    await handleStatusChange("qualified");
    setTimeout(() => setJustQualified(false), 2000);
  }

  async function handleNeedsAttention() {
    if (!leadId) return;
    setShowReasonPicker(true);
  }

  async function handleReasonSelect(reason: string) {
    setJustFlagged(true);
    await handleStatusChange("needs_action", reason);
    setTimeout(() => setJustFlagged(false), 2000);
  }

  async function handleMarkDead() {
    if (!leadId) return;
    await handleStatusChange("dead");
    toast.success("Lead marked as dead");
  }

  /**
   * Trigger the real AI follow-up action (Task #170). Picks the right kind
   * of message server-side based on the lead's canonical state, surfaces a
   * specific success/failure reason, then refreshes the drawer state.
   */
  async function handleAiFollowUp() {
    if (!leadId) return;
    const result = await triggerAiFollowUp(leadId);
    if (result.sent) {
      fetchState(leadId);
      setActiveTab("messages");
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() || !leadId || !lead) return;
    setSending(true);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: body.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setBody("");
        setMessages((prev) => [
          ...prev,
          {
            id: data.data?.id ?? `msg-${Date.now()}`,
            leadId: leadId,
            direction: "outbound" as const,
            body: body.trim(),
            createdAt: new Date().toISOString(),
          },
        ]);
      }
    } catch {
    } finally {
      setSending(false);
    }
  }

  const scoreBreakdown = useMemo<ScoreBreakdown | null>(() => {
    if (!lead) return null;
    return computeLeadScore(lead as Lead & { metadata?: Record<string, unknown>; propertyInterest?: string });
  }, [lead]);

  const qualExplanation = useMemo(() => {
    if (!lead || !scoreBreakdown) return "";
    return generateQualificationExplanation(scoreBreakdown, lead as Lead & { metadata?: Record<string, unknown> });
  }, [lead, scoreBreakdown]);

  const [feedbackState, setFeedbackState] = useState<"positive" | "negative" | null>(null);
  const [feedbackLoading, setFeedbackLoading] = useState(false);

  useEffect(() => {
    if (lead) {
      const raw = lead.agentFeedback as string | null | undefined;
      setFeedbackState(raw === "good" || raw === "positive" ? "positive" : raw === "bad" || raw === "negative" ? "negative" : null);
    }
  }, [lead]);

  const submitFeedback = useCallback(async (feedback: "positive" | "negative") => {
    if (!lead || feedbackLoading) return;
    setFeedbackLoading(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}/feedback`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feedback }),
      });
      if (res.ok) {
        setFeedbackState(feedback);
      }
    } catch {
    } finally {
      setFeedbackLoading(false);
    }
  }, [lead, feedbackLoading]);

  const primaryTask = useMemo(() => {
    const active = tasks.filter((t) => t.status === "pending" || t.status === "overdue");
    if (active.length > 0) return active[0];
    return tasks[0] ?? null;
  }, [tasks]);

  const nbaAction = lead?.nbaAction as NbaAction | null | undefined;
  const nbaReason = lead?.nbaReason as string | null | undefined;

  const nbaDisplay = useMemo(() => {
    if (!lead) return null;
    return deriveNbaDisplay(nbaAction, nbaReason, lead);
  }, [lead, nbaAction, nbaReason]);

  const leadMeta = useMemo(() => {
    if (!lead) return {} as Record<string, unknown>;
    return ((lead as Lead & { metadata?: Record<string, unknown> }).metadata ?? {}) as Record<string, unknown>;
  }, [lead]);

  const qualPath = useMemo(() => qualificationPath(scoreBreakdown, leadMeta), [scoreBreakdown, leadMeta]);


  // Canonical state — single source of truth for "where is this lead right now?"
  // (Task #93). The legacy `status` select above remains as the broker's manual
  // override, but the canonical pill reflects the actual computed state across
  // status / conversationState / ownership / commitment.
  // Stale heuristic: > 14 days since last activity. Lets the canonical state
  // engine flip a quiet-but-not-closed lead into STALE so the hero copy is right.
  const isStale = useMemo(() => {
    if (!lead) return false;
    const last = lead.lastMessageAt ?? lead.updatedAt;
    if (!last) return false;
    return Date.now() - new Date(last).getTime() > 14 * 86400000;
  }, [lead]);

  /**
   * Reset the lead (Task #181) — wipes conversation + qualification so the
   * broker can re-test from the same phone number. Wrapped in a destructive
   * confirm because it's irreversible.
   */
  async function handleResetLead() {
    if (!leadId) return;
    const ok = window.confirm(
      "Reset this lead? This wipes the conversation and qualification so you can re-test from the same number. This cannot be undone.",
    );
    if (!ok) return;
    try {
      const res = await fetch(`/api/leads/${leadId}/reset`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        toast.error(`Reset failed: ${body?.error?.message ?? res.statusText}`);
        return;
      }
      toast.success("Lead reset — text or call again to start fresh");
      onClose();
    } catch (err) {
      toast.error(`Reset failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Map a PrimaryActionKey from `buildPrimaryActions` to the drawer's
   * existing handlers. Keeps the action utility pure (no React deps) so
   * it stays unit-testable.
   */
  async function runHeaderAction(key: PrimaryActionKey) {
    switch (key) {
      case "open_conversation":
        setActiveTab("messages");
        break;
      case "message":
        // Broker drafts a fresh SMS — jumps to the Messages tab where
        // the composer lives.
        setActiveTab("messages");
        break;
      case "start_outreach":
        // First-touch AI outreach.
        await handleAiFollowUp();
        toast.success("Outreach started");
        break;
      case "send_followup":
      case "send_re_engagement":
        // AI follow-up / re-engagement nudge.
        await handleAiFollowUp();
        break;
      case "confirm":
        // Booked-confirmation nudge — distinct broker semantics so the
        // toast and follow-up task note reflect the user's intent.
        await handleAiFollowUp();
        toast.success("Confirmation sent");
        break;
      case "reschedule":
        // Task #201 — opens the real reschedule dialog wired to
        // POST /api/agent-tasks/:id/reschedule. Updates the active
        // commitment task's deadline and logs a commitment.rescheduled
        // event; the lead's canonical state stays COMMITTED_*.
        if (primaryTask && (primaryTask.status === "pending" || primaryTask.status === "overdue")) {
          setRescheduleOpen(true);
        } else {
          toast.error("No active commitment to reschedule");
        }
        break;
      case "book_callback":
        // Qualified lead — push the AI to lock in a callback window.
        await handleAiFollowUp();
        toast.success("Callback requested");
        break;
      case "call_now":
        if (lead?.phone) {
          window.open(`tel:${lead.phone}`, "_self");
        }
        break;
      case "assign_agent":
      case "reassign_agent":
        setAssignPickerOpen(true);
        break;
      case "mark_followed_up":
        await handleStatusChange("qualified");
        toast.success("Marked followed up");
        break;
      case "close_lead":
        handleMarkDead();
        break;
      case "archive":
        // Archive is distinct from "mark dead" — it shelves a Won/closed
        // lead without flipping it back to a lost/dead state. Routes
        // through the generic status transition to the "closed" bucket.
        await handleStatusChange("closed");
        toast.success("Lead archived");
        break;
      case "reopen":
        await handleStatusChange("new");
        toast.success("Lead reopened");
        break;
      default:
        break;
    }
  }

  const canonicalState: LeadCanonicalState | null = lead
    ? getCanonicalLeadState(
        {
          status: lead.status,
          conversationState: lead.conversationState,
          ownershipState: lead.ownershipState,
          assignedAgentId: lead.assignedAgentId,
          optedOut: (lead as unknown as { optedOut?: boolean | null }).optedOut,
          consentStatus: (lead as unknown as { consentStatus?: string | null }).consentStatus,
          nbaAction: lead.nbaAction,
          metadata: (lead.metadata ?? null) as Record<string, unknown> | null,
          appointmentBookedAt: (lead as unknown as { appointmentBookedAt?: Date | string | null }).appointmentBookedAt,
        },
        {
          hasActiveCommitmentTask:
            !!primaryTask && (primaryTask.status === "pending" || primaryTask.status === "overdue"),
          taskOverdue: primaryTask?.status === "overdue",
          isStale,
        },
      )
    : null;
  const leadOptedOut = lead
    ? (lead as unknown as { optedOut?: boolean | null }).optedOut === true ||
      (lead as unknown as { consentStatus?: string | null }).consentStatus === "opted_out" ||
      lead.status === "do_not_contact"
    : false;
  const messagingPausedReason = leadOptedOut
    ? "This lead opted out. Outbound messaging is paused."
    : canonicalState === "DEAD" || canonicalState === "COMPLETED"
      ? "Messaging is paused because this lead is closed. Reopen the lead before sending another message."
      : null;

  const retryLoad = useCallback(async () => {
    if (!leadId) return;
    setLoading(true);
    setLoadError(null);
    await Promise.all([fetchState(leadId), fetchAgents()]);
    setLoading(false);
  }, [fetchAgents, fetchState, leadId]);

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        // `h-dvh` overrides the sheet's default `h-full` so iPad Safari uses
        // the dynamic viewport (the static `100vh` measurement collapses to
        // 0 inside fixed/portaled containers on some iPadOS versions, which
        // is what was rendering the drawer "blank").
        className="w-full sm:max-w-lg md:max-w-xl lg:max-w-[640px] h-dvh max-h-dvh p-0 flex flex-col gap-0 overflow-hidden"
      >
        {loading ? (
          <div className="relative flex flex-1 items-center justify-center" role="status" aria-live="polite">
            <SheetHeader className="sr-only">
              <SheetTitle>Loading lead workspace</SheetTitle>
              <SheetDescription>Lead details are loading.</SheetDescription>
            </SheetHeader>
            <Button
              variant="ghost"
              size="icon"
              className="absolute left-3 top-3 h-11 w-11 min-h-tap min-w-tap"
              onClick={onClose}
              aria-label="Close lead workspace"
            >
              <X className="h-4 w-4" />
            </Button>
            <div className="animate-pulse space-y-4 w-full px-6" aria-hidden="true">
              <div className="h-6 bg-muted rounded w-1/2" />
              <div className="h-4 bg-muted rounded w-1/3" />
              <div className="h-32 bg-muted rounded" />
            </div>
          </div>
        ) : loadError || !lead ? (
          <div className="relative flex flex-1 items-center justify-center px-6" role="alert">
            <SheetHeader className="sr-only">
              <SheetTitle>{loadError?.title ?? "Lead details are unavailable"}</SheetTitle>
              <SheetDescription>
                {loadError?.description ?? "Close the workspace and try again."}
              </SheetDescription>
            </SheetHeader>
            <Button
              variant="ghost"
              size="icon"
              className="absolute left-3 top-3 h-11 w-11 min-h-tap min-w-tap"
              onClick={onClose}
              aria-label="Close lead workspace"
            >
              <X className="h-4 w-4" />
            </Button>
            <div className="w-full max-w-sm text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-slate-950">
                {loadError?.title ?? "Lead details are unavailable"}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                {loadError?.description ?? "Close the workspace and try again."}
              </p>
              <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
                {loadError?.canRetry && (
                  <Button onClick={retryLoad} className="min-h-11 rounded-xl">
                    Try again
                  </Button>
                )}
                <Button variant="outline" onClick={onClose} className="min-h-11 rounded-xl">
                  Back to lead queue
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* ─── STICKY HEADER (Task #181 — V2 final pass) ────────
                Single consolidated header. Three things only on the top
                row: close, lead identity (name + tel-link phone), one
                status pill. A dedicated action row below the title carries
                the primary + secondary buttons and a kebab for everything
                else (Reset moved here behind a destructive confirm). The
                old inline Reset button + "More actions" floating button +
                three competing pills are gone. */}
            <SheetHeader className="border-b px-4 pt-3 pb-3 shrink-0 space-y-0">
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 min-h-tap min-w-tap shrink-0"
                  onClick={onClose}
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </Button>
                <div className="flex-1 min-w-0">
                  {editingName ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const next = nameDraft.trim();
                        if (!next || next === (lead.name ?? "")) {
                          setEditingName(false);
                          return;
                        }
                        const prev = lead.name ?? null;
                        setSavingName(true);
                        setLead({ ...lead, name: next });
                        try {
                          const res = await fetch(`/api/v2/leads/${leadId}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ name: next }),
                            credentials: "include",
                          });
                          const data = await res.json();
                          if (!data.success) {
                            setLead({ ...lead, name: prev });
                            toast.error(data.error ?? "Failed to update name");
                          } else {
                            toast.success("Name updated");
                            setEditingName(false);
                          }
                        } catch {
                          setLead({ ...lead, name: prev });
                          toast.error("Failed to update name");
                        } finally {
                          setSavingName(false);
                        }
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        autoFocus
                        type="text"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Escape") setEditingName(false); }}
                        placeholder="Lead name"
                        maxLength={80}
                        disabled={savingName}
                        className="text-base font-semibold leading-tight px-1.5 py-0.5 rounded-md border border-border focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 min-w-0 flex-1"
                      />
                      <button
                        type="submit"
                        disabled={savingName}
                        className="p-1 rounded-md text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
                        aria-label="Save name"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingName(false)}
                        disabled={savingName}
                        className="p-1 rounded-md text-muted-foreground hover:bg-muted disabled:opacity-50"
                        aria-label="Cancel"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setNameDraft(lead.name && lead.name !== "Unknown" ? lead.name : "");
                        setEditingName(true);
                      }}
                      className="group/name flex items-center gap-1.5 max-w-full text-left"
                      title={lead.name && lead.name !== "Unknown" ? "Edit name" : "Add name"}
                    >
                      <SheetTitle className="text-base font-semibold truncate leading-tight">
                        {lead.name && lead.name !== "Unknown" ? lead.name : (lead.phone || "Unknown")}
                      </SheetTitle>
                      <Pencil className="h-3 w-3 text-muted-foreground opacity-0 group-hover/name:opacity-100 transition-opacity flex-shrink-0" />
                      {(!lead.name || lead.name === "Unknown") && (
                        <span className="text-[10px] font-medium text-blue-600 hover:text-blue-700 flex-shrink-0">
                          Add name
                        </span>
                      )}
                    </button>
                  )}
                  <SheetDescription asChild>
                    {lead.phone ? (
                      <a
                        href={`tel:${lead.phone}`}
                        className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline truncate mt-0 tabular-nums"
                        aria-label={`Call ${lead.name || "lead"} at ${lead.phone}`}
                      >
                        <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {lead.phone}
                      </a>
                    ) : (
                      <span className="block text-xs text-muted-foreground truncate mt-0">
                        No phone
                      </span>
                    )}
                  </SheetDescription>
                </div>
                {/* One consolidated status pill — new V2 vocabulary
                    (New / Contacting / Qualifying / Waiting on agent /
                    Booked / Won / Lost) with an "· Overdue Nd" suffix
                    when the SLA has been breached. Wrapped in a Select
                    so brokers can still override the underlying status
                    manually. */}
                {(() => {
                  const pill = buildStatusPill({
                    canonicalState,
                    overdueSuffix:
                      lead.ownershipState === "human_owned" && lead.ownershipChangedAt
                        ? overdueSuffix(lead.ownershipChangedAt, callbackSlaMins)
                        : null,
                  });
                  // Task #198 — lock the status Select on closed leads so
                  // brokers must go through the dedicated Reopen / Archive
                  // CTAs in the action row instead of silently flipping a
                  // closed lead back to an active status.
                  const closedForSelect =
                    canonicalState === "DEAD" ||
                    canonicalState === "COMPLETED" ||
                    canonicalState === "OPTED_OUT" ||
                    lead.status === "converted" ||
                    lead.status === "dead" ||
                    lead.status === "closed" ||
                    lead.status === "lost" ||
                    lead.status === "do_not_contact";
                  return (
                    <Select
                      value={lead.status}
                      onValueChange={handleStatusChange}
                      disabled={closedForSelect}
                    >
                      <SelectTrigger
                        size="sm"
                        className="h-7 text-xs w-auto border-0 bg-transparent px-1 focus:ring-0 shrink-0 disabled:opacity-100 disabled:cursor-default"
                        title={
                          closedForSelect
                            ? "This lead is closed. Use Reopen or Archive to change its status."
                            : undefined
                        }
                      >
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold gap-1",
                            TONE_BG[pill.tone],
                            TONE_BORDER[pill.tone],
                            TONE_TEXT[pill.tone],
                          )}
                        >
                          {pill.label}
                          {pill.suffix && (
                            <span className="opacity-80">· {pill.suffix}</span>
                          )}
                        </span>
                      </SelectTrigger>
                      <SelectContent>
                        {STATUS_OPTIONS.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  );
                })()}
              </div>

              {/* Action row: primary + secondary + kebab. Driven entirely
                  by the pure `buildPrimaryActions` utility so the 8-row
                  state→action table lives in one place (labels.ts). */}
              {(() => {
                const actions = buildPrimaryActions({
                  canonicalState,
                  hasAssignedAgent: !!lead.assignedAgentId,
                  taskOverdue: primaryTask?.status === "overdue",
                  legacyStatus: lead.status,
                });
                return (
                  <div className="flex items-center gap-2 mt-3">
                    {actions.primary && (
                      <Button
                        size="sm"
                        onClick={() => runHeaderAction(actions.primary!.key)}
                        className="h-9 px-3 text-xs rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                      >
                        {actions.primary.label}
                      </Button>
                    )}
                    {actions.secondary && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => runHeaderAction(actions.secondary!.key)}
                        className="h-9 px-3 text-xs rounded-lg"
                      >
                        {actions.secondary.label}
                      </Button>
                    )}
                    <div className="ml-auto">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9"
                            aria-label="More actions"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={handleMarkQualified}>
                            <CheckCircle2 className="h-3.5 w-3.5 mr-2 text-green-600" />
                            {justQualified ? "Qualified!" : "Mark ready for follow-up"}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={handleNeedsAttention}>
                            <AlertTriangle className="h-3.5 w-3.5 mr-2 text-amber-500" />
                            {justFlagged ? "Flagged!" : "Flag for review"}
                          </DropdownMenuItem>
                          {lead.phone && (
                            <DropdownMenuItem
                              onClick={() => window.open(`tel:${lead.phone}`, "_self")}
                            >
                              <Phone className="h-3.5 w-3.5 mr-2 text-slate-500" />
                              Call now
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => setActiveTab("messages")}>
                            <MessageSquare className="h-3.5 w-3.5 mr-2 text-slate-500" />
                            Send message
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => submitFeedback("positive")}
                            disabled={feedbackLoading}
                          >
                            <ThumbsUp className={cn(
                              "h-3.5 w-3.5 mr-2",
                              feedbackState === "positive" ? "text-green-600" : "text-slate-500"
                            )} />
                            {feedbackState === "positive" ? "Marked good lead" : "Mark good lead"}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => submitFeedback("negative")}
                            disabled={feedbackLoading}
                          >
                            <ThumbsDown className={cn(
                              "h-3.5 w-3.5 mr-2",
                              feedbackState === "negative" ? "text-red-600" : "text-slate-500"
                            )} />
                            {feedbackState === "negative" ? "Marked bad lead" : "Mark bad lead"}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={handleMarkDead} className="text-red-600">
                            <XCircle className="h-3.5 w-3.5 mr-2" />
                            Close lead
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={handleResetLead}
                            className="text-red-600"
                          >
                            <RotateCcw className="h-3.5 w-3.5 mr-2" />
                            Reset lead
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })()}
            </SheetHeader>

            {showReasonPicker && (
              <div className="mx-4 mt-3 p-3 rounded-lg border border-amber-200 bg-amber-50 shrink-0">
                <p className="text-xs font-medium text-amber-700 mb-2">
                  Why does this lead need attention?
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {NEEDS_ACTION_REASONS.map((r) => (
                    <button
                      key={r.value}
                      onClick={() => handleReasonSelect(r.value)}
                      className="px-2.5 py-1 text-xs font-medium rounded-md border border-amber-300 bg-white text-amber-800 hover:bg-amber-100 transition-colors"
                    >
                      {r.label}
                    </button>
                  ))}
                  <button
                    onClick={() => setShowReasonPicker(false)}
                    className="px-2.5 py-1 text-xs font-medium rounded-md text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col min-h-0">
              {/* Two tabs only (Task #181). Activity is folded into the
                  "More context" accordion on the Overview tab. */}
              <TabsList variant="line" className="mx-4 mt-3 shrink-0">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="messages">
                  Messages
                  {messages.length > 0 && (
                    <span className="ml-1.5 text-[10px] font-semibold bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded-full">
                      {messages.length}
                    </span>
                  )}
                </TabsTrigger>
              </TabsList>

              {/* ─── OVERVIEW TAB ────────────────────────────────────── */}
              <TabsContent
                value="overview"
                className="flex-1 overflow-y-auto px-4 pt-4 pb-[max(1rem,calc(1rem+env(safe-area-inset-bottom,0px)))]"
              >
                {/* ─── OVERVIEW BODY (Task #181) ─────────────────────────
                    Strict order: AI summary line → "What's next" card →
                    flat 2-col snapshot grid (no wrapper) → Latest
                    messages chat bubbles → "More context" accordion.
                    All header-redundant chrome (Owner: Agent, orphan
                    chips, Lead profile / Conversation / Qualification
                    Details wrappers, Still-needed card, floating More
                    actions) has been removed. */}
                <div className="space-y-4">

                  {/* 1. AI SUMMARY line — single sentence, no card. The
                      broker reads this first before anything else. */}
                  {lead.aiSummary && (
                    <div className="flex items-start gap-2">
                      <Sparkles className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                      <p className="text-xs italic text-slate-500 leading-relaxed">
                        {lead.aiSummary}
                      </p>
                    </div>
                  )}

                  <CrmLinkStatus lead={lead} events={leadEvents} />

                  {/* 2. WHAT'S NEXT — headline-only summary card (Task
                      #198). The CTA was removed because the header
                      already renders the same primary/secondary action
                      row; keeping both surfaces in lock-step caused
                      duplicate Reopen / Archive / Reschedule buttons
                      on closed leads. */}
                  {(() => {
                    // One source of truth: the operating-state view model
                    // feeds BOTH the "What's next" banner and the ISA state
                    // box below it. Sourcing them separately let the banner
                    // say "ready for an agent" while the box said facts were
                    // still missing.
                    const operating = buildLeadOperatingState({
                      ...lead,
                      assignedAgentName: lead.assignedToName ?? null,
                      missingFields: scoreBreakdown?.missingFields ?? lead.missingFields ?? null,
                    });
                    const summary = buildCommandSummary({
                      canonicalState,
                      nbaAction,
                      hasAssignedAgent: !!lead.assignedAgentId,
                      agentName: lead.assignedToName,
                      taskDeadline: primaryTask?.deadline ?? null,
                      taskOverdue: primaryTask?.status === "overdue",
                      missingFields: operating.missingQualificationFields,
                    });
                    const Icon =
                      summary.tone === "danger"
                        ? AlertTriangle
                        : summary.tone === "warn"
                          ? Clock
                          : summary.tone === "success"
                            ? CheckCircle2
                            : summary.tone === "ai"
                              ? Sparkles
                              : User;
                    return (
                      <section
                        className={cn("overflow-hidden rounded-2xl border", TONE_BORDER[summary.tone])}
                        aria-label="What's next"
                      >
                        <div className={cn("flex items-center gap-3 px-4 py-3", TONE_BG[summary.tone])}>
                          <div
                            className={cn(
                              "flex h-7 w-7 items-center justify-center rounded-lg shrink-0",
                              TONE_ICON_BG[summary.tone],
                            )}
                            aria-hidden="true"
                          >
                            <Icon className="h-4 w-4" />
                          </div>
                          <p className="text-[13px] font-medium text-slate-900 leading-snug flex-1 min-w-0">
                            {summary.headline}
                          </p>
                        </div>
                        <div className="border-t border-slate-100 bg-white px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                              {operating.currentStateLabel}
                            </span>
                            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                              Owner: {operating.owner}
                            </span>
                            <span className="ml-auto flex items-center gap-1.5">
                              <span className="flex items-center gap-0.5" aria-hidden>
                                {operating.qualificationGates.map((gate) => (
                                  <span
                                    key={gate.key}
                                    title={gate.label}
                                    className={cn(
                                      "h-1.5 w-3.5 rounded-full",
                                      gate.complete ? "bg-emerald-500" : "bg-slate-200",
                                    )}
                                  />
                                ))}
                              </span>
                              <span className="text-[11px] font-semibold tabular-nums text-slate-600">
                                {operating.qualificationCompleteCount}/{operating.qualificationTotalCount}
                              </span>
                            </span>
                          </div>
                          <p className="mt-2 text-xs font-medium text-slate-900">
                            Next: {operating.nextActionLabel}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                            {operating.why}
                          </p>
                        </div>
                      </section>
                    );
                  })()}

                  {/* Active task callout — surfaces overdue / pending
                      agent tasks (e.g. commitment follow-up) inline. */}
                  {primaryTask && (primaryTask.status === "pending" || primaryTask.status === "overdue") && (
                    <AgentTaskCallout task={primaryTask} onCompleted={() => fetchTasks(leadId!)} />
                  )}

                  {/* 3. FLAT 2-COL SNAPSHOT GRID — on mobile show 4 key
                      fields with a "See all" expand for the remaining 2;
                      sm+ shows the full grid. (Task #199) */}
                  <SnapshotGrid
                    primary={[
                      {
                        label: "Type",
                        value: scoreBreakdown ? intentLabel(scoreBreakdown.intentType) : (lead.intent || "Unknown"),
                      },
                      { label: "Timeline", value: lead.timeline },
                      { label: "Budget", value: lead.budget },
                      { label: "Agent", value: lead.assignedToName || "Unassigned" },
                    ]}
                    secondary={[
                      { label: "Area", value: lead.area },
                      {
                        label: "Last seen",
                        value: formatLastSeen(lead.lastMessageAt ?? lead.updatedAt),
                      },
                    ]}
                  />

                  {/* 4. CONVERSATION — the drawer is the interaction
                      surface, so the Overview shows the live tail of the
                      thread (last 6 SMS), not a 2-bubble teaser. The
                      docked composer below the tabs replies from here
                      without switching tabs; "View full conversation →"
                      opens the complete thread. (UI pass 2026-06-12) */}
                  {(() => {
                    const recentSms = messages
                      .filter((m) => getMessageKind(m) === "sms")
                      .slice(-6);
                    if (recentSms.length === 0) return null;
                    return (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            Conversation
                          </p>
                          <button
                            onClick={() => setActiveTab("messages")}
                            className="text-[11px] text-blue-600 hover:underline font-medium"
                          >
                            View full conversation →
                          </button>
                        </div>
                        <div
                          ref={miniThreadRef}
                          className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 px-2 py-2"
                        >
                          <MessageThread messages={recentSms} compact smsOnly />
                        </div>
                      </div>
                    );
                  })()}

                  {/* 5. MORE CONTEXT — single collapsed accordion holding
                      everything the broker rarely needs: qualification
                      path, score breakdown, raw fields, AI extracted
                      data, activity timeline, and lead feedback. Hidden
                      by default so the Overview stays scannable. */}
                  <Accordion type="single" collapsible className="border border-slate-200 rounded-xl bg-white">
                    <AccordionItem value="more" className="border-b-0">
                      <AccordionTrigger className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-600 hover:no-underline">
                        More context
                      </AccordionTrigger>
                      <AccordionContent className="px-4 pb-4">
                        <div className="space-y-4">

                          {/* Path to handoff — vertical stepper on mobile so
                              labels stay legible (Task #191); the segmented
                              bar layout returns at sm+ where the labels fit. */}
                          <div>
                            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-3">Path to handoff</p>
                            <ol className="sm:hidden space-y-2">
                              {qualPath.steps.map((step, i) => {
                                const isActive = i === qualPath.currentStep;
                                const isDone = i < qualPath.currentStep;
                                return (
                                  <li key={step} className="flex items-center gap-2.5">
                                    <span className={cn(
                                      "h-2.5 w-2.5 rounded-full shrink-0",
                                      isDone ? "bg-green-500" : isActive ? "bg-blue-500" : "bg-muted"
                                    )} />
                                    <span className={cn(
                                      "text-xs leading-tight",
                                      isActive ? "font-semibold text-blue-600" : isDone ? "text-green-600 font-medium" : "text-muted-foreground"
                                    )}>
                                      {step}
                                    </span>
                                  </li>
                                );
                              })}
                            </ol>
                            <div className="hidden sm:flex gap-0">
                              {qualPath.steps.map((step, i) => {
                                const isActive = i === qualPath.currentStep;
                                const isDone = i < qualPath.currentStep;
                                return (
                                  <div key={step} className="flex-1 flex flex-col items-center">
                                    <div className={cn(
                                      "h-2 w-full",
                                      i === 0 ? "rounded-l-full" : "",
                                      i === qualPath.steps.length - 1 ? "rounded-r-full" : "",
                                      isDone ? "bg-green-500" : isActive ? "bg-blue-500" : "bg-muted"
                                    )} />
                                    <p className={cn(
                                      "text-[11px] mt-1.5 text-center leading-tight px-0.5",
                                      isActive ? "font-bold text-blue-600" : isDone ? "text-green-600 font-medium" : "text-muted-foreground"
                                    )}>
                                      {step}
                                    </p>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Score breakdown */}
                          {scoreBreakdown && (
                            <ScoreBreakdownSection scoreBreakdown={scoreBreakdown} qualExplanation={qualExplanation}>
                              <div className="space-y-2">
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
                                        <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                                          <div className="h-full rounded-full bg-muted-foreground transition-all duration-500" style={{ width: pct + "%" }} />
                                        </div>
                                        <span className="text-xs font-medium tabular-nums text-muted-foreground w-12 text-right">{value}/{max}</span>
                                      </div>
                                    );
                                  })}
                                {scoreBreakdown.components.representationModifier !== undefined && scoreBreakdown.components.representationModifier !== 0 && (
                                  <div className="flex items-center gap-3 pt-1 border-t border-border">
                                    <span className="text-xs text-muted-foreground w-24 shrink-0">Representation</span>
                                    <span className="text-xs font-medium text-red-500">{scoreBreakdown.components.representationModifier} pts</span>
                                  </div>
                                )}
                              </div>
                            </ScoreBreakdownSection>
                          )}

                          {/* Raw fields */}
                          <div>
                            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">Raw fields</p>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                              <CompactRow label="Intent" value={lead.intent} />
                              <CompactRow label="Timeline" value={lead.timeline} />
                              <CompactRow label="Budget" value={lead.budget} />
                              <CompactRow label="Area" value={lead.area} />
                              <CompactRow label="Source" value={lead.source ? formatSource(lead.source) : lead.source} />
                              {(lead as Lead & { playbookName?: string }).playbookName && (
                                <CompactRow label="Playbook" value={(lead as Lead & { playbookName?: string }).playbookName} />
                              )}
                              <CompactRow label="Last Active" value={timeAgo(lead.lastMessageAt ?? lead.updatedAt)} />
                            </div>
                          </div>

                          {/* AI extracted data */}
                          {handoffPacket && (handoffPacket.confirmedFacts.length > 0 || handoffPacket.missingFacts.length > 0) && (
                            <div>
                              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">AI extracted data</p>
                              {handoffPacket.confirmedFacts.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 mb-2">
                                  {handoffPacket.confirmedFacts.map((fact) => (
                                    <span key={fact.field} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-green-50 text-green-800 border border-green-200">
                                      <Check className="h-2.5 w-2.5 shrink-0" />
                                      {fact.label}: {fact.value}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {handoffPacket.missingFacts.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {handoffPacket.missingFacts.map((field) => (
                                    <span key={field} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-muted text-muted-foreground border border-border">
                                      <Circle className="h-2.5 w-2.5 shrink-0" />
                                      {humanizeField(field)}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Activity timeline — moved from its own tab
                              into this accordion so the Overview
                              becomes the single deep-dive surface. */}
                          <div>
                            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">Activity</p>
                            <ActivityTimeline
                              lead={lead}
                              messages={messages}
                              tasks={tasks}
                              events={leadEvents}
                              onJumpToThreadItem={jumpToThreadItem}
                            />
                          </div>

                          {/* Ownership actions were unique to the retired
                              full-page UI. Keep them in the canonical
                              workspace so takeover, return-to-AI, and the
                              ownership audit trail remain available on mobile. */}
                          <OwnershipControls
                            leadId={lead.id}
                            initialOwnershipState={(lead.ownershipState ?? "ai_owned") as
                              | "ai_owned"
                              | "human_owned"
                              | "team_queue"
                              | "closed"}
                            assignedAgentName={lead.assignedToName ?? null}
                            lastMessageDirection={
                              messages.length > 0
                                ? messages[messages.length - 1].direction === "inbound"
                                  ? "inbound"
                                  : "outbound"
                                : null
                            }
                            lastMessageAt={
                              messages.length > 0
                                ? String(messages[messages.length - 1].createdAt)
                                : null
                            }
                            demoEnabled={viewer.demoEnabled}
                            onChanged={viewer.demoEnabled ? undefined : async () => {
                              await fetchState(lead.id);
                            }}
                          />

                          <section aria-labelledby="internal-notes-heading" className="space-y-3">
                            <div>
                              <p
                                id="internal-notes-heading"
                                className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider"
                              >
                                Internal notes
                              </p>
                              <p className="mt-1 text-xs text-slate-500">
                                Visible to your team, not the lead.
                              </p>
                            </div>
                            {notes.length === 0 ? (
                              <p className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
                                No internal notes yet.
                              </p>
                            ) : (
                              <ul className="space-y-2">
                                {notes.map((note) => (
                                  <li key={note.id} className="rounded-xl border border-slate-200 bg-white p-3">
                                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-800">
                                      {note.content}
                                    </p>
                                    <p className="mt-1.5 text-[10px] text-slate-500">
                                      {note.userName ?? "Team member"} · {formatRelativePast(note.createdAt)}
                                    </p>
                                  </li>
                                ))}
                              </ul>
                            )}
                            <NoteComposer
                              leadId={lead.id}
                              demoEnabled={viewer.demoEnabled}
                              onAdded={async () => {
                                await fetchState(lead.id);
                              }}
                            />
                          </section>

                          {viewer.canManageBrokerage && (
                            <section className="space-y-2" aria-label="Broker tools">
                              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                                Broker tools
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <ExportButton leadId={lead.id} />
                                <Button asChild variant="outline" size="sm" className="min-h-9 rounded-lg text-xs">
                                  <Link href={`/app/leads/${encodeURIComponent(lead.id)}/inspector`}>
                                    Operational history
                                  </Link>
                                </Button>
                              </div>
                            </section>
                          )}

                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>

                  {/* Hidden hook retained so downstream computations that
                      branch on nbaDisplay stay valid. */}
                  {nbaDisplay && null}

                </div>
              </TabsContent>

              {/* (removed) — pre-V2 chrome below was deleted in Task #181.
                  The block remained until here in the diff; everything
                  through the original `</TabsContent>` was replaced. */}

              {/* ─── MESSAGES TAB ────────────────────────────────────── */}
              <TabsContent value="messages" className="flex-1 flex flex-col min-h-0 px-0 pt-0 pb-0">
                {(() => {
                  const smsMessages = messages.filter((m) => getMessageKind(m) === "sms");
                  const voiceCallCount = buildThread(messages).filter((i) => i.kind === "call").length;
                  return (
                    <>
                      {voiceCallCount > 0 && (
                        // Activity is no longer its own tab (Task #181) —
                        // it lives inside the Overview "More context"
                        // accordion. Route back to Overview rather than
                        // a now-invalid "timeline" tab value.
                        <button
                          type="button"
                          onClick={() => setActiveTab("overview")}
                          className="mx-4 mt-3 inline-flex items-center justify-center gap-1.5 rounded-full border border-purple-200 bg-purple-50 px-3 py-1 text-[11px] font-medium text-purple-700 hover:bg-purple-100 transition-colors self-center"
                        >
                          <Phone className="h-3 w-3" />
                          {voiceCallCount} voice call{voiceCallCount === 1 ? "" : "s"} — view in Overview
                        </button>
                      )}
                      <div ref={messagesScrollRef} className="flex-1 overflow-y-auto px-2 sm:px-3">
                        {smsMessages.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                            <MessageSquare className="h-8 w-8 mb-2 opacity-40" />
                            <p className="text-sm">No messages yet.</p>
                            <p className="text-xs mt-1 opacity-70">
                              {messagingPausedReason ?? "Start the conversation below."}
                            </p>
                          </div>
                        ) : (
                          <MessageThread
                            messages={smsMessages}
                            compact
                            smsOnly
                            highlightId={highlightThreadId}
                            onRetry={async (messageId) => {
                              try {
                                const res = await fetch(
                                  `/api/v2/leads/${lead.id}/messages/${messageId}/retry`,
                                  { method: "POST", credentials: "include" }
                                );
                                const data = await res.json();
                                if (!res.ok || !data.success) {
                                  toast.error(data.error || "Failed to retry message");
                                  return;
                                }
                                toast.success("Message resent");
                                await fetchState(lead.id);
                              } catch {
                                toast.error("Failed to retry message");
                              }
                            }}
                          />
                        )}
                        <div ref={messagesEndRef} />
                      </div>

                    </>
                  );
                })()}
              </TabsContent>
            </Tabs>

            {/* ─── DOCKED COMPOSER (UI pass 2026-06-12) ─────────────────
                Lives OUTSIDE the tabs so replying is zero hops from
                either view — the drawer is where all interactions
                happen, so the reply box is always one glance away. */}
            <div className="shrink-0 border-t bg-white px-4 pt-3 pb-[max(0.75rem,calc(0.75rem+env(safe-area-inset-bottom,0px)))]">
              {messagingPausedReason ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                  {messagingPausedReason}
                </div>
              ) : (
                <form onSubmit={handleSend} className="flex items-end gap-2">
                  <Textarea
                    placeholder={`Text ${lead.name && lead.name !== "Unknown" ? lead.name.split(" ")[0] : "this lead"}…`}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        if (body.trim() && !sending) {
                          handleSend(e as unknown as React.FormEvent);
                        }
                      }
                    }}
                    rows={1}
                    className="resize-none flex-1 text-sm min-h-[44px] max-h-32"
                  />
                  <Button
                    type="submit"
                    disabled={sending || !body.trim()}
                    size="icon"
                    className="shrink-0 h-11 w-11 rounded-full"
                    aria-label="Send"
                  >
                    <Send className="h-4 w-4" />
                  </Button>
                </form>
              )}
            </div>

            <RescheduleDialog
              open={rescheduleOpen}
              onOpenChange={setRescheduleOpen}
              taskId={primaryTask?.id ?? null}
              currentDeadline={primaryTask?.deadline ?? null}
              onRescheduled={() => {
                if (leadId) {
                  fetchTasks(leadId);
                  fetchState(leadId);
                }
              }}
            />

            <AssignAgentPicker
              open={assignPickerOpen}
              onOpenChange={(v) => {
                setAssignPickerOpen(v);
                if (!v) setDrawerReassignmentNote("");
              }}
              agents={agents}
              currentAgentId={lead.assignedAgentId ?? null}
              note={drawerReassignmentNote}
              onNoteChange={setDrawerReassignmentNote}
              onSelect={async (agentId) => {
                await handleAgentChange(agentId);
                setAssignPickerOpen(false);
              }}
            />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ─── Assign Agent Picker ─────────────────────────────────────────────────────
// Sheet from the bottom on mobile, Dialog on desktop. Searchable list with an
// optional context note for the agent. Selecting an agent triggers assignment
// immediately.

function useIsDesktopMQ(query = "(min-width: 768px)"): boolean {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const update = () => setMatch(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);
  return match;
}

function AssignAgentPicker({
  open,
  onOpenChange,
  agents,
  currentAgentId,
  note,
  onNoteChange,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  agents: { id: string; name: string }[];
  currentAgentId: string | null;
  note: string;
  onNoteChange: (v: string) => void;
  onSelect: (agentId: string) => void | Promise<void>;
}) {
  const isDesktop = useIsDesktopMQ();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => setQuery(""), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return agents;
    return agents.filter((a) => a.name.toLowerCase().includes(q));
  }, [agents, query]);

  const body = (
    <div className="flex flex-col gap-3 min-h-0">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          type="text"
          autoFocus
          placeholder="Search agents..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full h-10 rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-300"
        />
      </div>
      <div className="overflow-y-auto max-h-[40vh] -mx-1 px-1">
        {filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-slate-500">No agents match &ldquo;{query}&rdquo;.</p>
        ) : (
          <ul className="space-y-1">
            {filtered.map((a) => {
              const isCurrent = a.id === currentAgentId;
              return (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(a.id)}
                    className={cn(
                      "w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors",
                      isCurrent
                        ? "bg-blue-50 text-blue-700"
                        : "hover:bg-slate-50 text-slate-900"
                    )}
                  >
                    <span className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-full shrink-0",
                      isCurrent ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-500"
                    )}>
                      <User className="h-4 w-4" />
                    </span>
                    <span className="flex-1 text-sm font-medium truncate">{a.name}</span>
                    {isCurrent && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-blue-600">Current</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div>
        <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
          Context note for agent (optional)
        </label>
        <Textarea
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="Anything the agent should know before reaching out…"
          className="resize-none text-sm"
        />
      </div>
    </div>
  );

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Assign agent</DialogTitle>
          </DialogHeader>
          {body}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="rounded-t-2xl max-h-[85vh] flex flex-col gap-3 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
      >
        <SheetHeader className="p-0">
          <SheetTitle className="text-base">Assign agent</SheetTitle>
        </SheetHeader>
        {body}
        <SheetClose asChild>
          <Button variant="outline" className="w-full mt-1">Cancel</Button>
        </SheetClose>
      </SheetContent>
    </Sheet>
  );
}

// ─── Agent Task Callout ──────────────────────────────────────────────────────

function AgentTaskCallout({ task, onCompleted }: { task: AgentTask; onCompleted: () => void }) {
  const [completing, setCompleting] = useState(false);
  const [done, setDone] = useState(false);
  const countdown = deadlineCountdown(task.deadline);
  const isOverdue = countdown === "Overdue" || task.status === "overdue";

  async function handleComplete() {
    if (completing || done) return;
    const notes = window.prompt("Add optional notes (or leave blank):");
    if (notes === null) return;
    setCompleting(true);
    try {
      const res = await fetch(`/api/agent-tasks/${task.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ notes: notes.trim() }),
      });
      if (res.ok) {
        setDone(true);
        onCompleted();
      }
    } catch {
    } finally {
      setCompleting(false);
    }
  }

  return (
    <div className={cn(
      "rounded-xl border p-4",
      done ? "bg-green-50 border-green-200" :
      isOverdue ? "bg-red-50 border-red-200" :
      "border-border bg-muted/40"
    )}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarCheck className={cn("h-4 w-4 shrink-0", done ? "text-green-600" : isOverdue ? "text-red-600" : "text-muted-foreground")} />
          <div>
            <p className={cn("text-[11px] font-bold uppercase tracking-wider", done ? "text-green-700" : isOverdue ? "text-red-700" : "text-muted-foreground")}>
              {done ? "Task Completed" : isOverdue ? "Overdue Task" : "Committed Task"}
            </p>
            {task.commitmentDetail && (
              <p className="text-[13px] font-medium text-foreground mt-0.5">{task.commitmentDetail}</p>
            )}
          </div>
        </div>
        {!done && task.status !== "completed" && (
          <button
            onClick={handleComplete}
            disabled={completing}
            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-green-700 bg-green-50 border border-green-300 rounded-lg hover:bg-green-100 transition-colors disabled:opacity-50 shrink-0"
          >
            {completing ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
            Done
          </button>
        )}
      </div>
      <div className="flex items-center gap-3 mt-2 flex-wrap">
        {task.agentName && (
          <span className="text-[11px] text-muted-foreground">Agent: {task.agentName}</span>
        )}
        {countdown && !done && (
          <span className={cn("text-[11px] font-medium", isOverdue ? "text-red-600" : "text-muted-foreground")}>
            Due: {formatAbsDate(task.deadline)} ({countdown})
          </span>
        )}
        {task.escalated && (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-red-100 border border-red-200 text-red-700 flex items-center gap-1">
            <AlertTriangle className="h-3 w-3" />
            Escalated
          </span>
        )}
      </div>
    </div>
  );
}

// ─── Activity Timeline ───────────────────────────────────────────────────────
// Pure activity feed: status changes, assignments, calls placed/received with
// duration, qualification milestones, tasks, handoff events. NO message bodies
// — clicking a message-related entry deep-links to the Messages tab.

type ActivityEventType =
  | "created"
  | "sms_in"
  | "sms_out"
  | "voice_call"
  | "qualified"
  | "ownership_handoff"
  | "task_created"
  | "task_completed"
  | "appointment_booked"
  | "commitment"
  | "escalation"
  | "routing"
  | "system";

export interface LeadEventRow {
  id: string;
  type: string;
  actor: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

function CrmLinkStatus({ lead, events }: { lead: Lead; events: LeadEventRow[] }) {
  const externalLeadId = (lead as unknown as { externalLeadId?: string | null }).externalLeadId;
  const normalizedSource = (lead.source ?? "").replace(/[\s_-]+/g, "").toLowerCase();
  const provider = [
    lead.metadata?.crmProvider,
    lead.metadata?.integrationProvider,
    lead.metadata?.externalProvider,
  ].find((value): value is string => typeof value === "string");
  const normalizedProvider = (provider ?? "").replace(/[\s_-]+/g, "").toLowerCase();
  const isFollowUpBoss =
    normalizedSource === "followupboss" || normalizedProvider === "followupboss";
  if (!isFollowUpBoss && !externalLeadId) return null;
  const integrationName = isFollowUpBoss ? "Follow Up Boss" : "Connected CRM";

  const state = resolveCrmLinkState(events, Boolean(externalLeadId), formatRelativePast);

  return (
    <div
      className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2"
      aria-label={`${integrationName}: ${state.label}`}
    >
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          {integrationName}
        </p>
        <p className="mt-0.5 truncate text-xs font-medium text-slate-800">{state.label}</p>
      </div>
      <span
        className={cn(
          "h-2.5 w-2.5 shrink-0 rounded-full",
          state.tone === "success" && "bg-emerald-500",
          state.tone === "neutral" && "bg-slate-400",
          state.tone === "waiting" && "bg-amber-400",
          state.tone === "attention" && "bg-red-500",
        )}
        aria-hidden="true"
      />
    </div>
  );
}

interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  label: string;
  detail?: string;
  timestamp: string;
  /** When set, clicking this row scrolls to this DOM id in the Messages tab. */
  threadDomId?: string;
}

function categorizeLeadEvent(type: string): ActivityEventType {
  if (type.startsWith("commitment.")) return "commitment";
  if (type === "owner.escalated" || type === "task.overdue" || type === "human_review.required") return "escalation";
  if (type === "routed" || type === "agent.notified") return "routing";
  return "system";
}

function labelLeadEvent(type: string, actor: string): string {
  switch (type) {
    case "commitment.offered": return "Commitment offered to lead";
    case "commitment.accepted": return "Lead committed";
    case "commitment.rescheduled": return "Commitment rescheduled";
    case "commitment.canceled": return "Commitment canceled";
    case "owner.escalated": return "Escalated to owner";
    case "task.created": return "Agent task created";
    case "task.overdue": return "Agent task overdue";
    case "routed": return "Lead routed to agent";
    case "agent.notified": return "Agent notified";
    case "human_review.required": return "Human review required";
    case "outcome.recorded": return "Outcome recorded";
    case "crm.synced": return "Synced to CRM";
    default: return `${type} (${actor})`;
  }
}

function buildActivity(
  lead: Lead & {
    appointmentBookedAt?: string | null;
    ownershipChangedAt?: string | null;
    ownershipState?: string | null;
  },
  messages: Message[],
  tasks: AgentTask[],
  leadEvents: LeadEventRow[] = [],
): ActivityEvent[] {
  const events: ActivityEvent[] = [];

  events.push({
    id: `created-${lead.id}`,
    type: "created",
    label: "Lead created",
    detail: lead.source ? `via ${formatSource(lead.source)}` : undefined,
    timestamp: lead.createdAt ?? new Date().toISOString(),
  });

  // Group voice messages into single call events; emit SMS as plain entries
  const thread = buildThread(messages);
  for (const item of thread) {
    if (item.kind === "call") {
      const dur = item.durationMs > 0 ? ` · ${formatCallDuration(item.durationMs)}` : "";
      events.push({
        id: `call-${item.callId}`,
        type: "voice_call",
        label: item.inbound ? `Inbound voice call${dur}` : `AI voice call placed${dur}`,
        detail: item.committed ? "Lead committed to a follow-up" : item.summary ? "AI summary recorded" : undefined,
        timestamp: item.endedAt,
        threadDomId: `thread-call-${item.callId}`,
      });
    }
    // SMS items intentionally omitted — they live in the Messages tab.
  }

  for (const task of tasks) {
    events.push({
      id: `task-created-${task.id}`,
      type: "task_created",
      label: task.taskType === "callback" ? "Callback task created" : "Consultation task created",
      detail: task.commitmentDetail ?? undefined,
      timestamp: task.createdAt,
    });
    if (task.completedAt) {
      events.push({
        id: `task-completed-${task.id}`,
        type: "task_completed",
        label: "Task marked complete",
        detail: task.completionNotes ?? undefined,
        timestamp: task.completedAt,
      });
    }
  }

  if (lead.appointmentBookedAt) {
    events.push({
      id: `appt-${lead.id}`,
      type: "appointment_booked",
      label: "Appointment booked",
      timestamp: lead.appointmentBookedAt,
    });
  }

  if (lead.ownershipChangedAt && lead.ownershipState === "human_owned") {
    events.push({
      id: `handoff-${lead.id}`,
      type: "ownership_handoff",
      label: "Handed off to agent",
      detail: lead.assignedToName ? `Owned by ${lead.assignedToName}` : undefined,
      timestamp: lead.ownershipChangedAt,
    });
  }

  if (lead.status === "qualified" || lead.status === "converted" || lead.status === "committed") {
    events.push({
      id: `qual-${lead.id}-${lead.status}`,
      type: "qualified",
      label:
        lead.status === "converted"
          ? "Marked converted"
          : lead.status === "committed"
            ? "Lead committed"
            : "Marked qualified",
      timestamp: lead.updatedAt ?? new Date().toISOString(),
    });
  }

  for (const evt of leadEvents) {
    const detailParts: string[] = [];
    const meta = evt.metadata ?? {};
    if (typeof meta.reason === "string") detailParts.push(meta.reason);
    if (typeof meta.severity === "string") detailParts.push(meta.severity);
    if (typeof meta.source === "string") detailParts.push(`source: ${formatSource(meta.source)}`);
    events.push({
      id: `evt-${evt.id}`,
      type: categorizeLeadEvent(evt.type),
      label: labelLeadEvent(evt.type, evt.actor),
      detail: detailParts.length > 0 ? detailParts.join(" · ") : undefined,
      timestamp: evt.createdAt,
    });
  }

  events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  return events;
}

const ACTIVITY_ICONS: Record<ActivityEventType, { icon: typeof Activity; color: string; bg: string }> = {
  created: { icon: User, color: "text-muted-foreground", bg: "bg-gray-100" },
  sms_in: { icon: MessageSquare, color: "text-blue-600", bg: "bg-blue-50" },
  sms_out: { icon: MessageSquare, color: "text-muted-foreground", bg: "bg-gray-100" },
  voice_call: { icon: Phone, color: "text-purple-600", bg: "bg-purple-50" },
  qualified: { icon: Sparkles, color: "text-amber-600", bg: "bg-amber-50" },
  ownership_handoff: { icon: User, color: "text-emerald-600", bg: "bg-emerald-50" },
  task_created: { icon: CalendarCheck, color: "text-muted-foreground", bg: "bg-gray-100" },
  task_completed: { icon: CheckCircle2, color: "text-green-600", bg: "bg-green-100" },
  appointment_booked: { icon: CalendarCheck, color: "text-emerald-600", bg: "bg-emerald-50" },
  commitment: { icon: CalendarCheck, color: "text-teal-600", bg: "bg-teal-50" },
  escalation: { icon: AlertCircle, color: "text-red-600", bg: "bg-red-50" },
  routing: { icon: User, color: "text-indigo-600", bg: "bg-indigo-50" },
  system: { icon: Activity, color: "text-slate-500", bg: "bg-slate-100" },
};

const ACTIVITY_PAGE_SIZE = 25;

function ActivityTimeline({
  lead,
  messages,
  tasks,
  events: leadEvents,
  onJumpToThreadItem,
}: {
  lead: Lead;
  messages: Message[];
  tasks: AgentTask[];
  events?: LeadEventRow[];
  onJumpToThreadItem?: (threadDomId: string) => void;
}) {
  const events = useMemo(
    () => buildActivity(lead as Parameters<typeof buildActivity>[0], messages, tasks, leadEvents ?? []),
    [lead, messages, tasks, leadEvents]
  );

  const [visibleCount, setVisibleCount] = useState(ACTIVITY_PAGE_SIZE);

  if (events.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
        <Activity className="h-8 w-8 mb-2 opacity-40" />
        <p className="text-sm">No activity yet.</p>
      </div>
    );
  }

  const shown = events.slice(0, visibleCount);
  const remaining = events.length - shown.length;

  return (
    <div className="relative">
      <div className="absolute left-[18px] top-0 bottom-0 w-px bg-muted" />
      <div className="space-y-3">
        {shown.map((event) => {
          const cfg = ACTIVITY_ICONS[event.type];
          const Icon = cfg.icon;
          const clickable = !!event.threadDomId && !!onJumpToThreadItem;
          const Wrapper: React.ElementType = clickable ? "button" : "div";
          return (
            <Wrapper
              key={event.id}
              {...(clickable
                ? {
                    onClick: () => onJumpToThreadItem!(event.threadDomId!),
                    type: "button",
                    "aria-label": `View ${event.label.toLowerCase()} in messages`,
                  }
                : {})}
              className={cn(
                "w-full text-left flex items-start gap-3 relative rounded-lg p-1.5 -m-1.5",
                clickable && "hover:bg-muted/40 transition-colors cursor-pointer"
              )}
            >
              <div
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-full shrink-0 border border-border z-10",
                  cfg.bg
                )}
              >
                <Icon className={cn("h-3.5 w-3.5", cfg.color)} />
              </div>
              <div className="flex-1 min-w-0 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-medium text-foreground truncate">{event.label}</p>
                  <span className="text-[10px] text-muted-foreground/70 shrink-0 tabular-nums">
                    {timeAgo(event.timestamp)}
                  </span>
                </div>
                {event.detail && (
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed line-clamp-2">
                    {event.detail}
                  </p>
                )}
              </div>
            </Wrapper>
          );
        })}
      </div>
      {remaining > 0 && (
        <button
          type="button"
          onClick={() => setVisibleCount((n) => n + ACTIVITY_PAGE_SIZE)}
          className="mt-3 w-full text-center text-[11px] font-medium text-blue-600 hover:text-blue-700 py-2 rounded-lg hover:bg-blue-50 transition-colors"
        >
          Load {Math.min(remaining, ACTIVITY_PAGE_SIZE)} more · {remaining} remaining
        </button>
      )}
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function ScoreBreakdownSection({
  scoreBreakdown,
  qualExplanation,
  children,
}: {
  scoreBreakdown: ScoreBreakdown;
  qualExplanation: string;
  children: React.ReactNode;
}) {
  const [showFull, setShowFull] = useState(false);

  // Compute top 2 component gaps (largest deficit from max) for the
  // mobile summary. Skips the representation modifier and any component
  // already at max.
  const topGaps = useMemo(() => {
    const maxPoints: Record<string, number> = {
      timeline: scoreBreakdown.intentType === "seller" ? 30 : 25,
      financing: 25, location: 15, budget: 15,
      motivation: scoreBreakdown.intentType === "seller" ? 15 : 10,
      engagement: scoreBreakdown.intentType === "seller" ? 15 : 10,
      property: 20, priceExpectation: 10, appointmentOpenness: 10,
    };
    return Object.entries(scoreBreakdown.components)
      .filter(([key]) => key !== "representationModifier")
      .map(([key, value]) => {
        const max = maxPoints[key] ?? 25;
        return { key, value, max, gap: max - value };
      })
      .filter((c) => c.gap > 0)
      .sort((a, b) => b.gap - a.gap)
      .slice(0, 2);
  }, [scoreBreakdown]);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Score</p>
        <span className={cn(
          "text-sm font-bold tabular-nums",
          scoreBreakdown.total >= 70 ? "text-green-600" :
          scoreBreakdown.total >= 40 ? "text-amber-500" :
          "text-red-500"
        )}>
          {scoreBreakdown.total}/100
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-[#e8e8e8] overflow-hidden mb-3">
        <div
          className={cn(
            "h-full rounded-full",
            scoreBreakdown.total >= 70 ? "bg-green-500" :
            scoreBreakdown.total >= 40 ? "bg-amber-500" :
            "bg-red-400"
          )}
          style={{ width: `${scoreBreakdown.total}%` }}
        />
      </div>

      {/* Mobile: brief top-2 gaps summary + tap to expand. (Task #199) */}
      <div className="sm:hidden">
        {showFull ? (
          children
        ) : (
          <div className="space-y-1.5">
            {topGaps.length === 0 ? (
              <p className="text-xs text-muted-foreground">No gaps — all qualification components scored max.</p>
            ) : (
              <>
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  Biggest gaps
                </p>
                {topGaps.map((g) => {
                  const label = g.key.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
                  return (
                    <div key={g.key} className="flex items-center justify-between text-xs">
                      <span className="text-[#444]">{label}</span>
                      <span className="tabular-nums text-muted-foreground">{g.value}/{g.max}</span>
                    </div>
                  );
                })}
              </>
            )}
            <button
              type="button"
              onClick={() => setShowFull(true)}
              className="mt-1 text-[11px] font-medium text-blue-600 hover:text-blue-700"
            >
              Show full breakdown →
            </button>
          </div>
        )}
      </div>

      {/* sm+: full per-component bars always visible. */}
      <div className="hidden sm:block">
        {children}
      </div>

      {qualExplanation && (
        <p className="text-xs text-muted-foreground leading-relaxed border-l-2 border-[#d0d0d0] pl-3 mt-3">
          {qualExplanation}
        </p>
      )}
    </div>
  );
}

function SnapshotGrid({
  primary,
  secondary,
}: {
  primary: { label: string; value: string | null | undefined }[];
  secondary: { label: string; value: string | null | undefined }[];
}) {
  const [showAll, setShowAll] = useState(false);
  return (
    <div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        {primary.map((r) => (
          <SnapshotRow key={r.label} label={r.label} value={r.value} />
        ))}
        {/* Secondary fields: hidden on mobile until "See all" is tapped;
            always visible at sm+ so the grid reads as the full 6. */}
        {secondary.map((r) => (
          <div
            key={r.label}
            className={cn("sm:contents", showAll ? "contents" : "hidden")}
          >
            <SnapshotRow label={r.label} value={r.value} />
          </div>
        ))}
      </div>
      {secondary.length > 0 && !showAll && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="sm:hidden mt-2 text-[11px] font-medium text-blue-600 hover:text-blue-700"
        >
          See all ({secondary.length} more) →
        </button>
      )}
    </div>
  );
}

function SnapshotRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">{label}</p>
      <p className="text-xs font-medium text-foreground truncate">{value || "—"}</p>
    </div>
  );
}

function CompactRow({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">{label}</p>
      <p className="text-xs text-muted-foreground truncate">{value || "—"}</p>
    </div>
  );
}
