"use client";

import Link from "next/link";
import {
  MessageSquare,
  Route,
  LayoutDashboard,
  Inbox,
  Bell,
  Zap,
} from "lucide-react";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";
import { CtaBanner } from "@/components/marketing/CtaBanner";
import { FadeUp } from "@/components/marketing/FadeUp";
import { SectionLabel } from "@/components/marketing/SectionLabel";
import { Button } from "@/components/marketing/Button";
import { CONTAINER, PAGE_PADDING } from "@/lib/ui";
import { cn } from "@/lib/utils";

const FEATURES = [
  {
    id: "sms",
    icon: MessageSquare,
    title: "Reply in under 60 seconds",
    copy: "The industry average response time is 47 hours. LeadHandler texts back in seconds — day or night, 24/7/365. That speed alone makes leads 21× more likely to qualify.",
    tags: ["< 60s response", "24/7/365", "21× qualification"],
    illustration: "left",
  },
  {
    id: "routing",
    icon: Route,
    title: "Right lead, right agent, instantly",
    copy: "Qualified leads get routed to the right agent with a clear summary, using round-robin, broker-only, or custom rules. No more lost handoffs or forgotten follow-ups.",
    tags: ["Auto-route", "Lead summary", "Routing rules"],
    illustration: "right",
  },
  {
    id: "escalation",
    icon: Bell,
    title: "No lead sits unanswered",
    copy: "Automatic escalation if an agent doesn't respond. After-hours coverage means leads at 2 AM get the same instant reply as leads at 2 PM — no opportunity falls through the cracks.",
    tags: ["Escalation alerts", "After-hours coverage"],
    illustration: "left",
  },
  {
    id: "inbox",
    icon: Inbox,
    title: "Zero leads fall through the cracks",
    copy: "Every conversation in one shared inbox. ~27% of leads industry-wide are never contacted — with LeadHandler, 100% get a response and a clear owner.",
    tags: ["100% contact rate", "Shared inbox", "Full history"],
    illustration: "right",
  },
  {
    id: "dashboard",
    icon: LayoutDashboard,
    title: "Know exactly what's working",
    copy: "See response times, agent performance, and lead flow at a glance. Full accountability so you can spot bottlenecks and recover lost revenue.",
    tags: ["Live metrics", "Agent performance", "Full visibility"],
    illustration: "left",
  },
  {
    id: "setup",
    icon: Zap,
    title: "Live in minutes, not weeks",
    copy: "One phone number, a few routing rules, and your brokerage is live. No technical skills, no IT department, no long onboarding — just results from day one.",
    tags: ["One number", "Quick setup", "Live in minutes"],
    illustration: "right",
  },
];

function SmsMockup() {
  return (
    <div className="mkt-card rounded-2xl p-5 max-w-sm w-full">
      <div className="flex items-center gap-2 mb-4 pb-3 border-b border-white/[0.06]">
        <div className="h-2 w-2 rounded-full bg-emerald-400" />
        <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--subtle)]">Live conversation</span>
      </div>
      <div className="space-y-3">
        <div className="flex justify-start">
          <div className="rounded-2xl rounded-tl-md bg-white/[0.06] px-4 py-2.5 text-sm font-sans text-[var(--ink2)] max-w-[80%]">
            Hi, I saw your listing at 123 Oak St. Is it still available?
          </div>
        </div>
        <div className="flex justify-end">
          <div className="rounded-2xl rounded-tr-md bg-gradient-to-br from-blue-600 to-blue-700 px-4 py-2.5 text-sm font-sans text-white max-w-[80%] shadow-[0_2px_8px_rgba(37,99,235,0.25)]">
            Yes it is! Are you looking to buy or sell?
          </div>
        </div>
        <div className="flex justify-start">
          <div className="rounded-2xl rounded-tl-md bg-white/[0.06] px-4 py-2.5 text-sm font-sans text-[var(--ink2)] max-w-[80%]">
            Looking to buy — can I schedule a showing?
          </div>
        </div>
        <div className="flex justify-end">
          <div className="rounded-2xl rounded-tr-md bg-gradient-to-br from-blue-600 to-blue-700 px-4 py-2.5 text-sm font-sans text-white max-w-[80%] shadow-[0_2px_8px_rgba(37,99,235,0.25)]">
            Absolutely! Connecting you with an agent now.
          </div>
        </div>
      </div>
      <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center gap-2">
        <span className="text-[11px] text-[var(--subtle)] font-medium">Avg. response: 8 seconds</span>
      </div>
    </div>
  );
}

