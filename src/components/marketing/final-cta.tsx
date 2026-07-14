"use client";

import Link from "next/link";

export function FinalCta() {
  return (
    <section
      className="relative overflow-hidden py-28 sm:py-36 px-4 sm:px-8 text-center"
      aria-labelledby="final-cta-heading"
      style={{ background: "linear-gradient(135deg, #1e3a5f 0%, #1e40af 40%, #2563eb 70%, #1d4ed8 100%)" }}
    >
      <div
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgba(255,255,255,0.08) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
        aria-hidden="true"
      />
      <div className="relative mx-auto max-w-2xl z-10">
        <h2
          id="final-cta-heading"
          className="text-3xl sm:text-4xl lg:text-[48px] tracking-[-0.02em] text-white mb-6 leading-[1.08]"
          style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', Georgia, serif)" }}
        >
          See how LeadHandler would run{" "}
          <span className="text-blue-200">your brokerage&apos;s</span> online lead flow
        </h2>
        <p className="text-[16px] text-white/70 mb-12 leading-relaxed max-w-lg mx-auto">
          We&apos;ll walk through your current lead sources, your agent structure, and show you exactly how the system handles your leads from first contact to agent handoff.
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link
            href="/book"
            className="inline-flex items-center justify-center rounded-xl bg-white px-8 py-3.5 text-[15px] font-semibold text-blue-700 no-underline transition-all duration-200 hover:bg-blue-50 w-full sm:w-auto shadow-lg"
          >
            Book a Demo
          </Link>
          <Link
            href="/contact"
            className="inline-flex items-center justify-center rounded-xl border border-white/30 bg-white/10 px-8 py-3.5 text-[15px] font-semibold text-white no-underline transition-all duration-200 hover:bg-white/20 w-full sm:w-auto"
          >
            Talk About Your Setup
          </Link>
        </div>
      </div>
    </section>
  );
}
