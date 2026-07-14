"use client";

import { useEffect, useState } from "react";

export function RescueNavBadge() {
  const [pendingHighValue, setPendingHighValue] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/v2/rescue?statsOnly=1&minValue=10000", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        const count = json?.data?.totalStale ?? 0;
        if (!cancelled) setPendingHighValue(count);
      } catch {
        // silent
      }
    }
    load();
    const id = setInterval(load, 15_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  if (!pendingHighValue || pendingHighValue <= 0) return null;
  const display = pendingHighValue > 99 ? "99+" : String(pendingHighValue);
  return (
    <span
      className="ml-auto inline-flex items-center justify-center rounded-full bg-amber-500 text-white text-[10px] font-semibold leading-none px-1.5 py-0.5 min-w-[18px] h-[18px]"
      title={`${pendingHighValue} high-value stale lead${pendingHighValue === 1 ? "" : "s"} ($10k+ pipeline)`}
    >
      {display}
    </span>
  );
}
