"use client";

import { Globe, Phone, ClipboardCheck, CalendarCheck, ArrowRightLeft, RefreshCw, BarChart3 } from "lucide-react";
import type { LucideIcon } from "lucide-react";

const PIPELINE_STEPS: { icon: LucideIcon; label: string; title: string; body: string; color: string }[] = [
  {
    icon: Globe,
    label: "01",
    title: "Lead source",
    body: "Zillow, yard signs, Google Ads, Facebook, your website, Realtor.com — most major sources. The moment a prospect reaches out through a connected workflow, LeadHandler begins the first-response and qualification process.",
    color: "from-slate-500 to-slate-600",
  },
  {
    icon: Phone,
    label: "02",
    title: "AI answers",
    body: "Voice or text — the lead gets a fast first response through a conversational workflow instead of waiting on manual follow-up.",
    color: "from-blue-500 to-blue-600",
  },
  {
    icon: ClipboardCheck,
    label: "03",
    title: "Qualifies",
    body: "Name, intent, timeline, budget, pre-approval — collected through conversational intake. LeadHandler helps structure lead readiness based on the information collected.",
    color: "from-purple-500 to-purple-600",
  },
  {
    icon: CalendarCheck,
    label: "04",
    title: "Captures next step",
    body: "LeadHandler helps move qualified leads toward a concrete next step — a consultation, callback, or scheduled conversation with one of your agents depending on the brokerage workflow.",
    color: "from-violet-500 to-violet-600",
  },
  {
    icon: ArrowRightLeft,
    label: "05",
    title: "Routes",
    body: "Qualified leads go to the right agent based on configured rules — by area, round-robin, or broker-only pond. Summary, transcript, and next action included.",
    color: "from-emerald-500 to-emerald-600",
  },
  {
    icon: RefreshCw,
    label: "06",
    title: "Follows up",
    body: "Agent doesn't respond? Escalation. Lead goes quiet? Re-engagement. Follow-up can continue automatically and escalation rules can help reduce dropped handoffs.",
    color: "from-amber-500 to-amber-600",
  },
  {
    icon: BarChart3,
    label: "07",
    title: "Reports",
    body: "Broker dashboard showing lead flow, conversation activity, agent responsiveness, and operational bottlenecks. ROI by source helps identify what's working.",
    color: "from-cyan-500 to-cyan-600",
  },
];

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      className="py-24 md:py-32 px-4 sm:px-8 bg-white"
    >
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-16">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
            How the system works
          </p>
          <h2
            className="text-3xl sm:text-4xl lg:text-[48px] font-normal tracking-[-0.02em] text-slate-900 max-w-3xl mx-auto leading-[1.08]"
            style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
          >
            From first contact to closed deal —{" "}
            <span className="text-slate-400">the operational pipeline</span>
          </h2>
        </div>

        <div className="relative">
          <div className="hidden lg:block absolute left-[27px] top-8 bottom-8 w-px bg-gradient-to-b from-slate-200 via-slate-100 to-transparent" aria-hidden="true" />

          <div className="grid grid-cols-1 gap-4">
            {PIPELINE_STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.label}
                  className="group relative flex items-start gap-6 rounded-2xl border border-slate-200 bg-white p-6 transition-all duration-300 hover:shadow-md hover:border-slate-300"
                >
                  <div className="relative z-10 flex-shrink-0">
                    <div className={`flex h-14 w-14 items-center justify-center rounded-xl bg-gradient-to-br ${step.color} shadow-lg transition-shadow duration-300 group-hover:shadow-xl`}>
                      <Icon className="h-6 w-6 text-white" strokeWidth={1.6} />
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-2">
                      <span className="text-[11px] font-bold text-slate-300 tracking-wider">{step.label}</span>
                      <h3 className="text-[17px] font-semibold text-slate-900 tracking-[-0.01em]">
                        {step.title}
                      </h3>
                    </div>
                    <p className="text-[14px] text-slate-500 leading-[1.75] max-w-2xl">
                      {step.body}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
