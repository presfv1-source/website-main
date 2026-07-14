"use client";

import { SOCIAL_PROOF_HOME } from "@/content/marketing-home";

export function TestimonialsSection() {
  return (
    <section className="py-20 md:py-28 px-4 sm:px-8 bg-slate-50" aria-labelledby="proof-heading">
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-16">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
            Why Speed Matters
          </p>
          <h2
            id="proof-heading"
            className="text-3xl sm:text-4xl lg:text-[46px] tracking-[-0.02em] text-slate-900 max-w-2xl mx-auto leading-[1.1]"
            style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
          >
            The data behind faster lead response
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {SOCIAL_PROOF_HOME.map((card) => (
            <div
              key={card.stat}
              className="relative rounded-2xl border border-slate-200 bg-white p-7 transition-all duration-300 hover:shadow-lg hover:border-slate-300 hover:-translate-y-[1px]"
            >
              <div className="flex items-center justify-center h-10 w-10 rounded-lg bg-blue-50 text-blue-600 mb-5">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
                </svg>
              </div>
              <p className="text-[17px] font-semibold text-slate-900 leading-snug mb-3">
                {card.stat}
              </p>
              <p className="text-[14px] text-slate-500 leading-[1.7] mb-5">
                {card.description}
              </p>
              <p className="text-[11px] text-slate-400 uppercase tracking-wide">
                — {card.source}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
