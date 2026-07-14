"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, X } from "lucide-react";
import { toast } from "sonner";

interface DemoModeBannerProps {
  demoEnabled: boolean;
}

/**
 * Sticky banner shown across the app whenever demo mode is on.
 * Includes an "Exit Demo" button so owners can switch back to real data
 * with one click.
 */
export function DemoModeBanner({ demoEnabled }: DemoModeBannerProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (!demoEnabled) return null;

  async function exitDemo() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/demo/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        toast.success("Demo mode off — showing real data");
        router.refresh();
      } else {
        toast.error("Could not exit demo mode");
      }
    } catch {
      toast.error("Could not exit demo mode");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="status"
      aria-label="Demo mode active"
      className="sticky top-14 z-20 flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 sm:px-6 py-2 text-amber-900 shadow-sm"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <FlaskConical className="h-4 w-4 shrink-0 text-amber-600" aria-hidden />
        <p className="text-sm font-medium truncate">
          <span className="font-semibold">Demo mode is on.</span>{" "}
          <span className="text-amber-800/80">
            Everything you see — leads, messages, calls — is sample data, not your real brokerage.
          </span>
        </p>
      </div>
      <button
        type="button"
        onClick={exitDemo}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 shadow-sm hover:bg-amber-100 disabled:opacity-60 transition-colors shrink-0"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
        {busy ? "Exiting…" : "Exit demo"}
      </button>
    </div>
  );
}