function RoutingMockup() {
  return (
    <div className="mkt-card rounded-2xl p-5 max-w-xs w-full">
      <div className="flex items-center gap-2 mb-4 pb-3 border-b border-white/[0.06]">
        <Route className="h-3.5 w-3.5 text-blue-400" />
        <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--subtle)]">Smart routing</span>
      </div>
      <div className="space-y-3">
        {[
          { name: "Agent A", color: "bg-blue-500/20 text-blue-300 border-blue-500/30", leads: "12 leads" },
          { name: "Agent B", color: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30", leads: "10 leads" },
          { name: "Agent C", color: "bg-amber-500/20 text-amber-300 border-amber-500/30", leads: "8 leads" },
        ].map((agent) => (
          <div key={agent.name} className="flex items-center justify-between rounded-xl bg-white/[0.04] px-4 py-3 border border-white/[0.06]">
            <div className="flex items-center gap-3">
              <div className={cn("w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border", agent.color)}>
                {agent.name.split(" ")[1]}
              </div>
              <span className="text-sm font-medium text-[var(--ink)]">{agent.name}</span>
            </div>
            <span className="text-xs text-[var(--subtle)]">{agent.leads}</span>
          </div>
        ))}
      </div>
      <div className="mt-4 pt-3 border-t border-white/[0.06] text-center">
        <span className="text-[11px] text-[var(--subtle)] font-medium">Round-robin active</span>
      </div>
    </div>
  );
}

function DashboardMiniMockup() {
  return (
    <div className="mkt-card rounded-2xl p-5 max-w-xs w-full">
      <div className="flex items-center gap-2 mb-4 pb-3 border-b border-white/[0.06]">
        <LayoutDashboard className="h-3.5 w-3.5 text-blue-400" />
        <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--subtle)]">Today&apos;s snapshot</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[
          { label: "Leads", value: "24", trend: "+12%" },
          { label: "Avg. reply", value: "2.5m", trend: "-30s" },
          { label: "Qualified", value: "8", trend: "+3" },
          { label: "Response rate", value: "68%", trend: "+5%" },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl bg-white/[0.04] px-3.5 py-3 border border-white/[0.06]">
            <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--subtle)] mb-1">{stat.label}</p>
            <div className="flex items-baseline gap-1.5">
              <p className="text-xl font-display font-bold text-[var(--ink)]">{stat.value}</p>
              <span className="text-[10px] font-medium text-emerald-400">{stat.trend}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function InboxMockup() {
  return (
    <div className="mkt-card rounded-2xl max-w-sm w-full overflow-hidden">
      <div className="border-b border-white/[0.06] px-5 py-3 flex items-center gap-2">
        <Inbox className="h-3.5 w-3.5 text-blue-400" />
        <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--subtle)]">Inbox</span>
        <span className="ml-auto inline-flex items-center justify-center rounded-full bg-blue-600 text-white text-[10px] font-bold h-5 min-w-[20px] px-1.5">3</span>
      </div>
      <div className="divide-y divide-white/[0.06]">
        {[
          { name: "James R.", source: "Listing inquiry", time: "2m ago", unread: true },
          { name: "Maria S.", source: "Direct lead", time: "15m ago", unread: true },
          { name: "David K.", source: "Referral", time: "1h ago", unread: false },
        ].map((row) => (
          <div key={row.name} className={cn("px-5 py-3.5 flex items-center gap-3 transition-colors", row.unread && "bg-blue-500/[0.06]")}>
            <div className={cn("w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold", row.unread ? "bg-blue-500/20 text-blue-300" : "bg-white/[0.06] text-[var(--subtle)]")}>
              {row.name[0]}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-[var(--ink)] truncate">{row.name}</p>
              <p className="text-[11px] text-[var(--subtle)] truncate">{row.source}</p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className="text-[10px] text-[var(--subtle)]">{row.time}</span>
              {row.unread && <span className="h-2 w-2 rounded-full bg-blue-500" />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function EscalationMockup() {
  return (
    <div className="mkt-card rounded-2xl p-5 max-w-xs w-full">
      <div className="flex items-center gap-2 mb-4 pb-3 border-b border-white/[0.06]">
        <Bell className="h-3.5 w-3.5 text-blue-400" />
        <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--subtle)]">Escalation</span>
      </div>
      <div className="space-y-3">
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-4 py-3 flex items-start gap-3">
          <div className="mt-0.5 h-5 w-5 rounded-full bg-amber-500/20 flex items-center justify-center flex-shrink-0">
            <Bell className="h-3 w-3 text-amber-400" />
          </div>
          <div>
            <p className="text-sm font-medium text-amber-300">No reply in 15 min</p>
            <p className="text-[11px] text-amber-400/70 mt-0.5">Alert sent to broker</p>
          </div>
        </div>
        <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-3 flex items-start gap-3">
          <div className="mt-0.5 h-5 w-5 rounded-full bg-red-500/20 flex items-center justify-center flex-shrink-0">
            <Bell className="h-3 w-3 text-red-400" />
          </div>
          <div>
            <p className="text-sm font-medium text-red-300">No reply in 30 min</p>
            <p className="text-[11px] text-red-400/70 mt-0.5">Lead reassigned</p>
          </div>
        </div>
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-4 py-3 flex items-center gap-3">
          <div className="h-5 w-5 rounded-full bg-emerald-500/20 flex items-center justify-center flex-shrink-0">
            <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3 text-emerald-400"><path d="M2 6l3 3 5-5" /></svg>
          </div>
          <p className="text-sm font-medium text-emerald-300">No lead left behind</p>
        </div>
      </div>
    </div>
  );
}

function SetupMockup() {
  return (
    <div className="mkt-card rounded-2xl p-5 max-w-xs w-full">
      <div className="flex items-center gap-2 mb-4 pb-3 border-b border-white/[0.06]">
        <Zap className="h-3.5 w-3.5 text-blue-400" />
        <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--subtle)]">Quick setup</span>
      </div>
      <div className="space-y-3">
        {[
          { step: "1", label: "Add your phone number", done: true },
          { step: "2", label: "Configure routing rules", done: true },
          { step: "3", label: "Go live!", done: false },
        ].map((item) => (
          <div key={item.step} className={cn("rounded-xl px-4 py-3 flex items-center gap-3 border transition-colors", item.done ? "bg-emerald-500/10 border-emerald-500/20" : "bg-blue-500/10 border-blue-500/20")}>
            <div className={cn("h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0", item.done ? "bg-emerald-600 text-white" : "bg-blue-600 text-white")}>
              {item.done ? (
                <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3"><path d="M2 6l3 3 5-5" /></svg>
              ) : (
                item.step
              )}
            </div>
            <span className={cn("text-sm font-medium", item.done ? "text-emerald-300" : "text-blue-300")}>{item.label}</span>
          </div>
        ))}
      </div>
      <div className="mt-4 pt-3 border-t border-white/[0.06] text-center">
        <span className="text-[11px] text-[var(--subtle)] font-medium">Average setup time: 5 minutes</span>
      </div>
    </div>
  );
}

