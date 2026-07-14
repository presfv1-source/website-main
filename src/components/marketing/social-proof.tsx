"use client";

import { Quote } from "lucide-react";

// PLACEHOLDER SECTION — replace bracketed text and logo slots with real assets
// before shipping. A $2k/mo page needs at least one named brokerage result; this
// scaffold keeps the layout ready so dropping in real proof is a copy/paste.

export function SocialProof() {
  return (
    <section className="py-24 md:py-32 px-4 sm:px-8 bg-slate-50">
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-14">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
            Proof
          </p>
          <h2
            className="text-3xl sm:text-4xl lg:text-[44px] font-normal tracking-[-0.02em] text-slate-900 leading-[1.08]"
            style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
          >
            What brokerages say after they switch{" "}
            <span className="text-slate-400">(your story here)</span>
          </h2>
        </div>

        {/* Featured testimonial — dashed scaffold signals "drop real quote here" */}
        <div className="max-w-3xl mx-auto rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 sm:p-10">
          <Quote className="h-8 w-8 text-blue-200 mb-4" fill="currentColor" strokeWidth={0} />
          <p className="text-[18px] sm:text-[20px] text-slate-600 leading-[1.6] italic">
            &ldquo;[Add a 1&ndash;2 sentence result quote from a real brokerage &mdash; e.g. how much
            faster leads get answered, appointments booked, or ad spend recovered since switching to
            LeadHandler.]&rdquo;
          </p>
          <div className="mt-6 flex items-center gap-3">
            <div className="h-11 w-11 rounded-full bg-slate-200" aria-hidden="true" />
            <div>
              <p className="text-[14px] font-semibold text-slate-700">[Broker name]</p>
              <p className="text-[13px] text-slate-400">[Title] · [Brokerage name]</p>
            </div>
          </div>
        </div>

        {/* Logo strip — replace each slot with a real brokerage logo */}
        <div className="mt-12">
          <p className="text-center text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 mb-6">
            Brokerages running on LeadHandler
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="flex h-12 w-32 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-[11px] font-medium text-slate-300"
              >
                [Logo]
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
