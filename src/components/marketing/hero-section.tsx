"use client";

import Link from "next/link";
import { Phone, MessageSquare, ClipboardCheck, CalendarCheck, ArrowRightLeft, BarChart3 } from "lucide-react";
import { DemoTextWidget } from "./demo-text-widget";

const ORCHESTRATION_STEPS = [
  { icon: Phone, label: "Voice", color: "from-blue-500 to-blue-600" },
  { icon: MessageSquare, label: "SMS", color: "from-indigo-500 to-indigo-600" },
  { icon: ClipboardCheck, label: "Qualify", color: "from-purple-500 to-purple-600" },
  { icon: CalendarCheck, label: "Next Step", color: "from-violet-500 to-violet-600" },
  { icon: ArrowRightLeft, label: "Route", color: "from-emerald-500 to-emerald-600" },
  { icon: BarChart3, label: "Dashboard", color: "from-cyan-500 to-cyan-600" },
];

export function HeroSection() {
  return (
    <section
      className="relative overflow-hidden pt-28 sm:pt-40 pb-28 sm:pb-36 px-4 sm:px-8"
      style={{
        background: "linear-gradient(180deg, #ffffff 0%, #f8fafc 50%, #f1f5f9 100%)",
      }}
      aria-labelledby="hero-heading"
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgba(0,0,0,0.03) 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
        aria-hidden="true"
      />

      <div
        className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[1000px] h-[700px]"
        style={{
          background: "radial-gradient(ellipse 50% 40% at 50% 0%, rgba(37,99,235,0.06) 0%, transparent 100%)",
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 mx-auto max-w-[900px] flex flex-col items-center text-center">
        <h1
          id="hero-heading"
          className="text-4xl sm:text-5xl lg:text-[66px] font-normal leading-[1.04] tracking-[-0.025em] text-slate-900 mb-7"
          style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', Georgia, serif)" }}
        >
          The operating system for{" "}
          <br className="hidden sm:block" />
          <span className="text-blue-600">brokerage online leads</span>
        </h1>

        <p className="text-[17px] sm:text-[19px] text-slate-500 font-normal leading-[1.7] mb-12 max-w-[640px]">
          LeadHandler helps brokerages respond faster across voice and SMS, qualify inbound leads, capture the next step, route serious opportunities correctly, and keep follow-up moving with more visibility and less manual chaos.
        </p>

        <div className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto">
          <Link
            href="/book"
            className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-8 py-3.5 text-[15px] font-semibold text-white no-underline transition-all duration-200 hover:bg-blue-700 shadow-lg shadow-blue-600/25 hover:shadow-xl hover:shadow-blue-500/30 hover:-translate-y-[1px] active:translate-y-0 w-full sm:w-auto"
          >
            Book a Demo
          </Link>
          <Link
            href="#how-it-works"
            className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-8 py-3.5 text-[15px] font-semibold text-slate-700 no-underline transition-all duration-200 hover:bg-slate-50 hover:border-slate-300 shadow-sm w-full sm:w-auto"
          >
            See the System
          </Link>
        </div>

        <div className="mt-12 w-full flex flex-col items-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-slate-400 mb-4">
            Or try it yourself â€” text our AI for a live demo
          </p>
          <DemoTextWidget />
        </div>

        <div className="relative mt-24 w-full max-w-[800px]">
          <div
            className="relative rounded-2xl border border-slate-200 bg-white p-8 sm:p-10"
            style={{
              boxShadow: "0 4px 6px -1px rgba(0,0,0,0.07), 0 10px 25px -5px rgba(0,0,0,0.05), 0 0 50px rgba(37,99,235,0.04)",
            }}
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-slate-400 mb-8 text-center">
              From lead source to closed deal
            </p>

            <div className="grid grid-cols-3 sm:flex sm:items-center sm:justify-between gap-4 sm:gap-0">
              {ORCHESTRATION_STEPS.map((step, i) => {
                const Icon = step.icon;
                return (
                  <div key={step.label} className="flex items-center gap-2 sm:gap-3 justify-center sm:justify-start">
                    <div className="flex flex-col items-center gap-2.5">
                      <div className={`flex h-11 w-11 sm:h-14 sm:w-14 items-center justify-center rounded-xl bg-gradient-to-br ${step.color} shadow-lg`}>
                        <Icon className="h-5 w-5 sm:h-6 sm:w-6 text-white" strokeWidth={1.6} />
                      </div>
                      <span className="text-[9px] sm:text-[11px] font-semibold text-slate-400 tracking-wide">
                        {step.label}
                      </span>
                    </div>
                    {i < ORCHESTRATION_STEPS.length - 1 && (
                      <div className="hidden sm:block w-6 lg:w-12 h-px bg-gradient-to-r from-slate-200 to-slate-100" />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-8 pt-6 border-t border-slate-100 grid grid-cols-3 gap-4 text-center">
              <div>
                <p className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">&lt;60s</p>
                <p className="text-[11px] text-slate-400 mt-1">Response target</p>
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-bold text-emerald-600 tracking-tight">Voice + SMS</p>
                <p className="text-[11px] text-slate-400 mt-1">Qualification workflows</p>
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-bold text-blue-600 tracking-tight">24/7</p>
                <p className="text-[11px] text-slate-400 mt-1">After-hours coverage</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
