"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LeadStatusPill } from "@/components/app/LeadStatusPill";
import type { LeadStatus } from "@/lib/types";
import { toast } from "sonner";
import { STATUS_SELECT_OPTIONS, statusDotClass, labelForStatus } from "@/lib/ui/labels";
import { Loader2 } from "lucide-react";

interface LeadStatusSelectProps {
  leadId: string;
  status: LeadStatus;
  demoEnabled: boolean;
}

export function LeadStatusSelect({ leadId, status, demoEnabled }: LeadStatusSelectProps) {
  const router = useRouter();
  const [localStatus, setLocalStatus] = useState<LeadStatus>(status);
  const [updating, setUpdating] = useState(false);
  const displayStatus = demoEnabled ? localStatus : status;

  async function handleChange(value: LeadStatus) {
    if (demoEnabled) {
      setLocalStatus(value);
      toast.success("Updated (demo)");
      return;
    }
    setUpdating(true);
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: value }),
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error?.message ?? "Failed to update status");
        return;
      }
      toast.success("Status updated");
      router.refresh();
    } catch {
      toast.error("Failed to update status");
    } finally {
      setUpdating(false);
    }
  }

  if (updating) {
    return (
      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-gray-50 border border-[#e8e8e8]">
        <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
        <LeadStatusPill status={displayStatus} />
      </div>
    );
  }

  return (
    <Select
      value={displayStatus}
      onValueChange={(v) => handleChange(v as LeadStatus)}
      disabled={updating}
    >
      <SelectTrigger className="w-[180px] font-sans h-9 rounded-full border-[#e0e0e0] transition-colors duration-200">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${statusDotClass(displayStatus)}`} />
          <SelectValue placeholder="Status" />
        </div>
      </SelectTrigger>
      <SelectContent className="rounded-xl">
        {/* Legacy statuses (e.g. `appointment`, `closed`) that are no longer
            offered for manual selection still need a visible row when the
            lead currently holds one — otherwise the trigger renders blank. */}
        {!STATUS_SELECT_OPTIONS.some((o) => o.value === displayStatus) && (
          <SelectItem value={displayStatus} disabled className="rounded-lg">
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${statusDotClass(displayStatus)}`} />
              <span>{labelForStatus(displayStatus)}</span>
            </div>
          </SelectItem>
        )}
        {STATUS_SELECT_OPTIONS.map((opt) => (
          <SelectItem key={opt.value} value={opt.value} className="rounded-lg">
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${statusDotClass(opt.value)}`} />
              <span>{opt.label}</span>
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
