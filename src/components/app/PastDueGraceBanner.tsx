"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  graceEndsAt: string;
  className?: string;
}

export function PastDueGraceBanner({ graceEndsAt, className }: Props) {
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState(false);
  // Dismissible-but-persistent: owners can hide it on the current view, but it
  // re-appears on every navigation until they actually resolve billing.
  useEffect(() => {
    setDismissed(false);
  }, [graceEndsAt, pathname]);

  if (dismissed) return null;

  const ends = new Date(graceEndsAt);
  const daysLeft = Math.max(0, Math.ceil((ends.getTime() - Date.now()) / (24 * 60 * 60 * 1000)));

  return (
    <div
      className={cn(
        "bg-amber-50 border-b border-amber-200 text-amber-900 text-xs py-2 px-4 shrink-0 font-sans flex items-center justify-center gap-3",
        className,
      )}
      role="alert"
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="text-center">
        Your last payment didn&apos;t go through. You have {daysLeft} day{daysLeft === 1 ? "" : "s"} to update your payment method before access is paused.{" "}
        <Link href="/app/billing" className="font-semibold underline hover:no-underline">
          Update payment method
        </Link>
      </span>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="ml-2 text-amber-700 hover:text-amber-900 text-[11px] underline"
        aria-label="Dismiss for now"
      >
        Dismiss
      </button>
    </div>
  );
}
