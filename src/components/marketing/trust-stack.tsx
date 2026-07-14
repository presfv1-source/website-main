"use client";

import { Zap, Phone, ClipboardCheck, ArrowRightLeft, Eye, RefreshCw } from "lucide-react";

const CAPABILITIES = [
  { icon: Zap, label: "Speed-to-lead coverage" },
  { icon: Phone, label: "Voice + text intake" },
  { icon: ClipboardCheck, label: "Qualification workflows" },
  { icon: ArrowRightLeft, label: "Configurable routing" },
  { icon: RefreshCw, label: "Follow-up continuity" },
  { icon: Eye, label: "Brokerage oversight" },
];

export function TrustStack() {
  return (
    <section className="bg-white py-8 sm:py-10 px-4 sm:px-8 border-t border-slate-100">
      <div className="mx-auto max-w-[1100px] flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
        {CAPABILITIES.map((cap) => (
          <div
            key={cap.label}
            className="flex items-center gap-2.5"
          >
            <cap.icon className="h-4 w-4 text-blue-500" strokeWidth={1.8} />
            <span className="text-[13px] text-slate-500 font-medium whitespace-nowrap">{cap.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
