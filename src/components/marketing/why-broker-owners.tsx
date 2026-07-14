"use client";

import { Zap, Users, Eye, DollarSign, UserX } from "lucide-react";
import type { LucideIcon } from "lucide-react";

const REASONS: { icon: LucideIcon; title: string; body: string; iconBg: string; iconColor: string }[] = [
  {
    icon: Zap,
    title: "Speed-to-lead that actually happens",
    body: "Your agents say they follow up fast. The data says otherwise. LeadHandler guarantees sub-60-second response — every lead, every time, including 2 AM on a Saturday.",
    iconBg: "bg-blue-50",
    iconColor: "text-blue-600",
  },
  {
    icon: Users,
    title: "Agent accountability without micromanaging",
    body: "See which agents follow up, which ones ghost leads, and how fast each one responds. Hold your team accountable with data — not gut feelings.",
    iconBg: "bg-purple-50",
    iconColor: "text-purple-600",
  },
  {
    icon: Eye,
    title: "Full visibility into your lead flow",
    body: "Know exactly how many leads came in, how they were qualified, where they were routed, and what happened next. No more black box.",
    iconBg: "bg-emerald-50",
    iconColor: "text-emerald-600",
  },
  {
    icon: DollarSign,
    title: "Less wasted ad spend",
    body: "When 73% of leads never get contacted, most of your ad budget is wasted. LeadHandler makes sure every lead your money buys gets a real conversation.",
    iconBg: "bg-amber-50",
    iconColor: "text-amber-600",
  },
  {
    icon: UserX,
    title: "No ISA payroll",
    body: "An ISA costs $40–60K/year and still takes breaks, calls in sick, and misses after-hours leads. LeadHandler works 24/7/365 for a fraction of the cost.",
    iconBg: "bg-rose-50",
    iconColor: "text-rose-600",
  },
];

export function WhyBrokerOwners() {
  return (
    <section
      className="py-20 md:py-28 px-4 sm:px-8 bg-white"
    >
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-16">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
            Built for broker-owners
          </p>
          <h2
            className="text-3xl sm:text-4xl lg:text-[46px] font-normal tracking-[-0.02em] text-slate-900 max-w-2xl mx-auto leading-[1.1]"
            style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
          >
            Why broker-owners switch to LeadHandler
          </h2>
          <p className="text-[15px] text-slate-500 max-w-[480px] mx-auto leading-[1.7] mt-5">
            The problems are real: slow follow-up, no accountability, wasted budget. Here&apos;s how LeadHandler solves each one.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {REASONS.map((reason) => {
            const Icon = reason.icon;
            return (
              <div
                key={reason.title}
                className="group rounded-2xl bg-white border border-slate-200 p-7 transition-all duration-300 hover:shadow-lg hover:border-slate-300 hover:-translate-y-[1px]"
              >
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${reason.iconBg} mb-5`}>
                  <Icon className={`h-5 w-5 ${reason.iconColor}`} strokeWidth={1.8} />
                </div>
                <h3 className="text-[16px] font-semibold text-slate-900 mb-2.5 tracking-[-0.01em]">
                  {reason.title}
                </h3>
                <p className="text-[14px] text-slate-500 leading-[1.75]">
                  {reason.body}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
