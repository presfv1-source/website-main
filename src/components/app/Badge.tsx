"use client";

import { cn } from "@/lib/utils";
import { describeCanonicalState, type LeadCanonicalState } from "@/lib/leads/canonical-state";
import { labelForStatus, statusBadgeClass } from "@/lib/ui/labels";
import type { LeadStatus } from "@/lib/types";

export type StatusBadgeVariant =
  | "hot"
  | "warm"
  | "new"
  | "contacted"
  | "qualified"
  | "assigned"
  | "needs_action"
  | "converted"
  | "dead"
  | "appointment"
  | "closed"
  | "lost"
  | "handed_off"
  | "qualifying"
  | "human_review"
  | "do_not_contact"
  | "committed"
  | "awaiting_commitment"
  | "committed_unassigned"
  | "committed_assigned"
  | "ai_contacting"
  | "agent_working"
  | "stale"
  | "opted_out";

const variantStyles: Record<StatusBadgeVariant, string> = {
  hot: "bg-red-50 text-red-600 border border-red-100",
  warm: "bg-orange-50 text-orange-600 border border-orange-100",
  new: "bg-blue-50 text-blue-700 border border-blue-100",
  contacted: "bg-yellow-50 text-yellow-700 border border-yellow-100",
  qualifying: "bg-orange-50 text-orange-700 border border-orange-100",
  qualified: "bg-green-50 text-green-700 border border-green-100",
  assigned: "bg-purple-50 text-purple-700 border border-purple-100",
  needs_action: "bg-amber-50 text-amber-700 border border-amber-200",
  human_review: "bg-amber-50 text-amber-700 border border-amber-200",
  converted: "bg-teal-50 text-teal-700 border border-teal-100",
  dead: "bg-gray-100 text-gray-600 border border-gray-200",
  appointment: "bg-violet-50 text-violet-600 border border-violet-100",
  closed: "bg-gray-100 text-gray-600 border border-gray-200",
  lost: "bg-slate-100 text-slate-500 border border-slate-200",
  handed_off: "bg-indigo-50 text-indigo-700 border border-indigo-100",
  do_not_contact: "bg-red-100 text-red-800 border border-red-200",
  committed: "bg-blue-50 text-blue-700 border border-blue-200",
  awaiting_commitment: "bg-amber-50 text-amber-700 border border-amber-200",
  committed_unassigned: "bg-orange-50 text-orange-700 border border-orange-200",
  committed_assigned: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  ai_contacting: "bg-sky-50 text-sky-700 border border-sky-100",
  agent_working: "bg-indigo-50 text-indigo-700 border border-indigo-100",
  stale: "bg-gray-50 text-gray-500 border border-gray-200",
  opted_out: "bg-red-100 text-red-800 border border-red-200",
};

const toneStyles: Record<string, string> = {
  neutral: "bg-gray-50 text-gray-600 border border-gray-200",
  info: "bg-sky-50 text-sky-700 border border-sky-100",
  warn: "bg-amber-50 text-amber-700 border border-amber-200",
  success: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  danger: "bg-red-50 text-red-700 border border-red-200",
  ai: "bg-blue-50 text-blue-700 border border-blue-200",
};

interface BadgeProps {
  variant: StatusBadgeVariant;
  children: React.ReactNode;
  className?: string;
}

export function StatusBadge({ variant, children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium font-sans",
        variantStyles[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

/** Badge that renders directly from a LeadCanonicalState value. */
export function CanonicalStateBadge({
  state,
  className,
}: {
  state: LeadCanonicalState;
  className?: string;
}) {
  const { label, tone } = describeCanonicalState(state);
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium font-sans",
        toneStyles[tone],
        className
      )}
    >
      {label}
    </span>
  );
}

/**
 * Canonical lead-status badge — renders the broker-facing label AND tone
 * for a legacy `status` value straight from `lib/ui/labels.ts`, so every
 * surface (leads list, drawer, agent dashboard, detail page) shows the
 * same word in the same color for the same state. Prefer this over
 * StatusBadge + a local label map for anything lead-status shaped.
 */
export function LeadStatusBadge({
  status,
  className,
}: {
  status: LeadStatus | string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium font-sans",
        statusBadgeClass(status),
        className
      )}
    >
      {labelForStatus(status)}
    </span>
  );
}

/** Alias for StatusBadge — usage: <Badge variant="hot">Hot</Badge> */
export const Badge = StatusBadge;
