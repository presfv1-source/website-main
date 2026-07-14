"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

/**
 * Task #201 — Reschedule dialog.
 *
 * Lets a broker / agent pick a new commitment deadline and posts it to
 * `POST /api/agent-tasks/:id/reschedule`. The dialog can be opened with
 * either a known `taskId` (drawer flow, where the active task is already
 * loaded) or just a `leadId` (full-page Lead Detail flow); in the
 * lead-only case it resolves the active commitment task itself via
 * `GET /api/agent-tasks/lead/:leadId`.
 */
export function RescheduleDialog({
  open,
  onOpenChange,
  taskId: taskIdProp,
  leadId,
  currentDeadline,
  onRescheduled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  taskId?: string | null;
  leadId?: string | null;
  currentDeadline?: string | Date | null;
  onRescheduled?: () => void;
}) {
  const [taskId, setTaskId] = useState<string | null>(taskIdProp ?? null);
  const [resolvedDeadline, setResolvedDeadline] = useState<string | null>(
    currentDeadline
      ? new Date(currentDeadline).toISOString()
      : null,
  );
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [value, setValue] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  // Resolve the active task when only a leadId was provided.
  useEffect(() => {
    if (!open) return;
    if (taskIdProp) {
      setTaskId(taskIdProp);
      if (currentDeadline) {
        setResolvedDeadline(new Date(currentDeadline).toISOString());
      }
      return;
    }
    if (!leadId) return;
    let canceled = false;
    setResolving(true);
    setResolveError(null);
    fetch(`/api/agent-tasks/lead/${leadId}`, { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        if (canceled) return;
        const list = Array.isArray(data?.data) ? data.data : [];
        const active = list.find(
          (t: { status: string }) => t.status === "pending" || t.status === "overdue",
        );
        if (!active) {
          setResolveError("No active commitment task to reschedule.");
          return;
        }
        setTaskId(active.id);
        setResolvedDeadline(active.deadline ?? null);
      })
      .catch(() => {
        if (!canceled) setResolveError("Couldn't load the active task.");
      })
      .finally(() => {
        if (!canceled) setResolving(false);
      });
    return () => {
      canceled = true;
    };
  }, [open, taskIdProp, leadId, currentDeadline]);

  // Pre-fill the picker with a sensible default: the existing deadline
  // if it's still in the future, otherwise "now + 1 hour".
  useEffect(() => {
    if (!open) return;
    const base = resolvedDeadline ? new Date(resolvedDeadline) : null;
    const fallback = new Date(Date.now() + 60 * 60 * 1000);
    const seed =
      base && base.getTime() > Date.now() ? base : fallback;
    setValue(toLocalInputValue(seed));
  }, [open, resolvedDeadline]);

  const minValue = useMemo(() => toLocalInputValue(new Date()), [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSubmit() {
    if (!taskId) return;
    if (!value) {
      toast.error("Pick a date and time");
      return;
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      toast.error("Invalid date / time");
      return;
    }
    if (parsed.getTime() < Date.now() - 60_000) {
      toast.error("Pick a time in the future");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/agent-tasks/${taskId}/reschedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ deadline: parsed.toISOString() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error ?? "Couldn't reschedule");
        return;
      }
      toast.success("Commitment rescheduled");
      onRescheduled?.();
      onOpenChange(false);
    } catch {
      toast.error("Couldn't reschedule");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reschedule commitment</DialogTitle>
          <DialogDescription>
            Pick a new time for the next step. The active task&apos;s deadline will move
            and the timeline will record the change.
          </DialogDescription>
        </DialogHeader>

        {resolving ? (
          <p className="text-sm text-muted-foreground py-4">Loading active task…</p>
        ) : resolveError ? (
          <p className="text-sm text-red-600 py-4">{resolveError}</p>
        ) : (
          <div className="space-y-3 py-2">
            {resolvedDeadline && (
              <p className="text-xs text-muted-foreground">
                Current deadline:{" "}
                <span className="font-medium text-foreground">
                  {new Date(resolvedDeadline).toLocaleString()}
                </span>
              </p>
            )}
            <label className="block text-sm font-medium">
              New deadline
              <input
                type="datetime-local"
                value={value}
                min={minValue}
                onChange={(e) => setValue(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={submitting || resolving || !taskId || !!resolveError}
          >
            {submitting ? "Saving…" : "Save new time"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Format a Date for an <input type="datetime-local"> in the local zone. */
function toLocalInputValue(d: Date): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
