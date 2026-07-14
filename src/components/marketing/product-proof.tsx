"use client";

import { Phone, MessageSquare, ClipboardCheck, CalendarCheck, ArrowRightLeft, Eye } from "lucide-react";
import type { LucideIcon } from "lucide-react";

const CAPABILITIES: { icon: LucideIcon; title: string; outcome: string; body: string; gradient: string }[] = [
  {
    icon: Phone,
    title: "Instant voice answer",
    outcome: "Immediate voice response when configured.",
    body: "When a lead calls a configured brokerage number, LeadHandler can respond immediately with a natural voice workflow that helps capture intent, urgency, and contact details before handoff.",
    gradient: "from-blue-500 to-blue-600",
  },
  {
    icon: MessageSquare,
    title: "Instant SMS engagement",
    outcome: "Fast, conversational first response via text.",
    body: "Text leads get a fast, conversational first response that helps gather the information your team needs without relying on agents to handle every inbound from scratch.",
    gradient: "from-indigo-500 to-indigo-600",
  },
  {
    icon: ClipboardCheck,
    title: "AI qualification",
    outcome: "Structured qualification before agent handoff.",
    body: "LeadHandler structures intake around the fields brokerages actually care about — intent, timeline, budget, financing, area, and readiness — so agents get cleaner handoffs.",
    gradient: "from-purple-500 to-purple-600",
  },
  {
    icon: CalendarCheck,
    title: "Next-step capture",
    outcome: "Captures the next step while interest is still high.",
    body: "LeadHandler helps secure the next step while the lead is still engaged — typically a consultation or callback with one of your agents, or a scheduled conversation when calendar workflows are configured.",
    gradient: "from-violet-500 to-violet-600",
  },
  {
    icon: ArrowRightLeft,
    title: "Smart routing and escalation",
    outcome: "Qualified leads routed based on brokerage rules.",
    body: "Qualified leads can be routed based on brokerage rules, availability, geography, or round-robin logic, with escalation paths when configured.",
    gradient: "from-emerald-500 to-emerald-600",
  },
  {
    icon: Eye,
    title: "Owner visibility and accountability",
    outcome: "Better visibility into lead flow and team responsiveness.",
    body: "Broker-owners get clearer visibility into lead flow, conversation status, routing, and follow-up activity so they can spot gaps earlier.",
    gradient: "from-cyan-500 to-cyan-600",
  },
];

export function ProductProof() {
  return (
    <section
      id="product"
      className="py-24 md:py-32 px-4 sm:px-8 bg-slate-50"
    >
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-16">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
            Core capabilities
          </p>
          <h2
            className="text-3xl sm:text-4xl lg:text-[48px] font-normal tracking-[-0.02em] text-slate-900 max-w-3xl mx-auto leading-[1.08]"
            style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
          >
            Six pillars of a lead operation{" "}
            <span className="text-slate-400">that actually converts</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.title}
                className="group rounded-2xl bg-white border border-slate-200 p-7 transition-all duration-300 hover:shadow-lg hover:border-slate-300 hover:-translate-y-[1px]"
              >
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${cap.gradient} mb-5 shadow-sm transition-shadow duration-300 group-hover:shadow-md`}>
                  <Icon className="h-5 w-5 text-white" strokeWidth={1.8} />
                </div>
                <h3 className="text-[16px] font-semibold text-slate-900 mb-1.5 tracking-[-0.01em]">
                  {cap.title}
                </h3>
                <p className="text-[13px] font-medium text-blue-600 mb-3">
                  {cap.outcome}
                </p>
                <p className="text-[14px] text-slate-500 leading-[1.75]">
                  {cap.body}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
