"use client";

import { useState, useMemo, useEffect } from "react";
import { SLACountdown } from "@/components/app/SLACountdown";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { statusDotClass } from "@/lib/ui/labels";
import { LeadDrawer } from "@/components/app/LeadDrawer";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { useUser } from "@/hooks/useUser";
import {
  Search,
  Plus,
  X,
  Phone,
  ChevronRight,
  Download,
  Check,
  CheckSquare,
  Users,
  Inbox,
  AlertCircle,
  Sparkle,
  LifeBuoy,
  Filter,
} from "lucide-react";
import { toast } from "sonner";
import type { Lead, Agent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { avatarColor } from "@/lib/ui";
import { AnimatePresence, motion } from "framer-motion";
import { computeStaleness, STALENESS_STYLES } from "@/lib/leads/staleness";
import { formatSource } from "@/lib/sms/formatters";
import {
  buildLeadOperatingState,
  tabLabel,
  type IsaQueueTab,
  type LeadOperatingState,
} from "@/lib/leads/operating-state";

type SortField = "name" | "status" | "date" | "source" | "agent" | "stale";
type SortDir = "asc" | "desc";
const DEFAULT_QUEUE_TAB: IsaQueueTab = "now";

const ISA_TABS: { key: IsaQueueTab; label: string; helper: string }[] = [
  { key: "now", label: "Now", helper: "Needs a decision" },
  { key: "ai_working", label: "AI Working", helper: "Assistant is qualifying" },
  { key: "needs_info", label: "Needs Info", helper: "Missing required facts" },
  { key: "committed", label: "Committed", helper: "Callback or appointment" },
  { key: "agent_follow_up", label: "Agent Follow-Up", helper: "Owner accountability" },
  { key: "all", label: "All", helper: "Full lead list" },
];

// Filter labels come from the canonical broker vocabulary in
// lib/ui/labels.ts — keep these in lockstep with the drawer status pill
// and STATUS_SELECT_OPTIONS (UI audit 2026-06-11). Closed states get
// distinct labels because "Closed" twice in one dropdown is ambiguous.
const STATUS_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "new", label: "New" },
  { value: "contacted", label: "AI Contacting" },
  { value: "qualifying", label: "Qualifying" },
  { value: "qualified", label: "Ready for Agent" },
  { value: "assigned", label: "Assigned to Agent" },
  { value: "needs_action", label: "Needs Information" },
  { value: "committed", label: "Next Step Scheduled" },
  { value: "converted", label: "Closed — Won" },
  { value: "dead", label: "Closed — Lost" },
];

const SOURCE_OPTIONS = [
  { value: "website", label: "Website" },
  { value: "zillow", label: "Zillow" },
  { value: "realtor", label: "Realtor.com" },
  { value: "sms", label: "SMS" },
  { value: "voice", label: "Voice" },
  { value: "direct", label: "Direct" },
  { value: "other", label: "Other" },
];

const FINANCING_OPTIONS = [
  { value: "all", label: "All Financing" },
  { value: "pre-approved", label: "Pre-Approved" },
  { value: "cash", label: "Cash" },
  { value: "in-progress", label: "In Progress" },
  { value: "not-yet", label: "Not Yet" },
  { value: "unknown", label: "Unknown" },
];

function getFinancingStatus(lead: { metadata?: Record<string, unknown> }): string {
  const meta = lead.metadata;
  if (!meta) return "unknown";
  const f = meta.financing;
  if (typeof f !== "string" || !f) return "unknown";
  const lower = f.toLowerCase();
  if (/pre[\s-]*approv/i.test(lower)) return "pre-approved";
  if (/cash/i.test(lower)) return "cash";
  if (/in[\s-]*progress|working|lender|started|talk/i.test(lower)) return "in-progress";
  if (/not[\s-]*yet|no|haven/i.test(lower)) return "not-yet";
  return f;
}

