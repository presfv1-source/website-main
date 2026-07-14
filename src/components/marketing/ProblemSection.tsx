"use client";

import { Clock, Users, AlertTriangle, DollarSign, Database } from "lucide-react";
import type { LucideIcon } from "lucide-react";

const PROBLEMS: { icon: LucideIcon; title: string; body: string; iconBg: string; iconColor: string }[] = [
  {
    icon: Clock,
    title: "Speed-to-lead is dead on arrival",
    body: "Industry research suggests the average agent response time to an online lead is measured in hours, not minutes. By then, the lead has often already talked to other agents. Speed is not a nice-to-have — it is the entire game.",
    iconBg: "bg-red-50",
    iconColor: "text-red-500",
  },
  {
    icon: Users,
    title: "Inconsistent agent intake",
    body: "Some agents follow up fast. Most don't. Some qualify properly. Most wing it. You're running a brokerage on hope and habit instead of a repeatable system.",
    iconBg: "bg-amber-50",
    iconColor: "text-amber-500",
  },
  {
    icon: AlertTriangle,
    title: "Nobody owns the first five minutes",
    body: "The most valuable moment in a lead's lifecycle — right after they reach out — is the one moment nobody in your brokerage is accountable for. That's the gap that kills conversion.",
    iconBg: "bg-orange-50",
    iconColor: "text-orange-500",
  },
  {
    icon: DollarSign,
    title: "Ad spend lost to bad follow-up",
    body: "You're spending thousands on Zillow, Realtor.com, Google, and Facebook — and a large share of those leads may never get a timely first response. That's not a lead gen problem. It's a lead handling problem.",
    iconBg: "bg-rose-50",
    iconColor: "text-rose-500",
  },
  {
    icon: Database,
    title: "Your CRM stores leads. It doesn't handle intake.",
    body: "Most CRMs are systems of record, not systems of execution. They help organize leads, but they usually do not handle immediate first response, qualification, or after-hours intake on their own. LeadHandler works alongside the CRM to handle that operational gap.",
    iconBg: "bg-purple-50",
    iconColor: "text-purple-500",
  },
];

export function ProblemSection() {
  return (
    <section
      className="py-24 md:py-32 px-4 sm:px-8 bg-white"
    >
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-16">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-red-500 mb-4">
            The real problem
          </p>
          <h2
            className="text-3xl sm:text-4xl lg:text-[48px] font-normal tracking-[-0.02em] text-slate-900 max-w-3xl mx-auto leading-[1.08]"
            style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
          >
            Most brokerages don&apos;t have a lead problem.{" "}
            <span className="text-slate-400">They have a lead handling problem.</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {PROBLEMS.map((problem) => {
            const Icon = problem.icon;
            return (
              <div
                key={problem.title}
                className="group rounded-2xl bg-white border border-slate-200 p-7 transition-all duration-300 hover:shadow-lg hover:border-slate-300 hover:-translate-y-[1px]"
              >
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${problem.iconBg} mb-5`}>
                  <Icon className={`h-5 w-5 ${problem.iconColor}`} strokeWidth={1.8} />
                </div>
                <h3 className="text-[16px] font-semibold text-slate-900 mb-2.5 tracking-[-0.01em]">
                  {problem.title}
                </h3>
                <p className="text-[14px] text-slate-500 leading-[1.75]">
                  {problem.body}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
