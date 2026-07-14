"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const OBJECTIONS = [
  {
    question: "We already have a CRM.",
    answer: "Good — keep it. LeadHandler is not trying to replace your CRM. It works alongside it as the first-response, qualification, routing, and follow-up layer. Your CRM can remain the system of record while LeadHandler helps handle the speed-to-lead and intake workflow that most CRMs do not execute on their own.",
  },
  {
    question: "We already have admins and ISAs handling this.",
    answer: "ISAs cost $40–60K/year each, take breaks, call in sick, and don't work at 11 PM on a Saturday. LeadHandler responds in seconds for a fraction of one ISA's salary — and it helps extend coverage beyond what a manual team can consistently handle, especially after hours and on weekends. Your admins can focus on what they're actually good at instead of chasing cold inbounds.",
  },
  {
    question: "We don't want AI sounding robotic to our leads.",
    answer: "Neither do we. The conversation design is meant to sound natural, direct, and useful rather than scripted or robotic. We can show you exactly how the workflows sound in practice during a live demo.",
  },
  {
    question: "We can't switch phone numbers overnight.",
    answer: "LeadHandler can often work with existing numbers or forwarding-based setups, depending on the brokerage's current phone workflow. The best setup depends on how your lead sources and call handling are currently configured — we walk through this during onboarding.",
  },
  {
    question: "What happens if agents don't follow up?",
    answer: "That's exactly the problem LeadHandler helps solve. If an agent doesn't respond within your configured time window, LeadHandler can automatically escalate — to the next agent, the broker, or back into the pool. You'll have clearer visibility into where handoffs stall and where broker intervention may be needed.",
  },
  {
    question: "Can this work across multiple agents, teams, and sources?",
    answer: "Yes. LeadHandler handles multi-agent routing — by rules, round-robin, or broker-only pond mode. You can route by lead source, geography, price range, or any criteria you configure. The dashboard breaks down performance by agent, team, and source so you can see what's working.",
  },
];

export function ObjectionSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <section
      className="py-24 md:py-32 px-4 sm:px-8 bg-slate-50"
    >
      <div className="mx-auto max-w-[800px]">
        <div className="text-center mb-14">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
            Common questions
          </p>
          <h2
            className="text-3xl sm:text-4xl lg:text-[48px] font-normal tracking-[-0.02em] text-slate-900 max-w-2xl mx-auto leading-[1.08]"
            style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
          >
            Objections we hear{" "}
            <span className="text-slate-400">before every demo</span>
          </h2>
        </div>

        <div className="space-y-2">
          {OBJECTIONS.map((obj, i) => (
            <div
              key={i}
              className="rounded-xl border border-slate-200 bg-white overflow-hidden transition-all duration-300 hover:border-slate-300 hover:shadow-sm"
            >
              <button
                type="button"
                onClick={() => setOpenIndex(openIndex === i ? null : i)}
                className="w-full flex items-center justify-between gap-4 px-6 py-5 text-left"
                aria-expanded={openIndex === i}
                id={`objection-btn-${i}`}
                aria-controls={`objection-panel-${i}`}
              >
                <span className="text-[15px] font-semibold text-slate-800 leading-snug">
                  &ldquo;{obj.question}&rdquo;
                </span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 text-slate-400 flex-shrink-0 transition-transform duration-300",
                    openIndex === i && "rotate-180"
                  )}
                  strokeWidth={2}
                />
              </button>
              <div
                id={`objection-panel-${i}`}
                role="region"
                aria-labelledby={`objection-btn-${i}`}
                className={cn(
                  "overflow-hidden transition-all duration-300",
                  openIndex === i ? "max-h-[400px] opacity-100" : "max-h-0 opacity-0"
                )}
              >
                <div className="px-6 pb-5">
                  <p className="text-[14px] text-slate-500 leading-[1.8]">
                    {obj.answer}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
