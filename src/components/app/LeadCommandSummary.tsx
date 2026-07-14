"use client";

/**
 * LeadCommandSummary — the hero card at the top of the Lead Drawer overview.
 *
 * Replaces the previous "Next Best Action" card. Shows, in plain language:
 *   - Who owns the lead right now
 *   - What just happened / what's pending
 *   - The single most useful action a broker can take
 *
 * No internal jargon (NBA, gate, payload, etc.) — strictly broker copy.
 */

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  TONE_BG,
  TONE_BORDER,
  TONE_ICON_BG,
  type CommandSummary,
} from "@/lib/ui/labels";
import type { LeadCanonicalState } from "@/lib/leads/canonical-state";
import {
  Sparkles,
  User,
  Clock,
  AlertTriangle,
  CheckCircle2,
  MoreHorizontal,
} from "lucide-react";
import type { ReactNode } from "react";

interface OverflowAction {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  disabled?: boolean;
}

interface LeadCommandSummaryProps {
  summary: CommandSummary;
  canonicalState: LeadCanonicalState | null;
  onPrimary?: () => void;
  /** Optional secondary action. */
  secondary?: { label: string; onClick: () => void };
  /**
   * Optional tertiary action — used to surface "Change agent" / reassignment
   * directly in the hero card so a broker can hand a lead off without
   * scrolling to the Actions panel below.
   */
  tertiary?: { label: string; onClick: () => void };
  /**
   * Optional overflow menu items rendered behind a kebab. Used by the
   * full-page detail screen to collapse Actions-card buttons that
   * duplicate the hero CTAs on small screens (Task #191).
   */
  overflowActions?: OverflowAction[];
  /**
   * Mobile-only slot rendered inside the hero card. Used by the
   * full-page detail screen to mount the inline AssignAgentControl
   * picker outside the (hidden-on-mobile) Actions panel so the hero's
   * assign CTA still has a visible picker on small screens (Task #191).
   */
  mobileExtras?: ReactNode;
}

function iconFor(tone: CommandSummary["tone"]) {
  switch (tone) {
    case "ai":
      return <Sparkles className="h-4 w-4" />;
    case "success":
      return <CheckCircle2 className="h-4 w-4" />;
    case "warn":
      return <Clock className="h-4 w-4" />;
    case "danger":
      return <AlertTriangle className="h-4 w-4" />;
    default:
      return <User className="h-4 w-4" />;
  }
}

export function LeadCommandSummary({
  summary,
  canonicalState: _canonicalState,
  onPrimary,
  secondary,
  tertiary,
  overflowActions,
  mobileExtras,
}: LeadCommandSummaryProps) {
  void _canonicalState;
  return (
    <section
      className={cn(
        "rounded-2xl border p-4 sm:p-5",
        TONE_BG[summary.tone],
        TONE_BORDER[summary.tone],
      )}
    >
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-xl shrink-0",
            TONE_ICON_BG[summary.tone],
          )}
        >
          {iconFor(summary.tone)}
        </div>
        <div className="min-w-0 flex-1">
          {/* Status pill removed from this card per Task #181 — the
              drawer header now owns the single status pill so it is
              never duplicated on the Overview. `canonicalState` is
              still accepted in props for downstream callers. */}
          <div className="mb-1">
            <h3 className="text-[15px] font-semibold text-slate-900 leading-tight">
              {summary.headline}
            </h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed mb-3">
            {summary.description}
          </p>

          {/* "Owner: Agent" line removed per Task #181 — it duplicated the
              Snapshot grid's Agent row and added a third restatement of
              ownership alongside the status pill and the agent assignment
              card. */}

          <div className="flex items-center gap-2 flex-wrap">
            {summary.ctaKey !== "none" && onPrimary && (
              <Button
                size="sm"
                onClick={onPrimary}
                className="h-8 text-xs rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
              >
                {summary.ctaLabel}
              </Button>
            )}
            {secondary && (
              <Button
                size="sm"
                variant="outline"
                onClick={secondary.onClick}
                className="h-8 text-xs rounded-lg"
              >
                {secondary.label}
              </Button>
            )}
            {tertiary && (
              <Button
                size="sm"
                variant="outline"
                onClick={tertiary.onClick}
                className="h-8 text-xs rounded-lg"
              >
                {tertiary.label}
              </Button>
            )}
            {overflowActions && overflowActions.length > 0 && (
              // Mobile-only kebab — desktop renders the same actions in the
              // full-width Actions panel below, so we hide this on sm+ to
              // avoid duplicating CTAs (Task #191).
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 w-8 p-0 rounded-lg sm:hidden"
                    aria-label="More actions"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[200px]">
                  {overflowActions.map((action) => (
                    <DropdownMenuItem
                      key={action.label}
                      onClick={action.onClick}
                      disabled={action.disabled}
                    >
                      {action.icon}
                      {action.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          {mobileExtras ? <div className="mt-3">{mobileExtras}</div> : null}
        </div>
      </div>
    </section>
  );
}
