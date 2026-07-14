"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Agent {
  id: string;
  name: string | null;
  email: string | null;
}

interface AssignAgentControlProps {
  leadId: string;
  fullWidth?: boolean;
  primary?: boolean;
  /** Increment to imperatively open the picker from a parent (e.g. summary CTA). */
  openSignal?: number;
  /** When true, render nothing while closed — only the picker when externally opened. */
  hideTrigger?: boolean;
  /** Label for the default trigger button. */
  triggerLabel?: string;
  /** Icon to render in the default trigger button. */
  triggerIcon?: "user-plus" | "users";
  /** Currently-assigned agent id, used to pre-highlight in the picker. */
  currentAgentId?: string | null;
}

export function AssignAgentControl({
  leadId,
  fullWidth,
  primary,
  openSignal,
  hideTrigger,
  triggerLabel,
  triggerIcon = "user-plus",
  currentAgentId,
}: AssignAgentControlProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  // Open the picker whenever the parent bumps `openSignal`.
  useEffect(() => {
    if (typeof openSignal === "number" && openSignal > 0) setOpen(true);
  }, [openSignal]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetch("/api/v2/agents", { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) {
          setError(
            res.status === 401 || res.status === 403
              ? "You don't have permission to assign agents."
              : "Couldn't load agent list.",
          );
          setAgents([]);
          return;
        }
        const data = await res.json().catch(() => ({}));
        const list = Array.isArray(data?.data) ? data.data : [];
        setAgents(list as Agent[]);
        setError(null);
      })
      .catch(() => {
        setError("Couldn't load agent list.");
      })
      .finally(() => setLoading(false));
  }, [open]);

  async function handleAssign(agentId: string) {
    setSaving(true);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ assignedAgentId: agentId }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data?.error?.message ?? data?.error ?? "Failed to assign agent");
        return;
      }
      toast.success("Agent assigned");
      setOpen(false);
      router.refresh();
    } catch {
      toast.error("Failed to assign agent");
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    if (hideTrigger) return null;
    const Icon = triggerIcon === "users" ? Users : UserPlus;
    return (
      <Button
        type="button"
        size="sm"
        variant={primary ? "default" : "outline"}
        className={fullWidth ? "w-full sm:w-auto gap-1.5" : "gap-1.5"}
        onClick={() => setOpen(true)}
      >
        <Icon className="h-3.5 w-3.5" />
        {triggerLabel ?? "Assign Agent"}
      </Button>
    );
  }

  return (
    <div className={fullWidth ? "w-full" : "inline-flex items-center gap-2"}>
      {loading ? (
        <div className="inline-flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading agents…
        </div>
      ) : error ? (
        <div className="text-xs text-red-600">{error}</div>
      ) : agents.length === 0 ? (
        <div className="text-xs text-muted-foreground">No agents available.</div>
      ) : (
        <Select
          defaultValue={currentAgentId ?? undefined}
          onValueChange={handleAssign}
          disabled={saving}
        >
          <SelectTrigger className={fullWidth ? "w-full h-10" : "w-[220px] h-9"}>
            <SelectValue placeholder="Select an agent…" />
          </SelectTrigger>
          <SelectContent>
            {agents.map((a) => {
              const isCurrent = a.id === currentAgentId;
              const label = a.name ?? a.email ?? a.id;
              return (
                <SelectItem key={a.id} value={a.id}>
                  {label}
                  {isCurrent ? " (current)" : ""}
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      )}
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
      >
        Cancel
      </button>
    </div>
  );
}
