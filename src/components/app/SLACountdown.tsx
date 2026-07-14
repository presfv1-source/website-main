"use client";

import { useEffect, useState } from "react";
import { formatDurationShort } from "@/lib/ui/relative-time";

interface Props {
  ownershipChangedAt?: string | Date | null;
  slaMins?: number;
  className?: string;
}

/**
 * SLA countdown for "Waiting for Agent" leads.
 *
 * Shows a coarse, broker-readable badge — "12m left", "2h left", or
 * "Overdue · 4d" once breached. We deliberately never render raw minutes
 * for long-overdue leads: the prior implementation produced "5797m
 * overdue" which is unreadable.
 *
 * Defaults slaMins to 30 (DEFAULT_BROKERAGE_POLICY.callbackSlaMins) when
 * not supplied. Renders nothing if no ownershipChangedAt is present.
 */
export function SLACountdown({ ownershipChangedAt, slaMins = 30, className }: Props) {
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  if (!ownershipChangedAt) return null;
  const startMs = typeof ownershipChangedAt === "string"
    ? new Date(ownershipChangedAt).getTime()
    : ownershipChangedAt.getTime();
  if (!Number.isFinite(startMs)) return null;

  const elapsedMs = now - startMs;
  const slaMs = slaMins * 60_000;
  const remainingMs = slaMs - elapsedMs;

  if (remainingMs >= 0) {
    return (
      <span
        className={
          className ??
          "inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
        }
        title={`Agent SLA: ${slaMins}min from handoff`}
      >
        {formatDurationShort(remainingMs)} left
      </span>
    );
  }

  const overdueMs = -remainingMs;
  const HOUR = 60 * 60_000;
  const DAY = 24 * HOUR;
  const suffix =
    overdueMs < HOUR
      ? ""
      : overdueMs < DAY
        ? ` · ${Math.floor(overdueMs / HOUR)}h`
        : ` · ${Math.floor(overdueMs / DAY)}d`;
  return (
    <span
      className={
        className ??
        "inline-flex items-center rounded-full bg-red-50 border border-red-200 px-1.5 py-0.5 text-[10px] font-semibold text-red-700"
      }
      title={`Agent SLA breached`}
    >
      Overdue{suffix}
    </span>
  );
}
