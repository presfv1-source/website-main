"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { GlowCard } from "@/components/app/GlowCard";
import { toast } from "sonner";
import {
  UserCheck,
  Bot,
  Users,
  ArrowRightLeft,
  Clock,
  Shield,
  Loader2,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  OWNERSHIP_AI_HANDLING,
  OWNERSHIP_WITH_AGENT,
  OWNERSHIP_UNASSIGNED,
  OWNERSHIP_AI_RESPONDING,
  RETURN_TO_AI_LABEL,
  RETURN_TO_AI_TOAST,
  RETURN_TO_AI_DEMO_TOAST,
} from "@/lib/brokerCopy";

type OwnershipState = "ai_owned" | "human_owned" | "team_queue" | "closed";

interface OwnershipHistoryEntry {
  id: string;
  fromState: string;
  toState: string;
  changedByName: string | null;
  notes: string | null;
  createdAt: string;
}

interface OwnershipControlsProps {
  leadId: string;
  initialOwnershipState: OwnershipState;
  assignedAgentName?: string | null;
  lastMessageDirection?: "inbound" | "outbound" | null;
  lastMessageAt?: string | null;
  demoEnabled: boolean;
  onChanged?: () => void | Promise<void>;
}

const ownershipConfig: Record<OwnershipState, { label: string; icon: typeof Bot; bg: string; text: string; dot: string }> = {
  ai_owned: { label: OWNERSHIP_AI_HANDLING, icon: Bot, bg: "bg-blue-50", text: "text-blue-700", dot: "bg-blue-500" },
  human_owned: { label: OWNERSHIP_WITH_AGENT, icon: UserCheck, bg: "bg-green-50", text: "text-green-700", dot: "bg-green-500" },
  team_queue: { label: OWNERSHIP_UNASSIGNED, icon: Users, bg: "bg-amber-50", text: "text-amber-700", dot: "bg-amber-500" },
  closed: { label: "Closed", icon: Shield, bg: "bg-gray-50", text: "text-gray-700", dot: "bg-gray-500" },
};

function deriveWaitingState(
  ownershipState: OwnershipState,
  lastMessageDirection?: string | null,
  lastMessageAt?: string | null,
): { label: string; color: string } | null {
  if (ownershipState === "closed") return null;

  const elapsed = lastMessageAt ? Date.now() - new Date(lastMessageAt).getTime() : 0;
  const hourMs = 60 * 60 * 1000;

  if (ownershipState === "human_owned") {
    if (lastMessageDirection === "inbound" && elapsed > 2 * hourMs) {
      return { label: "Needs reassignment", color: "text-red-600" };
    }
    return { label: "Waiting on agent", color: "text-amber-600" };
  }

  if (ownershipState === "team_queue") {
    return { label: "Needs reassignment", color: "text-red-600" };
  }

  if (ownershipState === "ai_owned") {
    return { label: OWNERSHIP_AI_RESPONDING, color: "text-blue-600" };
  }

  return null;
}

function formatTimeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function stateLabel(state: string): string {
  const labels: Record<string, string> = {
    ai_owned: OWNERSHIP_AI_HANDLING,
    human_owned: OWNERSHIP_WITH_AGENT,
    team_queue: OWNERSHIP_UNASSIGNED,
    closed: "Closed",
  };
  return labels[state] ?? state;
}

