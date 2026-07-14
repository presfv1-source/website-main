"use client";

/**
 * StatusPill — unified, broker-friendly pill component.
 *
 * The single component apps surfaces should reach for when rendering a lead's
 * state, ownership, or risk. It defers to the centralized label / tone maps
 * in `src/lib/ui/labels.ts` so copy stays consistent.
 *
 * The legacy `StatusBadge` (src/components/app/Badge.tsx) is still used in
 * many places; it remains exported and continues to work, but new surfaces
 * should prefer `StatusPill` (or one of the convenience variants below).
 */

import { cn } from "@/lib/utils";
import {
  TONE_BG,
  TONE_BORDER,
  TONE_TEXT,
  TONE_DOT,
  type Tone,
  labelForCanonical,
  toneForCanonical,
  labelForStatus,
  toneForStatus,
  RISK_LABEL,
  RISK_TONE,
  OWNERSHIP_LABEL,
  OWNERSHIP_SHORT,
  OWNERSHIP_TONE,
  type OwnershipState,
} from "@/lib/ui/labels";
import type { LeadCanonicalState } from "@/lib/leads/canonical-state";
import type { LeadStatus } from "@/lib/types";
import type { RiskLevel } from "@/lib/nba/engine";

type Size = "xs" | "sm" | "md";

const sizeClasses: Record<Size, string> = {
  xs: "px-1.5 py-0.5 text-[10px]",
  sm: "px-2 py-0.5 text-[11px]",
  md: "px-2.5 py-1 text-xs",
};

interface StatusPillProps {
  tone?: Tone;
  size?: Size;
  withDot?: boolean;
  icon?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
  title?: string;
}

export function StatusPill({
  tone = "neutral",
  size = "sm",
  withDot = false,
  icon,
  className,
  children,
  title,
}: StatusPillProps) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border font-medium font-sans whitespace-nowrap",
        sizeClasses[size],
        TONE_BG[tone],
        TONE_BORDER[tone],
        TONE_TEXT[tone],
        className,
      )}
    >
      {withDot && (
        <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", TONE_DOT[tone])} />
      )}
      {icon}
      {children}
    </span>
  );
}

/* ---------- Convenience: render straight from a model value ---------- */

export function CanonicalPill({
  state,
  size = "sm",
  withDot = true,
  className,
}: {
  state: LeadCanonicalState | null | undefined;
  size?: Size;
  withDot?: boolean;
  className?: string;
}) {
  if (!state) return null;
  return (
    <StatusPill
      tone={toneForCanonical(state)}
      size={size}
      withDot={withDot}
      className={className}
    >
      {labelForCanonical(state)}
    </StatusPill>
  );
}

export function LegacyStatusPill({
  status,
  size = "sm",
  className,
}: {
  status: LeadStatus | string | null | undefined;
  size?: Size;
  className?: string;
}) {
  if (!status) return null;
  return (
    <StatusPill tone={toneForStatus(status)} size={size} className={className}>
      {labelForStatus(status)}
    </StatusPill>
  );
}

export function RiskPill({
  level,
  size = "sm",
  className,
}: {
  level: RiskLevel | null | undefined;
  size?: Size;
  className?: string;
}) {
  if (!level) return null;
  return (
    <StatusPill tone={RISK_TONE[level]} size={size} withDot className={className}>
      {RISK_LABEL[level]}
    </StatusPill>
  );
}

export function OwnershipPill({
  state,
  size = "sm",
  short = false,
  className,
}: {
  state: OwnershipState | null | undefined;
  size?: Size;
  short?: boolean;
  className?: string;
}) {
  if (!state) return null;
  return (
    <StatusPill tone={OWNERSHIP_TONE[state]} size={size} className={className}>
      {short ? OWNERSHIP_SHORT[state] : OWNERSHIP_LABEL[state]}
    </StatusPill>
  );
}
