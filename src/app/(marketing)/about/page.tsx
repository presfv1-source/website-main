"use client";

import Link from "next/link";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";
import { CtaBanner } from "@/components/marketing/CtaBanner";
import { FadeUp } from "@/components/marketing/FadeUp";
import { SectionLabel } from "@/components/marketing/SectionLabel";
import { CONTAINER, PAGE_PADDING } from "@/lib/ui";
import { cn } from "@/lib/utils";

const DIFFERENTIATORS = [
  {
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
      </svg>
    ),
    title: "Sub-60-second response times",
    body: "Every lead gets an intelligent, personalized SMS reply within seconds — not hours. Speed-to-lead is the single biggest factor in conversion, and we treat it as non-negotiable.",
  },
  {
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
      </svg>
    ),
    title: "Purpose-built for brokerages",
    body: "Not a generic CRM you have to customize for months. Not a chatbot bolted onto a platform that doesn't understand real estate. Built from day one for how broker-owners actually run their teams.",
  },
  {
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
      </svg>
    ),
    title: "Full visibility for broker-owners",
    body: "See every lead, every response, and every agent interaction in one dashboard. Know exactly what's happening in your pipeline without chasing down updates from your team.",
  },
  {
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
    title: "Smart handoff, not random assignment",
    body: "LeadHandler gives brokers structured qualification, routing, and handoff visibility in one premium plan. Leads can route by round-robin, broker-only, or custom rules.",
  },
  {
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
      </svg>
    ),
    title: "Honest, transparent pricing",
    body: "No hidden fees, no per-seat surprises, no contracts. You know exactly what you're paying for. We earn your business every month.",
  },
  {
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
      </svg>
    ),
    title: "AI that assists, not replaces",
    body: "Our AI handles the initial qualification and response so your agents can focus on closing. It's an assistant for your team, not a replacement. Agents stay in control.",
  },
];

const APPROACH_STEPS = [
  {
    number: "01",
    title: "Listen to brokers first",
    body: "Every feature starts with a real conversation with a real broker-owner. We don't build based on assumptions — we build based on what's actually losing you deals.",
  },
  {
    number: "02",
    title: "Ship fast, iterate faster",
    body: "We release early, measure what works, and improve constantly. Our customers have direct access to our team and their feedback shapes the product weekly.",
  },
  {
    number: "03",
    title: "Keep it simple",
    body: "No feature bloat. No 200-page setup guides. If a tool needs a training course, it's built wrong. LeadHandler works out of the box in under 15 minutes.",
  },
];

