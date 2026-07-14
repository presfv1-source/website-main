"use client";

import { Play, Phone } from "lucide-react";

// PLACEHOLDER SECTION — swap in a real call recording before shipping.
// Drop an <audio> element (or a real player) where the disabled button is, and
// point it at the recording. The voice-quality objection is the #1 demo blocker,
// so a real 30s clip here is the highest-converting asset on the page.

// Static waveform bar heights (purely decorative until real audio is wired in).
const BARS = [10, 18, 28, 16, 34, 22, 40, 26, 44, 30, 38, 20, 48, 24, 36, 14, 30, 22, 42, 18, 28, 12, 34, 20];

export function HearItLive() {
  return (
    <section className="py-24 md:py-32 px-4 sm:px-8 bg-white">
      <div className="mx-auto max-w-[760px] text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
          Hear it for yourself
        </p>
        <h2
          className="text-3xl sm:text-4xl lg:text-[44px] font-normal tracking-[-0.02em] text-slate-900 leading-[1.08] mb-5"
          style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
        >
          Worried it&apos;ll sound like a robot?{" "}
          <span className="text-slate-400">Press play.</span>
        </h2>
        <p className="text-[16px] text-slate-500 leading-[1.7] mb-10 max-w-[520px] mx-auto">
          A real LeadHandler call, answered in under 60 seconds. Most leads never realize they&apos;re talking to AI.
        </p>

        <div className="relative rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:p-8 text-left">
          <div className="flex items-center gap-4 sm:gap-5">
            <button
              type="button"
              disabled
              aria-label="Play sample call (coming soon)"
              className="flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg shadow-blue-600/25 opacity-60 cursor-not-allowed"
            >
              <Play className="h-6 w-6 sm:h-7 sm:w-7 ml-0.5" fill="currentColor" strokeWidth={0} />
            </button>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-2">
                <Phone className="h-3.5 w-3.5 text-slate-400" strokeWidth={2} />
                <span className="text-[12px] font-medium text-slate-500">Inbound lead · Zillow · answered in 12s</span>
              </div>
              <div className="flex items-end gap-[3px] h-12" aria-hidden="true">
                {BARS.map((h, i) => (
                  <span
                    key={i}
                    className="w-[3px] sm:w-1 rounded-full bg-blue-300"
                    style={{ height: `${h}px` }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
            <span className="text-[12px] text-slate-400">Sample audio coming soon</span>
            <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-semibold text-amber-700">
              Placeholder
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
