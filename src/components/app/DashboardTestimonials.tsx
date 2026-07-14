"use client";

import { cn } from "@/lib/utils";

const PROOF_CARDS = [
  {
    stat: "<60s",
    label: "average first response, day or night",
    source: "Platform capability",
  },
  {
    stat: "24/7",
    label: "AI qualification — no missed after-hours leads",
    source: "Automated pipeline",
  },
  {
    stat: "0",
    label: "manual steps to qualify, score, and route",
    source: "Built-in engine",
  },
] as const;

export function DashboardTestimonials({ className }: { className?: string }) {
  return (
    <div
      className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3", className)}
      aria-label="Platform metrics"
    >
      {PROOF_CARDS.map((card) => (
        <article
          key={card.stat}
          className={cn(
            "rounded-xl border border-border bg-card p-5 text-center shadow-sm",
            "transition-[transform,box-shadow] duration-200 ease-out",
            "hover:-translate-y-0.5 hover:shadow-md"
          )}
        >
          <p className="text-3xl font-bold text-blue-600 mb-1">{card.stat}</p>
          <p className="font-medium text-foreground text-sm">{card.label}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            — {card.source}
          </p>
        </article>
      ))}
    </div>
  );
}