function MobileCarrierReviewBanner() {
  const [dismissed, setDismissed] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    try { setDismissed(window.localStorage.getItem("lh.mobile.carrierReview.dismissed") === "1"); } catch {}
    setHydrated(true);
  }, []);
  if (!hydrated || dismissed) return null;
  return (
    <div className="md:hidden flex items-center justify-between gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
      <div className="flex items-center gap-1.5">
        <AlertCircle className="h-3 w-3 shrink-0" />
        <span>Texting approval pending carrier review</span>
      </div>
      <button
        type="button"
        onClick={() => {
          setDismissed(true);
          try { window.localStorage.setItem("lh.mobile.carrierReview.dismissed", "1"); } catch {}
        }}
        aria-label="Dismiss"
        className="text-amber-600 hover:text-amber-900 inline-flex items-center justify-center min-h-tap min-w-tap -m-2"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

// Single source of truth for status copy — lib/ui/labels.ts.
function getLeadOperatingState(lead: Lead): LeadOperatingState {
  return buildLeadOperatingState({
    ...lead,
    assignedAgentName: lead.assignedToName ?? null,
    latestInboundAt: (lead.metadata?.lastInboundAt as string | undefined) ?? null,
    latestOutboundAt: (lead.metadata?.lastOutboundAt as string | undefined) ?? lead.lastContactAt ?? null,
  });
}

function matchesQueueTab(lead: Lead, tab: IsaQueueTab): boolean {
  if (tab === "all") return true;
  const state = getLeadOperatingState(lead);
  if (tab === "now") {
    return (
      state.queueTab === "now" ||
      state.queueTab === "needs_info" ||
      state.queueTab === "agent_follow_up" ||
      state.slaStatus === "overdue" ||
      state.slaStatus === "blocked"
    );
  }
  return state.queueTab === tab;
}

function operatingToneClass(state: LeadOperatingState): string {
  switch (state.tone) {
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

function slaToneClass(status: LeadOperatingState["slaStatus"]): string {
  switch (status) {
    case "blocked":
      return "border-rose-200 bg-rose-50 text-rose-700";
    case "overdue":
      return "border-rose-200 bg-rose-50 text-rose-700";
    case "watch":
      return "border-amber-200 bg-amber-50 text-amber-700";
    default:
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
}

function attentionLabel(level: LeadOperatingState["attentionLevel"]): string {
  switch (level) {
    case "blocked":
      return "Blocked";
    case "urgent":
      return "Urgent";
    case "watch":
      return "Watch";
    default:
      return "Healthy";
  }
}

function statusValueLabel(value: string): string {
  return value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function queueCopy(tab: IsaQueueTab): { title: string; body: string } {
  switch (tab) {
    case "ai_working":
      return {
        title: "AI Working",
        body: "Active conversations where the assistant is still qualifying or following up.",
      };
    case "needs_info":
      return {
        title: "Needs Info",
        body: "Leads missing required buyer or seller facts. Callback offers stay blocked.",
      };
    case "committed":
      return {
        title: "Committed",
        body: "Leads with a callback, appointment, or selected next-step window.",
      };
    case "agent_follow_up":
      return {
        title: "Agent Follow-Up",
        body: "Handoffs where the agent must own, confirm, or complete follow-up.",
      };
    case "all":
      return {
        title: "All Leads",
        body: "Every lead with operating state, next action, owner, and qualification progress.",
      };
    case "now":
    default:
      return {
        title: "Now Queue",
        body: "The highest-priority leads where action or review protects conversion.",
      };
  }
}

function maskPhone(phone?: string | null): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  const last4 = digits.slice(-4);
  if (!last4) return "";
  return `(•••) •••-${last4}`;
}

function formatTimeAgo(dateStr?: string): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  const diff = Date.now() - d.getTime();
  if (diff < 60000) return "Just now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function LeadAvatar({ name, size = "sm" }: { name: string; size?: "sm" | "lg" }) {
  const initials = (name || "?")
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div
      className={cn(
        "rounded-full border border-slate-200 bg-slate-100 flex items-center justify-center text-slate-600 font-semibold shrink-0",
        size === "lg" ? "h-12 w-12 text-base" : "h-9 w-9 text-[11px]"
      )}
    >
      {initials}
    </div>
  );
}

interface LeadsPageClientProps {
  leads: Lead[];
  agents: Agent[];
  demoEnabled?: boolean;
  callbackSlaMins?: number;
}

export function LeadsPageClient({
  leads: initialLeads,
  agents,
  demoEnabled = false,
  callbackSlaMins = 30,
}: LeadsPageClientProps) {
  const router = useRouter();
  // Audit 2026-05-19: keep this screen reactive to URL changes so
  // unread deep-links (`?filter=unread`), notification deep-links
  // (`?id=<leadId>`), and the old `?status=` chip links all stay in
  // sync without a page reload.
  const searchParams = useSearchParams();
  const { isOwner } = useUser();
  const [search, setSearch] = useState("");
  const [queueFilter, setQueueFilter] = useState<IsaQueueTab>(DEFAULT_QUEUE_TAB);
  const [statusFilter, setStatusFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [financingFilter, setFinancingFilter] = useState("all");
  // Audit 2026-05-19: `?filter=unread` is the canonical deep-link for
  // "show me unread threads" — the separate /app/inbox surface was
  // retired in favour of this single Leads view. When the flag is on,
  // the list narrows to leads with unread inbound messages.
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [newLeadOpen, setNewLeadOpen] = useState(false);
  const [newLeadSubmitting, setNewLeadSubmitting] = useState(false);
  const [newLeadForm, setNewLeadForm] = useState({
    name: "",
    email: "",
    phone: "",
    source: "website",
  });

  useEffect(() => {
    // Sync filter state from the URL. Runs on mount AND whenever the
    // user navigates within /app/leads. Defaults reset when params
    // disappear so the chip selection in the UI stays truthful.
    const status = searchParams.get("status");
    const tab = searchParams.get("tab") as IsaQueueTab | null;
    const view = searchParams.get("view");
    const validTab = tab && ISA_TABS.some((item) => item.key === tab) ? tab : null;
    setQueueFilter(validTab ?? (status ? "all" : view === "isa_inbox" ? "now" : DEFAULT_QUEUE_TAB));
    setStatusFilter(status ?? "all");
    setUnreadOnly(searchParams.get("filter") === "unread");
    // `?id=<leadId>` opens the lead drawer — used by notification clicks
    // and the LeadDrawer's "Open in leads" shortcut. We only adopt the
    // URL value when it actually points at a known lead so a stale
    // deep-link doesn't render an empty drawer.
    const urlId = searchParams.get("id");
    if (urlId && initialLeads.some((l) => l.id === urlId)) {
      setSelectedLeadId(urlId);
    }
  }, [searchParams, initialLeads]);

  const [sortField, setSortField] = useState<SortField>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  // Bulk actions live behind an explicit select mode so the default queue
  // stays a clean operational inbox (no always-on checkboxes).
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkStatusOpen, setBulkStatusOpen] = useState(false);
  const [bulkAgentOpen, setBulkAgentOpen] = useState(false);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [bulkReassignmentNote, setBulkReassignmentNote] = useState("");
  const [bulkConfirm, setBulkConfirm] = useState<null | {
    title: string;
    body: string;
    confirmLabel: string;
    onConfirm: () => Promise<void> | void;
    tone?: "default" | "destructive";
  }>(null);
  const [agentSuggestion, setAgentSuggestion] = useState<
    | null
    | { agentId: string; agentName: string; reason: string }
  >(null);
  const [agentSuggestionLoading, setAgentSuggestionLoading] = useState(false);

  const agentMap = useMemo(
    () => Object.fromEntries(agents.map((a) => [a.id, a.name])),
    [agents]
  );

  const filteredLeads = useMemo(() => {
    let list = initialLeads;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (l) =>
          l.name?.toLowerCase().includes(q) ||
          (l.phone ?? "").toLowerCase().includes(q) ||
          (l.email ?? "").toLowerCase().includes(q)
      );
    }
    if (unreadOnly) {
      list = list.filter((l) => (l.unreadCount ?? 0) > 0);
    }
    if (queueFilter !== "all") {
      list = list.filter((l) => matchesQueueTab(l, queueFilter));
    }
    if (statusFilter !== "all") {
      if (statusFilter === "needs_action") {
        list = list.filter((l) => l.status === "needs_action" || l.status === "human_review");
      } else {
        list = list.filter((l) => l.status === statusFilter);
      }
    }
    if (sourceFilter !== "all")
      list = list.filter((l) => (l.source ?? "") === sourceFilter);
    if (financingFilter !== "all") {
      list = list.filter((l) => {
        const fs = getFinancingStatus(l as unknown as { metadata?: Record<string, unknown> });
        return fs === financingFilter;
      });
    }

    const sorted = [...list].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "name":
          cmp = (a.name ?? "").localeCompare(b.name ?? "");
          break;
        case "status":
          cmp = (a.status ?? "").localeCompare(b.status ?? "");
          break;
        case "source":
          cmp = (a.source ?? "").localeCompare(b.source ?? "");
          break;
        case "agent": {
          const aName = a.assignedTo ? (agentMap[a.assignedTo] ?? a.assignedToName ?? "") : "";
          const bName = b.assignedTo ? (agentMap[b.assignedTo] ?? b.assignedToName ?? "") : "";
          cmp = aName.localeCompare(bName);
          break;
        }
        case "stale": {
          // "Staleness" = how long since last contact. Higher value = staler.
          // Leads with no lastContactAt ("Never") are treated as the stalest possible.
          const now = Date.now();
          const aStale = a.lastContactAt
            ? now - new Date(a.lastContactAt).getTime()
            : Number.POSITIVE_INFINITY;
          const bStale = b.lastContactAt
            ? now - new Date(b.lastContactAt).getTime()
            : Number.POSITIVE_INFINITY;
          // asc = freshest first (smallest age first); desc = stalest first.
          if (aStale === bStale) cmp = 0;
          else cmp = aStale < bStale ? -1 : 1;
          break;
        }
        case "date":
        default:
          cmp = new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime();
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return sorted;
  }, [initialLeads, search, queueFilter, statusFilter, sourceFilter, financingFilter, unreadOnly, sortField, sortDir, agentMap]);

  const uniqueSources = useMemo(
    () => Array.from(new Set(initialLeads.map((l) => l.source).filter(Boolean))),
    [initialLeads]
  );

  const operatingStates = useMemo(
    () => initialLeads.map((lead) => getLeadOperatingState(lead)),
    [initialLeads],
  );

  const commandMetrics = useMemo(() => {
    return {
      urgent: operatingStates.filter((state) => state.attentionLevel === "urgent").length,
      blocked: operatingStates.filter((state) => state.attentionLevel === "blocked").length,
      outboundBlocked: operatingStates.filter((state) => state.nextAction === "suppress_outbound").length,
      fullyQualified: operatingStates.filter(
        (state) => state.qualificationCompleteCount === state.qualificationTotalCount,
      ).length,
    };
  }, [operatingStates]);

  const activeFilterCount =
    (queueFilter !== DEFAULT_QUEUE_TAB ? 1 : 0) +
    (statusFilter !== "all" ? 1 : 0) +
    (sourceFilter !== "all" ? 1 : 0) +
    (financingFilter !== "all" ? 1 : 0) +
    (search.trim() ? 1 : 0);
  const inboxMode = searchParams.get("view") === "isa_inbox";

  async function handleNewLeadSubmit(e: React.FormEvent) {
    e.preventDefault();
    const name = newLeadForm.name.trim();
    const phone = newLeadForm.phone.trim();
    if (!name) {
      toast.error("Name is required");
      return;
    }
    if (!phone) {
      toast.error("Phone is required");
      return;
    }
    setNewLeadSubmitting(true);
    try {
      if (demoEnabled) {
        toast.info("Demo: lead not saved.");
        setNewLeadOpen(false);
        setNewLeadForm({ name: "", email: "", phone: "", source: "website" });
        return;
      }
      const res = await fetch("/api/v2/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name,
          phone,
          email: newLeadForm.email.trim() || undefined,
          source: newLeadForm.source || "website",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error ?? "Failed to create lead");
        return;
      }
      toast.success("Lead created");
      setNewLeadOpen(false);
      setNewLeadForm({ name: "", email: "", phone: "", source: "website" });
      router.refresh();
    } catch {
      toast.error("Failed to create lead");
    } finally {
      setNewLeadSubmitting(false);
    }
  }

  function toggleSelectMode() {
    if (selectMode) setSelectedIds(new Set());
    setSelectMode(!selectMode);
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
    if (selectedIds.size === filteredLeads.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredLeads.map((l) => l.id)));
    }
  }

  async function callBulk(action: string, payload: Record<string, unknown>): Promise<{ updated: number; skipped: number } | null> {
    const res = await fetch("/api/v2/leads/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ action, leadIds: Array.from(selectedIds), ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      toast.error(data?.error ?? "Bulk action failed");
      return null;
    }
    return { updated: data.data?.updated ?? 0, skipped: data.data?.skipped ?? 0 };
  }

  async function performBulkStatusChange(newStatus: string) {
    if (demoEnabled) {
      toast.success(`Updated ${selectedIds.size} leads (demo)`);
      setBulkStatusOpen(false);
      setSelectedIds(new Set());
      return;
    }
    setBulkUpdating(true);
    try {
      const result = await callBulk("status", { status: newStatus });
      if (!result) return;
      toast.success(
        `Updated ${result.updated} lead${result.updated !== 1 ? "s" : ""}` +
          (result.skipped > 0 ? ` · ${result.skipped} skipped` : "")
      );
      setSelectedIds(new Set());
      setBulkStatusOpen(false);
      router.refresh();
    } finally {
      setBulkUpdating(false);
    }
  }

  function handleBulkStatusChange(newStatus: string) {
    const label = STATUS_OPTIONS.find((s) => s.value === newStatus)?.label ?? newStatus;
    setBulkConfirm({
      title: "Change status",
      body: `Set status to "${label}" for ${selectedIds.size} lead${selectedIds.size !== 1 ? "s" : ""}?`,
      confirmLabel: "Update",
      onConfirm: async () => {
        await performBulkStatusChange(newStatus);
      },
    });
  }

  async function performBulkAgentAssign(agentId: string) {
    if (demoEnabled) {
      toast.success(`Assigned ${selectedIds.size} leads (demo)`);
      setBulkAgentOpen(false);
      setBulkReassignmentNote("");
      setSelectedIds(new Set());
      return;
    }
    setBulkUpdating(true);
    const note = bulkReassignmentNote.trim() || undefined;
    try {
      const result = await callBulk("assign", {
        assignedAgentId: agentId === "none" ? null : agentId,
        ...(note ? { reassignmentNote: note } : {}),
      });
      if (!result) return;
      toast.success(
        `Assigned ${result.updated} lead${result.updated !== 1 ? "s" : ""}` +
          (result.skipped > 0 ? ` · ${result.skipped} skipped` : "")
      );
      setSelectedIds(new Set());
      setBulkReassignmentNote("");
      setBulkAgentOpen(false);
      router.refresh();
    } finally {
      setBulkUpdating(false);
    }
  }

  function handleBulkAgentAssign(agentId: string) {
    const agentName =
      agentId === "none"
        ? "Unassigned"
        : agents.find((a) => a.id === agentId)?.name ?? "this agent";
    setBulkConfirm({
      title: "Reassign leads",
      body: `Assign ${selectedIds.size} lead${selectedIds.size !== 1 ? "s" : ""} to ${agentName}?`,
      confirmLabel: "Assign",
      onConfirm: async () => {
        await performBulkAgentAssign(agentId);
      },
    });
  }

  async function performBulkReengage() {
    if (demoEnabled) {
      toast.success(`Re-engaged ${selectedIds.size} leads (demo)`);
      setSelectedIds(new Set());
      return;
    }
    setBulkUpdating(true);
    try {
      const res = await fetch("/api/v2/rescue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "bulk_reengage", leadIds: Array.from(selectedIds) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error ?? "Re-engage failed");
        return;
      }
      const sent = data.data?.sent ?? 0;
      const failed = data.data?.failed ?? 0;
      toast.success(
        `Re-engaged ${sent} lead${sent !== 1 ? "s" : ""}` +
          (failed > 0 ? ` · ${failed} skipped` : "")
      );
      setSelectedIds(new Set());
      router.refresh();
    } finally {
      setBulkUpdating(false);
    }
  }

  function handleBulkReengage() {
    setBulkConfirm({
      title: "Re-engage with AI",
      body: `Send an AI re-engagement message to ${selectedIds.size} lead${selectedIds.size !== 1 ? "s" : ""}? Leads without consent or that are opted out will be skipped automatically.`,
      confirmLabel: "Send AI messages",
      onConfirm: async () => {
        await performBulkReengage();
      },
    });
  }

  async function performBulkSendToRescue() {
    if (demoEnabled) {
      toast.success(`Queued ${selectedIds.size} leads for nurture (demo)`);
      setSelectedIds(new Set());
      return;
    }
    setBulkUpdating(true);
    try {
      const result = await callBulk("rescue_queue", {});
      if (!result) return;
      toast.success(
        `Queued ${result.updated} lead${result.updated !== 1 ? "s" : ""} for nurture` +
          (result.skipped > 0 ? ` · ${result.skipped} skipped` : "")
      );
      setSelectedIds(new Set());
      router.refresh();
    } finally {
      setBulkUpdating(false);
    }
  }

  function handleBulkSendToRescue() {
    setBulkConfirm({
      title: "Send to Nurture",
      body: `Queue ${selectedIds.size} lead${selectedIds.size !== 1 ? "s" : ""} for stale-lead nurture? They'll appear in the Nurture queue for review.`,
      confirmLabel: "Queue for nurture",
      onConfirm: async () => {
        await performBulkSendToRescue();
      },
    });
  }

  // Fetch AI-suggested agent when the assign dialog opens
  useEffect(() => {
    if (!bulkAgentOpen || demoEnabled || selectedIds.size === 0) {
      setAgentSuggestion(null);
      return;
    }
    let cancelled = false;
    setAgentSuggestionLoading(true);
    setAgentSuggestion(null);
    fetch("/api/v2/leads/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ action: "suggest_agent", leadIds: Array.from(selectedIds) }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.success && data.data?.suggestion) {
          setAgentSuggestion(data.data.suggestion);
        } else {
          setAgentSuggestion(null);
        }
      })
      .catch(() => {
        if (!cancelled) setAgentSuggestion(null);
      })
      .finally(() => {
        if (!cancelled) setAgentSuggestionLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bulkAgentOpen, demoEnabled, selectedIds]);

  function handleExportCsv() {
    const headers = [
      "Name", "Phone", "Email", "Status", "Source",
      "AI Score", "Assigned Agent", "Budget", "Timeline", "Area",
      "Created", "Last Activity",
    ];

    function escapeCsv(value: string): string {
      if (value.includes(",") || value.includes('"') || value.includes("\n")) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return value;
    }

    const rows = filteredLeads.map((lead) => [
      lead.name ?? "",
      lead.phone ?? "",
      lead.email ?? "",
      lead.status ?? "",
      lead.source ? formatSource(lead.source) : "",
      lead.qualificationScore != null ? String(lead.qualificationScore) : "",
      lead.assignedTo ? agentMap[lead.assignedTo] ?? lead.assignedToName ?? "" : "",
      lead.budget ?? "",
      lead.timeline ?? "",
      lead.area ?? "",
      lead.createdAt ? new Date(lead.createdAt).toLocaleDateString() : "",
      lead.updatedAt ? new Date(lead.updatedAt).toLocaleDateString() : lead.createdAt ? new Date(lead.createdAt).toLocaleDateString() : "",
    ]);

    const csv = [headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `leads-export-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredLeads.length} leads`);
  }

  return (
    <div className="space-y-3">
      <QueueHeader
        inboxMode={inboxMode}
        totalCount={initialLeads.length}
        shownCount={filteredLeads.length}
        activeFilterCount={activeFilterCount}
        urgentCount={commandMetrics.urgent}
        blockedCount={commandMetrics.blocked}
        outboundBlockedCount={commandMetrics.outboundBlocked}
        fullyQualifiedCount={commandMetrics.fullyQualified}
        onExport={handleExportCsv}
        onNewLead={() => setNewLeadOpen(true)}
        canCreateLead={isOwner}
        exportDisabled={filteredLeads.length === 0}
      />

      <section className="rounded-xl border border-border bg-white shadow-sm">
        <div className="border-b border-border px-3 py-2">
          <QueueTabs
            active={queueFilter}
            onChange={(tab) => {
              setQueueFilter(tab);
              setStatusFilter("all");
            }}
          />
        </div>
        <div className="px-3 py-2">
          <QueueToolbar
            search={search}
            onSearchChange={setSearch}
            sourceFilter={sourceFilter}
            onSourceChange={setSourceFilter}
            financingFilter={financingFilter}
            onFinancingChange={setFinancingFilter}
            sources={uniqueSources as string[]}
            activeFilterCount={activeFilterCount}
            selectMode={selectMode}
            onToggleSelectMode={toggleSelectMode}
            onClear={() => {
              setSearch("");
              setQueueFilter(DEFAULT_QUEUE_TAB);
              setStatusFilter("all");
              setSourceFilter("all");
              setFinancingFilter("all");
            }}
          />
        </div>
      </section>

      {/* Mobile-only inline carrier-review banner */}
      <MobileCarrierReviewBanner />

      <AnimatePresence>
        {selectMode && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="sticky top-2 z-30 bg-[#111] text-white rounded-xl px-4 py-3 flex flex-wrap items-center gap-3 shadow-lg shadow-black/20 ring-1 ring-white/10"
          >
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-white/20 text-xs font-bold">
                {selectedIds.size}
              </span>
              <span className="text-sm font-sans font-medium">
                lead{selectedIds.size !== 1 ? "s" : ""} selected
              </span>
              {filteredLeads.length > 0 && selectedIds.size < filteredLeads.length && (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="text-xs font-sans font-medium text-white/70 underline underline-offset-2 hover:text-white"
                >
                  Select all {filteredLeads.length}
                </button>
              )}
            </div>
            <div className="flex gap-2 ml-auto">
              {isOwner && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="font-sans gap-1.5 bg-white/10 hover text-white border-0 rounded-lg text-xs h-8"
                  onClick={() => setBulkAgentOpen(true)}
                  disabled={bulkUpdating || selectedIds.size === 0}
                >
                  <Users className="h-3.5 w-3.5" />
                  Assign
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                className="font-sans gap-1.5 bg-white/10 hover text-white border-0 rounded-lg text-xs h-8"
                onClick={handleBulkReengage}
                disabled={bulkUpdating || selectedIds.size === 0}
              >
                <Sparkle className="h-3.5 w-3.5" />
                Re-engage with AI
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="font-sans gap-1.5 bg-white/10 hover text-white border-0 rounded-lg text-xs h-8"
                onClick={() => setBulkStatusOpen(true)}
                disabled={bulkUpdating || selectedIds.size === 0}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                Change Status
              </Button>
              {isOwner && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="font-sans gap-1.5 bg-white/10 hover text-white border-0 rounded-lg text-xs h-8"
                  onClick={handleBulkSendToRescue}
                  disabled={bulkUpdating || selectedIds.size === 0}
                >
                  <LifeBuoy className="h-3.5 w-3.5" />
                  Send to Nurture
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                className="font-sans bg-white/10 hover text-white border-0 rounded-lg h-8 w-8 p-0"
                onClick={toggleSelectMode}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <WorkQueuePanel
        leads={filteredLeads}
        activeTab={queueFilter}
        onOpenLead={(leadId) => setSelectedLeadId(leadId)}
        agentMap={agentMap}
        callbackSlaMins={callbackSlaMins}
        selectMode={selectMode}
        selectedIds={selectedIds}
        onToggleSelect={toggleSelectLead}
        canCreateLead={isOwner}
        onNewLead={() => setNewLeadOpen(true)}
        hasFilters={
          !!search.trim() ||
          queueFilter !== DEFAULT_QUEUE_TAB ||
          statusFilter !== "all" ||
          sourceFilter !== "all" ||
          financingFilter !== "all"
        }
        onClearFilters={() => {
          setSearch("");
          setQueueFilter(DEFAULT_QUEUE_TAB);
          setStatusFilter("all");
          setSourceFilter("all");
          setFinancingFilter("all");
        }}
      />


      <LeadDrawer
        leadId={selectedLeadId}
        open={!!selectedLeadId}
        onClose={() => setSelectedLeadId(null)}
        callbackSlaMins={callbackSlaMins}
      />

      <Dialog open={newLeadOpen} onOpenChange={setNewLeadOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-[#111] to-[#333] flex items-center justify-center shadow-sm">
                <Plus className="h-4 w-4 text-white" />
              </div>
              <div>
                <span className="text-lg font-semibold text-foreground">New Lead</span>
                <p className="text-xs text-muted-foreground font-sans font-normal mt-0.5">Add a new lead to your pipeline</p>
              </div>
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleNewLeadSubmit} className="space-y-4 mt-2">
            <div className="space-y-1.5">
              <Label htmlFor="new-lead-name" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Name *</Label>
              <Input
                id="new-lead-name"
                value={newLeadForm.name}
                onChange={(e) => setNewLeadForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Lead name"
                className="font-sans rounded-xl border-border focus:border-blue-400 focus:ring-blue-400/20"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-lead-phone" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Phone *</Label>
              <Input
                id="new-lead-phone"
                value={newLeadForm.phone}
                onChange={(e) => setNewLeadForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+1 234 567 8900"
                className="font-sans rounded-xl border-border focus:border-blue-400 focus:ring-blue-400/20"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-lead-email" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Email</Label>
              <Input
                id="new-lead-email"
                type="email"
                value={newLeadForm.email}
                onChange={(e) => setNewLeadForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="email@example.com"
                className="font-sans rounded-xl border-border focus:border-blue-400 focus:ring-blue-400/20"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Source</Label>
              <div className="flex gap-2 flex-wrap">
                {SOURCE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setNewLeadForm((f) => ({ ...f, source: opt.value }))}
                    className={cn(
                      "px-3 py-1.5 rounded-full text-xs font-medium font-sans transition-all duration-150 border",
                      newLeadForm.source === opt.value
                        ? "bg-[#111111] text-white border-[#111111]"
                        : "bg-white text-muted-foreground border-border hover:border-foreground/15"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setNewLeadOpen(false)}
                disabled={newLeadSubmitting}
                className="rounded-xl border-border"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-[#111] hover:bg-[#222] rounded-xl shadow-sm"
                disabled={newLeadSubmitting}
              >
                {newLeadSubmitting ? (
                  <span className="flex items-center gap-2">
                    <div className="h-3.5 w-3.5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                    Creating…
                  </span>
                ) : "Create Lead"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkStatusOpen} onOpenChange={setBulkStatusOpen}>
        <DialogContent className="sm:max-w-sm rounded-2xl border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center shadow-sm">
                <CheckSquare className="h-4 w-4 text-white" />
              </div>
              <div>
                <span className="text-lg font-semibold text-foreground">Change Status</span>
                <p className="text-xs text-muted-foreground font-sans font-normal mt-0.5">{selectedIds.size} lead{selectedIds.size !== 1 ? "s" : ""} selected</p>
              </div>
            </DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2 py-2">
            {STATUS_OPTIONS.filter((o) => o.value !== "all").map((opt) => (
              <Button
                key={opt.value}
                variant="outline"
                className="font-sans justify-start rounded-xl gap-2.5 border-border hover:border-foreground/15 hover:shadow-sm transition-all active:scale-[0.98]"
                disabled={bulkUpdating || selectedIds.size === 0}
                onClick={() => handleBulkStatusChange(opt.value)}
              >
                <span className={cn("w-2.5 h-2.5 rounded-full shrink-0", opt.value === "all" ? "bg-gray-400" : statusDotClass(opt.value))} />
                {opt.label}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkAgentOpen} onOpenChange={setBulkAgentOpen}>
        <DialogContent className="sm:max-w-sm rounded-2xl border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-purple-500 to-violet-600 flex items-center justify-center shadow-sm">
                <Users className="h-4 w-4 text-white" />
              </div>
              <div>
                <span className="text-lg font-semibold text-foreground">Assign Agent</span>
                <p className="text-xs text-muted-foreground font-sans font-normal mt-0.5">{selectedIds.size} lead{selectedIds.size !== 1 ? "s" : ""} selected</p>
              </div>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {(agentSuggestionLoading || agentSuggestion) && (
              <div className="rounded-xl border border-purple-200 bg-gradient-to-br from-purple-50 to-violet-50 p-3">
                <div className="flex items-start gap-2.5">
                  <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-purple-500 to-violet-600 flex items-center justify-center shrink-0">
                    <Sparkle className="h-3.5 w-3.5 text-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-purple-700">
                      AI suggestion
                    </div>
                    {agentSuggestionLoading ? (
                      <div className="text-[12px] text-muted-foreground mt-0.5">Analyzing routing & history…</div>
                    ) : agentSuggestion ? (
                      <>
                        <div className="text-[13px] font-semibold text-foreground mt-0.5">{agentSuggestion.agentName}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">{agentSuggestion.reason}</div>
                        <Button
                          size="sm"
                          className="mt-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs h-7 px-3"
                          disabled={bulkUpdating || selectedIds.size === 0}
                          onClick={() => handleBulkAgentAssign(agentSuggestion.agentId)}
                        >
                          Assign to {agentSuggestion.agentName.split(" ")[0]}
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
                Reassignment context (optional)
              </label>
              <textarea
                value={bulkReassignmentNote}
                onChange={(e) => setBulkReassignmentNote(e.target.value)}
                placeholder="Add context for the agent (e.g., lead prefers evenings, spoke to spouse)..."
                rows={2}
                maxLength={500}
                className="w-full resize-none rounded-xl border border-border text-sm px-3 py-2 text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:border-muted-foreground transition-colors"
              />
            </div>
            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full font-sans justify-start rounded-xl border-border hover:border-foreground/15 hover:shadow-sm transition-all active:scale-[0.98]"
                disabled={bulkUpdating || selectedIds.size === 0}
                onClick={() => handleBulkAgentAssign("none")}
              >
                <span className="text-muted-foreground italic">Unassigned</span>
              </Button>
              {agents.map((a) => (
                <Button
                  key={a.id}
                  variant="outline"
                  className="w-full font-sans justify-start gap-2.5 rounded-xl border-border hover:border-foreground/15 hover:shadow-sm transition-all active:scale-[0.98]"
                  disabled={bulkUpdating || selectedIds.size === 0}
                  onClick={() => handleBulkAgentAssign(a.id)}
                >
                  <div className="h-6 w-6 rounded-full flex items-center justify-center text-white text-[10px] font-bold shrink-0" style={{ backgroundColor: avatarColor(a.name) }}>
                    {a.name.charAt(0).toUpperCase()}
                  </div>
                  {a.name}
                </Button>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!bulkConfirm} onOpenChange={(open) => !open && setBulkConfirm(null)}>
        <DialogContent className="sm:max-w-sm rounded-2xl border-border">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-foreground">
              {bulkConfirm?.title ?? "Confirm"}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground font-sans">
            {bulkConfirm?.body}
          </p>
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkConfirm(null)}
              disabled={bulkUpdating}
              className="rounded-xl border-border"
            >
              Cancel
            </Button>
            <Button
              type="button"
              className={cn(
                "rounded-xl shadow-sm",
                bulkConfirm?.tone === "destructive"
                  ? "bg-red-600 hover:bg-red-700"
                  : "bg-[#111] hover:bg-[#222]"
              )}
              disabled={bulkUpdating}
              onClick={async () => {
                const c = bulkConfirm;
                if (!c) return;
                await c.onConfirm();
                setBulkConfirm(null);
              }}
            >
              {bulkUpdating ? (
                <span className="flex items-center gap-2">
                  <div className="h-3.5 w-3.5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                  Working…
                </span>
              ) : (bulkConfirm?.confirmLabel ?? "Confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function QueueHeader({
  inboxMode,
  totalCount,
  shownCount,
  activeFilterCount,
  onExport,
  onNewLead,
  canCreateLead,
  exportDisabled,
}: {
  inboxMode: boolean;
  totalCount: number;
  shownCount: number;
  activeFilterCount: number;
  urgentCount: number;
  blockedCount: number;
  outboundBlockedCount: number;
  fullyQualifiedCount: number;
  onExport: () => void;
  onNewLead: () => void;
  canCreateLead: boolean;
  exportDisabled: boolean;
}) {
  return (
    <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
          {inboxMode ? "Active Conversations" : "Lead Queue"}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {activeFilterCount > 0 ? `${shownCount} of ${totalCount} leads shown` : `${totalCount} leads`}
        </p>
      </div>
      <div className="flex w-full gap-2 sm:w-auto">
        <Button
          variant="outline"
          onClick={onExport}
          size="sm"
          className="h-9 rounded-lg border-border px-3 text-xs font-semibold text-slate-700"
          disabled={exportDisabled}
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Export</span>
        </Button>
        {canCreateLead && (
          <Button
            onClick={onNewLead}
            size="sm"
            className="h-9 rounded-lg bg-slate-950 px-3 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            New Lead
          </Button>
        )}
      </div>
    </section>
  );
}

function QueueHeaderMetric({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "danger" | "warn" | "success" | "neutral";
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <span className="text-xs font-medium text-slate-600">{label}</span>
      <span
        className={cn(
          "text-sm font-semibold tabular-nums",
          tone === "danger" && "text-rose-600",
          tone === "warn" && "text-amber-600",
          tone === "success" && "text-emerald-600",
          tone === "neutral" && "text-slate-700",
        )}
      >
        {value}
      </span>
    </div>
  );
}

function QueueTabs({
  active,
  onChange,
}: {
  active: IsaQueueTab;
  onChange: (tab: IsaQueueTab) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <div className="flex min-w-max gap-1">
        {ISA_TABS.map((tab) => {
          const selected = active === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onChange(tab.key)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors",
                selected
                  ? "bg-slate-950 text-white"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-950",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function QueueToolbar({
  search,
  onSearchChange,
  sourceFilter,
  onSourceChange,
  financingFilter,
  onFinancingChange,
  sources,
  activeFilterCount,
  onClear,
  selectMode,
  onToggleSelectMode,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  sourceFilter: string;
  onSourceChange: (value: string) => void;
  financingFilter: string;
  onFinancingChange: (value: string) => void;
  sources: string[];
  activeFilterCount: number;
  onClear: () => void;
  selectMode: boolean;
  onToggleSelectMode: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          placeholder="Search leads..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="h-9 rounded-lg border-border bg-white pl-9 text-sm"
        />
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-9 rounded-lg border-border bg-white px-3 text-xs font-semibold text-slate-700"
          >
            <Filter className="h-3.5 w-3.5" />
            Filters
            {activeFilterCount > 0 && (
              <span className="ml-1 rounded-md bg-slate-950 px-1.5 py-0.5 text-[10px] text-white">
                {activeFilterCount}
              </span>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[280px]">
          <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Lead source
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup value={sourceFilter} onValueChange={onSourceChange}>
            <DropdownMenuRadioItem value="all">All sources</DropdownMenuRadioItem>
            {sources.map((source) => (
              <DropdownMenuRadioItem key={source} value={source}>
                {formatSource(source)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Financing
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup value={financingFilter} onValueChange={onFinancingChange}>
            {FINANCING_OPTIONS.map((opt) => (
              <DropdownMenuRadioItem key={opt.value} value={opt.value}>
                {opt.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {activeFilterCount > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onClear} className="text-xs text-muted-foreground">
                <X className="mr-2 h-3.5 w-3.5" />
                Clear filters
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant={selectMode ? "default" : "outline"}
        size="sm"
        onClick={onToggleSelectMode}
        className={cn(
          "h-9 rounded-lg px-3 text-xs font-semibold",
          selectMode
            ? "bg-slate-950 text-white hover:bg-slate-800"
            : "border-border bg-white text-slate-700"
        )}
      >
        <CheckSquare className="h-3.5 w-3.5" />
        {selectMode ? "Done" : "Select"}
      </Button>
    </div>
  );
}

function WorkQueuePanel({
  leads,
  activeTab,
  onOpenLead,
  agentMap,
  callbackSlaMins,
  canCreateLead,
  onNewLead,
  hasFilters,
  onClearFilters,
  selectMode,
  selectedIds,
  onToggleSelect,
}: {
  leads: Lead[];
  activeTab: IsaQueueTab;
  onOpenLead: (id: string) => void;
  agentMap: Record<string, string>;
  callbackSlaMins: number;
  canCreateLead: boolean;
  onNewLead: () => void;
  hasFilters: boolean;
  onClearFilters: () => void;
  selectMode: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-white shadow-sm">
      {leads.length === 0 ? (
        <QueueEmptyState
          activeTab={activeTab}
          canCreateLead={canCreateLead}
          hasFilters={hasFilters}
          onClearFilters={onClearFilters}
          onNewLead={onNewLead}
        />
      ) : (
        <div className="divide-y divide-border">
          {leads.map((lead) => {
            const operating = getLeadOperatingState(lead);
            const agentName = lead.assignedTo
              ? agentMap[lead.assignedTo] ?? lead.assignedToName ?? null
              : lead.assignedToName ?? null;
            return (
              <WorkQueueItem
                key={lead.id}
                lead={lead}
                operating={operating}
                agentName={agentName}
                onOpenLead={onOpenLead}
                callbackSlaMins={callbackSlaMins}
                selectMode={selectMode}
                selected={selectedIds.has(lead.id)}
                onToggleSelect={onToggleSelect}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

function WorkQueueItem({
  lead,
  operating,
  agentName,
  onOpenLead,
  callbackSlaMins,
  selectMode,
  selected,
  onToggleSelect,
}: {
  lead: Lead;
  operating: LeadOperatingState;
  agentName: string | null;
  onOpenLead: (id: string) => void;
  callbackSlaMins: number;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
}) {
  // In select mode the whole row toggles selection; otherwise it opens the drawer.
  const handleRowClick = () => (selectMode ? onToggleSelect(lead.id) : onOpenLead(lead.id));
  const sourceLabel = lead.source ? formatSource(lead.source) : "Unknown source";
  const lastActivity = formatTimeAgo(lead.lastMessageAt ?? lead.lastContactAt ?? lead.updatedAt ?? lead.createdAt);
  const missing = operating.missingQualificationFields;

  return (
    <div
      className={cn(
        "group grid gap-3 px-4 py-2.5 transition-colors hover:bg-slate-50 md:grid-cols-[minmax(250px,1fr)_minmax(220px,0.85fr)_minmax(260px,1fr)_auto] md:items-center",
        selected && "bg-slate-50"
      )}
    >
      <button
        type="button"
        onClick={handleRowClick}
        className="flex min-w-0 items-center gap-3 text-left"
      >
        {selectMode && (
          <span
            aria-hidden
            className={cn(
              "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors",
              selected ? "border-slate-950 bg-slate-950 text-white" : "border-border bg-white"
            )}
          >
            {selected && <Check className="h-3.5 w-3.5" />}
          </span>
        )}
        <span className="relative shrink-0">
          <LeadAvatar name={lead.name ?? "?"} />
          <span
            aria-hidden
            className={cn(
              "absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white",
              operatingDotClass(operating)
            )}
          />
        </span>
        <LeadIdentity lead={lead} sourceLabel={sourceLabel} />
      </button>

      <button type="button" onClick={() => onOpenLead(lead.id)} className="min-w-0 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("h-1.5 w-1.5 rounded-full", operatingDotClass(operating))} />
          <p className="truncate text-sm font-semibold text-slate-950">{operating.nextActionLabel}</p>
        </div>
        <p className="mt-1 text-xs text-slate-500">{operating.currentStateLabel}</p>
      </button>

      <button type="button" onClick={() => onOpenLead(lead.id)} className="min-w-0 text-left">
        <div className="flex items-center gap-1.5">
          <span className="flex items-center gap-0.5" aria-hidden>
            {operating.qualificationGates.map((gate) => (
              <span
                key={gate.key}
                title={gate.label}
                className={cn(
                  "h-1.5 w-3.5 rounded-full",
                  gate.complete ? "bg-emerald-500" : "bg-slate-200"
                )}
              />
            ))}
          </span>
          <span className="text-[11px] font-semibold tabular-nums text-slate-600">
            {operating.qualificationCompleteCount}/{operating.qualificationTotalCount}
          </span>
        </div>
        {missing.length > 0 ? (
          <p className="mt-1 text-xs font-medium text-amber-700">
            Missing: <span className="font-normal text-slate-700">
              {missing.slice(0, 2).join(", ")}
              {missing.length > 2 ? ` +${missing.length - 2}` : ""}
            </span>
          </p>
        ) : (
          <p className="mt-1 text-xs font-medium text-emerald-700">Facts complete</p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
          <span className="font-medium text-slate-700">{agentName ?? operating.owner}</span>
          {operating.aiStatus !== "working" && <span>{statusValueLabel(operating.handoffStatus)}</span>}
          {operating.slaStatus === "blocked" || operating.slaStatus === "overdue" ? (
            <span className={cn("rounded-md border px-1.5 py-0.5 text-[10px] font-semibold", slaToneClass(operating.slaStatus))}>
              {statusValueLabel(operating.slaStatus)}
            </span>
          ) : null}
          {lead.ownershipState === "human_owned" && (
            <SLACountdown ownershipChangedAt={lead.ownershipChangedAt ?? null} slaMins={callbackSlaMins} />
          )}
        </div>
      </button>

      <button
        type="button"
        onClick={handleRowClick}
        className="flex items-center justify-between gap-3 text-left md:justify-end"
      >
        <span className="text-xs text-slate-500">{lastActivity}</span>
        <ChevronRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500" />
      </button>
    </div>
  );
}

function LeadIdentity({ lead, sourceLabel }: { lead: Lead; sourceLabel: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-sm font-semibold text-slate-950">{lead.name}</p>
      <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
        {lead.phone && (
          <span className="inline-flex items-center gap-1">
            <Phone className="h-3 w-3" />
            {maskPhone(lead.phone)}
          </span>
        )}
        <span>{sourceLabel}</span>
      </div>
    </div>
  );
}

function QueueEmptyState({
  activeTab,
  canCreateLead,
  hasFilters,
  onClearFilters,
  onNewLead,
}: {
  activeTab: IsaQueueTab;
  canCreateLead: boolean;
  hasFilters: boolean;
  onClearFilters: () => void;
  onNewLead: () => void;
}) {
  return (
    <div className="px-4 py-12 text-center">
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
        <Inbox className="h-5 w-5" />
      </div>
      <h3 className="text-sm font-semibold text-slate-950">
        No {tabLabel(activeTab).toLowerCase()} leads
      </h3>
      <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
        {hasFilters
          ? "Clear filters to widen the queue."
          : "New leads and follow-up work will appear here automatically."}
      </p>
      <div className="mt-4 flex justify-center gap-2">
        {hasFilters && (
          <Button variant="outline" size="sm" className="rounded-lg text-xs" onClick={onClearFilters}>
            Clear filters
          </Button>
        )}
        {canCreateLead && !hasFilters && (
          <Button size="sm" className="rounded-lg bg-slate-950 text-xs text-white hover:bg-slate-800" onClick={onNewLead}>
            Add lead
          </Button>
        )}
      </div>
    </div>
  );
}

function operatingDotClass(operating: LeadOperatingState): string {
  switch (operating.tone) {
    case "danger":
      return "bg-rose-500";
    case "warn":
      return "bg-amber-500";
    case "success":
      return "bg-emerald-500";
    case "ai":
    case "info":
      return "bg-blue-500";
    default:
      return "bg-slate-400";
  }
}
