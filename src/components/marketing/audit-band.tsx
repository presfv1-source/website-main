"use client";

import Link from "next/link";
import { Search, ArrowRight } from "lucide-react";
import { track } from "@/lib/analytics";

export function AuditBand() {
  return (
    <section className="px-4 sm:px-8 py-16 bg-white">
      <div className="mx-auto max-w-[1100px] rounded-2xl border border-slate-200 bg-slate-50 p-8 sm:p-10 flex flex-col sm:flex-row items-center justify-between gap-6">
        <div className="flex items-start gap-4">
          <div className="hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600">
            <Search className="h-5 w-5 text-white" strokeWidth={1.8} />
          </div>
          <div>
            <h3 className="text-[18px] font-semibold text-slate-900">
              Not ready for a demo? Get a free Lead Response Audit.
            </h3>
            <p className="text-[14px] text-slate-500 mt-1 max-w-xl leading-[1.6]">
              We&apos;ll mystery-shop your funnel and show you exactly how fast your brokerage answers a
              new lead today — no cost, no obligation.
            </p>
          </div>
        </div>
        <Link
          href="/audit"
          onClick={() => track("cta_click", { cta: "audit_band" })}
          className="inline-flex items-center gap-1.5 shrink-0 rounded-xl bg-blue-600 px-6 py-3 text-[14px] font-semibold text-white no-underline transition-colors hover:bg-blue-700 whitespace-nowrap"
        >
          Get my free audit <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}
