"use client";

import Link from "next/link";

export function CtaBanner() {
  return (
    <section
      className="relative py-20 md:py-28 overflow-hidden text-center px-4 sm:px-8"
      style={{ background: "linear-gradient(135deg, #1e3a5f 0%, #1e40af 40%, #2563eb 70%, #1d4ed8 100%)" }}
    >
      <div
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.08) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
        aria-hidden="true"
      />
      <div className="relative mx-auto max-w-2xl z-10">
        <h2 className="text-3xl sm:text-4xl lg:text-[46px] text-white mb-5 tracking-[-0.02em] leading-[1.1]" style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', Georgia, serif)" }}>
          Stop losing leads to slow follow-up
        </h2>
        <p className="text-[16px] text-white/70 mb-10 leading-relaxed max-w-md mx-auto">
          Your brokerage can be live in minutes. See the difference speed makes.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/book"
            className="inline-flex items-center justify-center rounded-[10px] px-7 py-3 text-[14px] font-semibold text-blue-700 no-underline transition-all duration-200 min-h-[46px] hover:-translate-y-[1px] bg-white shadow-lg"
          >
            Book a Demo
          </Link>
          <Link
            href="/contact"
            className="inline-flex items-center justify-center rounded-[10px] px-7 py-3 text-[14px] font-medium text-white no-underline transition-all duration-200 hover:bg-white/20 min-h-[46px] bg-white/10 border border-white/30"
          >
            Talk to sales
          </Link>
        </div>
      </div>
    </section>
  );
}
