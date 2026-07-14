"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowRightLeft, Clock, Moon, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

interface EscalationPolicySectionProps {
  initialTarget?: string | null;
  initialMinutes?: number | null;
  initialNextAgentEnabled?: boolean;
  initialBusinessHoursOnly?: boolean;
}

function formatPhoneHint(target: string) {
  const digits = target.replace(/\D/g, "");
  if (digits.length === 10) return `Will save as +1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `Will save as +${digits}`;
  if (target.trim().startsWith("+")) return "Using E.164 phone format";
  return "Use a real mobile number, for example +14095551234";
}

export function EscalationPolicySection({
  initialTarget = "",
  initialMinutes = 30,
  initialNextAgentEnabled = false,
  initialBusinessHoursOnly = false,
}: EscalationPolicySectionProps) {
  const [target, setTarget] = useState(initialTarget ?? "");
  const [minutes, setMinutes] = useState(String(initialMinutes ?? 30));
  const [nextAgentEnabled, setNextAgentEnabled] = useState(initialNextAgentEnabled ?? false);
  const [businessHoursOnly, setBusinessHoursOnly] = useState(initialBusinessHoursOnly ?? false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadEscalationPolicy() {
      try {
        const res = await fetch("/api/settings/escalation", { credentials: "include" });
        if (res.status === 403) {
          if (!cancelled) setForbidden(true);
          return;
        }
        const data = await res.json();
        if (!cancelled && data.success) {
          setTarget(data.data?.escalationTarget ?? "");
          setMinutes(String(data.data?.escalationMinutes ?? 30));
          setNextAgentEnabled(data.data?.escalationNextAgentEnabled ?? false);
          setBusinessHoursOnly(data.data?.escalationBusinessHoursOnly ?? false);
        }
      } catch {
        if (!cancelled) toast.error("Could not load escalation policy");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadEscalationPolicy();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const escalationMinutes = Number(minutes);
      const res = await fetch("/api/settings/escalation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          escalationTarget: target,
          escalationMinutes,
          escalationNextAgentEnabled: nextAgentEnabled,
          escalationBusinessHoursOnly: businessHoursOnly,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message ?? "Failed to save escalation policy");
      }
      toast.success("Escalation policy saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save escalation policy");
    } finally {
      setSaving(false);
    }
  }, [minutes, target, nextAgentEnabled, businessHoursOnly]);

  if (forbidden) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 text-amber-600" />
          <div>
            <h3 className="text-lg font-semibold text-[#111]">Escalation Policy</h3>
            <p className="mt-1 text-sm text-amber-800">
              Escalation rules require the Pro plan. Upgrade before relying on automatic owner
              escalation in production.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#e8e8e8] bg-white p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-xl">
          <h3 className="text-lg font-semibold text-[#111]">Escalation Policy</h3>
          <p className="mt-1 text-sm text-[#888]">
            If an assigned lead sits too long without human follow-up, LeadHandler alerts this
            number so the owner or manager can rescue it.
          </p>
        </div>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_180px]">
        <div>
          <Label htmlFor="escalation-target" className="text-sm font-medium text-[#555]">
            Escalation mobile number
          </Label>
          <div className="mt-2 flex items-center rounded-lg border border-[#ddd] bg-white px-3 focus-within:ring-2 focus-within:ring-red-100">
            <Smartphone className="h-4 w-4 text-[#aaa]" />
            <input
              id="escalation-target"
              type="tel"
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              placeholder="+14095551234"
              className="h-10 flex-1 bg-transparent px-3 text-sm outline-none"
              disabled={loading || saving}
            />
          </div>
          <p className="mt-1.5 text-xs text-[#999]">{formatPhoneHint(target)}</p>
        </div>

        <div>
          <Label htmlFor="escalation-minutes" className="text-sm font-medium text-[#555]">
            Escalate after
          </Label>
          <div className="mt-2 flex items-center rounded-lg border border-[#ddd] bg-white px-3 focus-within:ring-2 focus-within:ring-red-100">
            <Clock className="h-4 w-4 text-[#aaa]" />
            <input
              id="escalation-minutes"
              type="number"
              min={5}
              max={1440}
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              className="h-10 w-full bg-transparent px-3 text-sm outline-none"
              disabled={loading || saving}
            />
            <span className="text-xs text-[#999]">min</span>
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-[#f1f1f1] bg-[#fafafa] p-3">
          <div className="flex items-center gap-3">
            <Switch
              id="escalation-next-agent"
              checked={nextAgentEnabled}
              onCheckedChange={setNextAgentEnabled}
              disabled={loading || saving}
            />
            <Label htmlFor="escalation-next-agent" className="text-sm font-medium text-[#555]">
              <span className="flex items-center gap-1.5">
                <ArrowRightLeft className="h-3.5 w-3.5 text-[#aaa]" />
                Escalate to next agent
              </span>
            </Label>
          </div>
          <p className="mt-1 text-xs text-[#999] pl-10">
            When enabled, overdue tasks are reassigned to the next active agent before the owner is
            alerted.
          </p>
        </div>

        <div className="rounded-lg border border-[#f1f1f1] bg-[#fafafa] p-3">
          <div className="flex items-center gap-3">
            <Switch
              id="escalation-bho"
              checked={businessHoursOnly}
              onCheckedChange={setBusinessHoursOnly}
              disabled={loading || saving}
            />
            <Label htmlFor="escalation-bho" className="text-sm font-medium text-[#555]">
              <span className="flex items-center gap-1.5">
                <Moon className="h-3.5 w-3.5 text-[#aaa]" />
                Only escalate during business hours
              </span>
            </Label>
          </div>
          <p className="mt-1 text-xs text-[#999] pl-10">
            When enabled, escalation alerts are held until the next business day so no one gets
            woken up at 4 AM.
          </p>
        </div>
      </div>

      <div className="mt-5 flex flex-col gap-3 border-t border-[#f0f0f0] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-[#888]">
          Recommended launch setting: 15 minutes during business hours until the team proves their
          response rhythm.
        </p>
        <Button
          size="sm"
          className="rounded-lg bg-[#111] px-4 text-white hover:bg-[#222]"
          disabled={loading || saving}
          onClick={save}
        >
          {saving ? "Saving..." : "Save escalation policy"}
        </Button>
      </div>
    </div>
  );
}