const ILLUSTRATIONS: Record<string, React.ReactNode> = {
  sms: <SmsMockup />,
  routing: <RoutingMockup />,
  escalation: <EscalationMockup />,
  dashboard: <DashboardMiniMockup />,
  inbox: <InboxMockup />,
  setup: <SetupMockup />,
};

export default function FeaturesPage() {
  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <Navbar />
      <main>
        <section className="py-20 md:py-28 bg-[var(--section-dark)] relative overflow-hidden">
          <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.5) 1px, transparent 0)", backgroundSize: "32px 32px" }} />
          <div className={cn(CONTAINER, PAGE_PADDING, "text-center max-w-2xl mx-auto relative")}>
            <SectionLabel className="mb-4">Features</SectionLabel>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-[-0.02em] text-[var(--ink)] leading-[1.1]">
              Built for brokerages that can&apos;t afford to miss a lead.
            </h1>
            <p className="mt-5 font-sans text-[var(--muted)] text-base sm:text-lg leading-relaxed max-w-xl mx-auto mb-10">
              Every feature is designed around one goal — making sure your leads get
              responded to, routed, and handed to the right agent before your competition even wakes up.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button href="/signup" variant="primary">
                Get Started
              </Button>
              <Button href="/pricing" variant="ghost">
                See pricing →
              </Button>
            </div>
          </div>
        </section>

        {FEATURES.map((f, i) => {
          const Icon = f.icon;
          return (
            <FadeUp key={f.id} delay={i * 60}>
              <section
                className={cn(
                  "py-20 md:py-28",
                  i % 2 === 0 ? "bg-[var(--white)]" : "bg-[var(--off)]"
                )}
              >
                <div className={cn(CONTAINER, PAGE_PADDING)}>
                  <div
                    className={cn(
                      "grid grid-cols-1 md:grid-cols-2 gap-12 lg:gap-20 items-center",
                      f.illustration === "right" && "md:grid-flow-dense"
                    )}
                  >
                    <div className={f.illustration === "right" ? "md:col-start-2" : ""}>
                      <div className="inline-flex items-center justify-center h-11 w-11 rounded-xl bg-blue-500/10 border border-blue-500/20 mb-5">
                        <Icon className="h-5 w-5 text-blue-400" />
                      </div>
                      <h2 className="font-display font-bold text-[var(--ink)] text-2xl sm:text-3xl tracking-[-0.02em] mb-4 leading-tight">
                        {f.title}
                      </h2>
                      <p className="font-sans text-[var(--muted)] text-base leading-relaxed mb-6 max-w-lg">{f.copy}</p>
                      <div className="flex flex-wrap gap-2">
                        {f.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-white/[0.04] border border-white/[0.08] px-3.5 py-1.5 text-xs font-sans font-medium text-[var(--ink2)] transition-colors hover:border-white/[0.14]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div
                      className={cn(
                        "flex justify-center",
                        f.illustration === "right" ? "md:col-start-1 md:row-start-1" : ""
                      )}
                    >
                      {ILLUSTRATIONS[f.id]}
                    </div>
                  </div>
                </div>
              </section>
            </FadeUp>
          );
        })}

        <FadeUp>
          <CtaBanner />
        </FadeUp>
        <Footer />
      </main>
    </div>
  );
}
