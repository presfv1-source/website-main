"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { A2P_BANNER_TEXT } from "@/lib/brokerCopy";

interface A2PBannerProps {
  className?: string;
  approved?: boolean;
  userId?: string | null;
}

const DISMISS_KEY_BASE = "lh.a2pBanner.dismissed";
function dismissKey(userId?: string | null): string {
  return userId ? `${DISMISS_KEY_BASE}:${userId}` : DISMISS_KEY_BASE;
}

/**
 * Slim amber notice for owners while SMS campaign awaits carrier approval.
 * - Auto-hides when `approved` is true.
 * - Per-user dismissible (localStorage).
 */
export function A2PBanner({ className, approved = false, userId = null }: A2PBannerProps) {
  const [dismissed, setDismissed] = useState<boolean>(false);
  const [hydrated, setHydrated] = useState(false);
  const key = dismissKey(userId);

  useEffect(() => {
    try {
      const v = window.localStorage.getItem(key);
      setDismissed(v === "1");
    } catch {
      // ignore
    }
    setHydrated(true);
  }, [key]);

  useEffect(() => {
    if (approved && hydrated) {
      try { window.localStorage.removeItem(key); } catch { /* ignore */ }
    }
  }, [approved, hydrated, key]);

  function handleDismiss() {
    setDismissed(true);
    try { window.localStorage.setItem(key, "1"); } catch { /* ignore */ }
  }

  if (!hydrated) return null;
  if (approved) return null;
  if (dismissed) return null;

  return (
    <div
      className={cn(
        "bg-amber-50 border-b border-amber-200 text-amber-800 text-[11px] py-1.5 font-medium shrink-0 font-sans px-4 flex items-center justify-center gap-2",
        className
      )}
      role="status"
      aria-label="SMS campaign approval pending"
    >
      <AlertTriangle className="h-3 w-3 flex-shrink-0" aria-hidden />
      <span>
        {A2P_BANNER_TEXT}
      </span>
      <button
        type="button"
        onClick={handleDismiss}
        className="ml-2 inline-flex items-center justify-center rounded-md p-0.5 text-amber-600 hover:bg-amber-100 hover:text-amber-800 transition-colors"
        aria-label="Dismiss banner"
      >
        <X className="h-3 w-3" aria-hidden />
      </button>
    </div>
  );
}
