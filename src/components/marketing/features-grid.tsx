"use client";

import { Zap, ArrowRightLeft, Inbox, BarChart3, Bell, Settings } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ACCENT } from "@/lib/ui";

type AccentKey = keyof typeof ACCENT;

const FEATURES: { icon: LucideIcon; title: string; body: string; accent: AccentKey }[] = [
  {
    icon: Zap,
    title: "Sub-60-second lead response",
    body: "The industry average is 47 hours. LeadHandler replies in seconds — day or night, 24/7/365. That speed alone makes leads 21x more likely to qualify.",
    accent: "blue",
  },
  {
    icon: ArrowRightLeft,
    title: "Automatic qualification and routing",
    body: "AI collects name, intent, timeline, and budget from every lead — then routes to the right agent with a clean summary. No missed handoffs, no forgotten follow-ups.",
    accent: "green",
  },
  {
    icon: Inbox,
    title: "Every conversation in one place",
    body: "Most brokerages lose 3 out of 4 leads to no follow-up. With LeadHandler, 100% get a response, a qualified summary, and a clear owner — all visible in your shared inbox.",
    accent: "amber",
  },
  {
    icon: BarChart3,
    title: "Full broker-owner visibility",
    body: "See response times, agent performance, and lead flow at a glance. Weekly ROI reports show exactly which sources produce closings and which waste budget.",
    accent: "purple",
  },
  {
    icon: Bell,
    title: "No lead left behind",
    body: "Automatic escalation if an agent doesn't respond. Stale lead rescue re-engages leads that went quiet. After-hours coverage means 2 AM leads get the same instant reply.",
    accent: "rose",
  },
  {
    icon: Settings,
    title: "Live in minutes, not weeks",
    body: "One phone number, a few routing rules, and your brokerage is live. No IT department, no integrations headache, no training required.",
    accent: "blue",
  },
];

export function FeaturesGrid() {
  return (
    <section id="features" className="py-20 md:py-28 px-4 sm:px-8 bg-slate-50">
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-16">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
            Why Broker-Owners Choose LeadHandler
          </p>
          <h2 className="text-3xl sm:text-4xl lg:text-[46px] tracking-[-0.02em] text-slate-900 max-w-2xl mx-auto leading-[1.1]" style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}>
            Every lead responded to, qualified, and routed
          </h2>
          <p className="text-[15px] text-slate-500 max-w-[440px] mx-auto leading-[1.7] mt-5">
            Built for the problems broker-owners actually have: slow follow-up, no accountability, and wasted ad spend.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            const a = ACCENT[feature.accent];
            return (
              <div
                key={feature.title}
                className="group rounded-2xl bg-white border border-slate-200 p-7 transition-all duration-300 hover:shadow-lg hover:border-slate-300 hover:-translate-y-[1px]"
              >
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${a.gradient} mb-5 shadow-sm transition-shadow duration-300 group-hover:shadow-md`}>
                  <Icon className="h-5 w-5 text-white" strokeWidth={1.8} />
                </div>
                <h3 className="text-[16px] font-semibold text-slate-900 mb-2.5 tracking-[-0.01em]">
                  {feature.title}
                </h3>
                <p className="text-[14px] text-slate-500 leading-[1.75]">
                  {feature.body}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