export function OwnershipControls({
  leadId,
  initialOwnershipState,
  assignedAgentName,
  lastMessageDirection,
  lastMessageAt,
  demoEnabled,
  onChanged,
}: OwnershipControlsProps) {
  const router = useRouter();
  const [ownershipState, setOwnershipState] = useState<OwnershipState>(initialOwnershipState);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<OwnershipHistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);

  const config = ownershipConfig[ownershipState];
  const Icon = config.icon;
  const waitingState = deriveWaitingState(ownershipState, lastMessageDirection, lastMessageAt);

  useEffect(() => {
    setOwnershipState(initialOwnershipState);
  }, [initialOwnershipState]);

  async function handleAction(action: "take_over" | "return_to_ai") {
    if (demoEnabled) {
      const newState = action === "take_over" ? "human_owned" : "ai_owned";
      setOwnershipState(newState as OwnershipState);
      toast.success(action === "take_over" ? "Taken over (demo)" : RETURN_TO_AI_DEMO_TOAST);
      await onChanged?.();
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}/ownership`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error ?? "Failed to update ownership");
        return;
      }
      const newState = action === "take_over" ? "human_owned" : "ai_owned";
      setOwnershipState(newState as OwnershipState);
      toast.success(action === "take_over" ? "You've taken over this lead" : RETURN_TO_AI_TOAST);
      await onChanged?.();
      router.refresh();
    } catch {
      toast.error("Failed to update ownership");
    } finally {
      setLoading(false);
    }
  }

  async function loadHistory() {
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }
    if (demoEnabled) {
      setHistoryOpen(true);
      return;
    }
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}/ownership`, { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.data?.history) {
        setHistory(data.data.history);
      }
      setHistoryOpen(true);
    } catch {
      toast.error("Failed to load ownership history");
    } finally {
      setHistoryLoading(false);
    }
  }

  return (
    <GlowCard accent="neutral" hover={false} className="p-5">
      <div className="flex items-center gap-2.5 mb-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50">
          <ArrowRightLeft className="h-4 w-4 text-indigo-500" />
        </div>
        <h2 className="text-base font-semibold">Ownership</h2>
      </div>

      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <div className={cn("flex h-10 w-10 items-center justify-center rounded-xl", config.bg)}>
            <Icon className={cn("h-5 w-5", config.text)} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className={cn("h-2 w-2 rounded-full", config.dot)} />
              <span className="text-sm font-semibold">{config.label}</span>
            </div>
            {assignedAgentName && ownershipState === "human_owned" && (
              <p className="text-xs text-muted-foreground mt-0.5">Assigned to {assignedAgentName}</p>
            )}
            {waitingState && (
              <p className={cn("text-xs font-medium mt-0.5", waitingState.color)}>
                {waitingState.label}
              </p>
            )}
          </div>
        </div>

        <div className="flex gap-2">
          {ownershipState !== "human_owned" && ownershipState !== "closed" && (
            <Button
              size="sm"
              onClick={() => handleAction("take_over")}
              disabled={loading}
              className="flex-1 gap-1.5 rounded-xl bg-[#111] hover:bg-[#2a2a2a] text-white h-9 text-[13px]"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserCheck className="h-3.5 w-3.5" />}
              Take Over
            </Button>
          )}
          {ownershipState === "human_owned" && (
            <Button
              size="sm"
              onClick={() => handleAction("return_to_ai")}
              disabled={loading}
              variant="outline"
              className="flex-1 gap-1.5 rounded-xl border-[#e0e0e0] h-9 text-[13px]"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
              {RETURN_TO_AI_LABEL}
            </Button>
          )}
        </div>

        <button
          onClick={loadHistory}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors w-full"
        >
          <Clock className="h-3 w-3" />
          <span>Ownership History</span>
          {historyLoading ? (
            <Loader2 className="h-3 w-3 animate-spin ml-auto" />
          ) : historyOpen ? (
            <ChevronUp className="h-3 w-3 ml-auto" />
          ) : (
            <ChevronDown className="h-3 w-3 ml-auto" />
          )}
        </button>

        {historyOpen && (
          <div className="space-y-2 border-t border-[#eee] pt-3">
            {history.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-2">No ownership changes yet</p>
            ) : (
              history.map((entry) => (
                <div key={entry.id} className="flex items-start gap-2 text-xs">
                  <div className="h-1.5 w-1.5 rounded-full bg-gray-300 mt-1.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-foreground">
                      <span className="font-medium">{stateLabel(entry.fromState)}</span>
                      {" → "}
                      <span className="font-medium">{stateLabel(entry.toState)}</span>
                    </p>
                    {entry.changedByName && (
                      <p className="text-muted-foreground">by {entry.changedByName}</p>
                    )}
                    {entry.createdAt && (
                      <p className="text-muted-foreground">{formatTimeAgo(entry.createdAt)}</p>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </GlowCard>
  );
}

export function OwnershipBadge({ state }: { state: OwnershipState }) {
  const config = ownershipConfig[state];
  const Icon = config.icon;
  return (
    <div className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border", config.bg, config.text)}>
      <Icon className="h-3 w-3" />
      {config.label}
    </div>
  );
}