export default function AboutPage() {
  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <Navbar />
      <main>
        <section className="py-16 md:py-24 bg-[var(--off)]">
          <div className={cn(CONTAINER, PAGE_PADDING, "text-center max-w-3xl mx-auto")}>
            <SectionLabel className="mb-3">About Us</SectionLabel>
            <h1 className="text-3xl md:text-5xl font-extrabold tracking-[-0.5px] text-[var(--ink)] mb-6">
              We built the tool we wished existed.
            </h1>
            <p className="font-sans text-[var(--muted)] text-lg md:text-xl leading-relaxed max-w-2xl mx-auto">
              LeadHandler.ai was born out of frustration with watching great leads die in brokerages that deserved better.
            </p>
          </div>
        </section>

        <FadeUp>
          <section className="py-16 md:py-24 bg-[var(--white)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="max-w-3xl mx-auto">
                <SectionLabel className="mb-3">Why We Built This</SectionLabel>
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-[var(--ink)] mb-8 tracking-tight">
                  The problem is simple. The cost is enormous.
                </h2>
                <div className="font-sans text-[var(--muted)] leading-relaxed space-y-6 text-base">
                  <p>
                    A lead comes in from Zillow, Realtor.com, or your website. It sits in an inbox. Maybe someone sees it
                    in 20 minutes. Maybe an hour. Maybe never. By then, that buyer has already heard back from three other
                    brokerages and picked one.
                  </p>
                  <p>
                    This isn&apos;t a technology problem — it&apos;s an operational one. Brokerages have agents, they have leads,
                    but they don&apos;t have a reliable system connecting the two in real time. The tools that exist are either
                    bloated enterprise CRMs that take months to configure, or lightweight apps that don&apos;t understand how
                    real estate teams actually operate.
                  </p>
                  <p>
                    We saw this pattern play out across dozens of brokerages. Great teams losing
                    great deals because of a 15-minute gap. So we built something different: a focused, AI-powered
                    intake system that responds instantly, qualifies intelligently, and routes leads to the right agent
                    automatically.
                  </p>
                  <p>
                    No bloat. No six-month implementation. Just the core problem, solved well.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-16 md:py-24 bg-[var(--off)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="max-w-3xl mx-auto mb-12">
                <SectionLabel className="mb-3">Our Approach</SectionLabel>
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-[var(--ink)] mb-4 tracking-tight">
                  How we build — and why it matters.
                </h2>
                <p className="font-sans text-[var(--muted)] text-lg leading-relaxed">
                  We&apos;re not trying to build the everything-platform. We&apos;re building the one tool every brokerage actually needs, and making it excellent.
                </p>
              </div>
              <div className="max-w-3xl mx-auto space-y-8">
                {APPROACH_STEPS.map((step) => (
                  <div
                    key={step.number}
                    className="flex gap-6 items-start"
                  >
                    <div className="flex-shrink-0 w-12 h-12 rounded-xl bg-blue-600 text-white font-display font-bold text-sm flex items-center justify-center">
                      {step.number}
                    </div>
                    <div>
                      <h3 className="font-display font-semibold text-[var(--ink)] text-lg mb-1">
                        {step.title}
                      </h3>
                      <p className="font-sans text-[var(--muted)] text-sm leading-relaxed">
                        {step.body}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-16 md:py-24 bg-[var(--white)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="text-center max-w-3xl mx-auto mb-12">
                <SectionLabel className="mb-3">What Makes Us Different</SectionLabel>
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-[var(--ink)] mb-4 tracking-tight">
                  Six things we get right that others don&apos;t.
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
                {DIFFERENTIATORS.map((d) => (
                  <div
                    key={d.title}
                    className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-6 sm:p-8 transition-all hover:bg-white/[0.07] hover:border-white/[0.14]"
                  >
                    <div className="w-10 h-10 rounded-lg bg-blue-500/15 text-blue-400 flex items-center justify-center mb-4">
                      {d.icon}
                    </div>
                    <h3 className="font-display font-semibold text-[var(--ink)] text-lg mb-2">
                      {d.title}
                    </h3>
                    <p className="font-sans text-[var(--muted)] text-sm leading-relaxed">
                      {d.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-16 md:py-24 bg-[var(--off)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="max-w-3xl mx-auto text-center">
                <SectionLabel className="mb-3">Our Team</SectionLabel>
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-[var(--ink)] mb-6 tracking-tight">
                  Small team. Big mission.
                </h2>
                <p className="font-sans text-[var(--muted)] text-lg leading-relaxed mb-10">
                  LeadHandler.ai is built by a small, focused team. We combine deep real estate
                  industry knowledge with modern AI and engineering to build tools that actually solve problems
                  brokerages face every day.
                </p>
                <div className="inline-flex flex-col items-center">
                  <div className="w-20 h-20 rounded-full bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-white text-2xl font-bold mb-4">
                    LH
                  </div>
                  <p className="font-display font-semibold text-[var(--ink)] text-lg">
                    LeadHandler Team
                  </p>
                  <p className="font-sans text-[var(--muted)] text-sm">
                    United States
                  </p>
                </div>
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-16 md:py-24 bg-[var(--white)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="max-w-3xl mx-auto text-center">
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-[var(--ink)] mb-4 tracking-tight">
                  Proven by brokerages. Ready to scale.
                </h2>
                <p className="font-sans text-[var(--muted)] text-lg leading-relaxed">
                  We started by solving lead response for brokerages in one of the most competitive markets
                  in the country. Now we&apos;re bringing the same speed and simplicity to brokerages everywhere.
                </p>
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <CtaBanner />
        </FadeUp>
        <Footer />
      </main>
    </div>
  );
}
