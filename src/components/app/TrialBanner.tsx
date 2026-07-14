"use client";

import { Clock } from "lucide-react";
import Link from "next/link";

interface TrialBannerProps {
  trialEndDate: string | null;
}

export function TrialBanner({ trialEndDate }: TrialBannerProps) {
  if (!trialEndDate) return null;

  const endDate = new Date(trialEndDate);
  const now = new Date();
  const diffMs = endDate.getTime() - now.getTime();
  const daysRemaining = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));

  if (daysRemaining <= 0) return null;

  return (
    <div className="flex items-center justify-center gap-2 bg-blue-50 border-b border-blue-100 px-4 py-2 text-sm font-sans">
      <Clock className="h-3.5 w-3.5 text-blue-600 shrink-0" />
      <span className="text-blue-800">
        Free trial: <strong>{daysRemaining} day{daysRemaining !== 1 ? "s" : ""} remaining</strong>
      </span>
      <Link
        href="/app/billing"
        className="text-blue-600 hover:text-blue-800 underline underline-offset-2 transition-colors ml-1"
      >
        View billing
      </Link>
    </div>
  );
}
