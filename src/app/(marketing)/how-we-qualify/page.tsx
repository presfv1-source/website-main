"use client";

import Link from "next/link";
import {
  MessageSquare,
  BarChart3,
  ShieldCheck,
  GitBranch,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  UserCheck,
  MapPin,
  Clock,
  DollarSign,
  Home,
  Target,
} from "lucide-react";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";
import { FadeUp } from "@/components/marketing/FadeUp";
import { SectionLabel } from "@/components/marketing/SectionLabel";
import { CtaBanner } from "@/components/marketing/CtaBanner";
import { CONTAINER, PAGE_PADDING } from "@/lib/ui";
import { cn } from "@/lib/utils";

const buyerSignals = [
  { icon: UserCheck, label: "Intent confirmed", description: "Buyer, seller, investor, or both" },
  { icon: MapPin, label: "Location captured", description: "City, zip code, or neighborhood" },
  { icon: Clock, label: "Timeline provided", description: "0-3 months, 3-6 months, 6-12 months, etc." },
  { icon: DollarSign, label: "Budget or financing", description: "Pre-approved, cash, working with lender, or budget range" },
  { icon: Home, label: "Not already represented", description: "Confirms they don't already have an agent" },
];

const sellerSignals = [
  { icon: UserCheck, label: "Seller intent confirmed", description: "Selling or both buying and selling" },
  { icon: Home, label: "Property location", description: "Address or neighborhood of listing" },
  { icon: Clock, label: "Timeline captured", description: "When they plan to list" },
  { icon: Target, label: "Motivation captured", description: "Why they're selling (relocating, downsizing, etc.)" },
  { icon: UserCheck, label: "Not already represented", description: "Confirms no existing listing agent" },
];

const scoreComponents = [
  { label: "Timeline urgency", range: "0–30 pts", description: "Sooner timeline = higher score", pct: 30 },
  { label: "Financing readiness", range: "0–25 pts", description: "Pre-approved or cash buyers score highest", pct: 25 },
  { label: "Location specificity", range: "0–15 pts", description: "Zip codes and specific areas score higher than general regions", pct: 15 },
  { label: "Budget clarity", range: "0–15 pts", description: "Numeric budget provided vs. vague range", pct: 15 },
  { label: "Motivation signals", range: "0–10 pts", description: "Clear reason for buying or selling", pct: 10 },
  { label: "Engagement depth", range: "0–10 pts", description: "How many qualifying questions were answered", pct: 10 },
  { label: "Representation check", range: "-10 to 0 pts", description: "Already represented leads are scored down", pct: 0 },
];

const humanReviewTriggers = [
  "Contradictory answers — for example, says \"paying cash\" but later mentions needing a lender",
  "Lead asks about scheduling a showing, booking an appointment, or anything that requires a real person to coordinate",
  "Strong buying or selling intent, but key details still missing after several messages",
  "Very short or vague responses that make it hard to assess readiness",
  "Any situation where the AI can't confidently determine next steps — it marks the lead as needs attention instead of guessing",
];

const routingSteps = [
  {
    step: "1",
    title: "Lead arrives",
    description: "Via SMS, web form, or API integration. AI begins qualifying conversation.",
  },
  {
    step: "2",
    title: "AI qualifies",
    description: "Collects intent, timeline, budget, location, and agent status through natural conversation.",
  },
  {
    step: "3",
    title: "Score calculated",
    description: "0-100 readiness score with confidence rating (Low / Med / High).",
  },
  {
    step: "4",
    title: "Gates checked",
    description: "All required signals must be captured before a lead is considered qualified.",
  },
  {
    step: "5",
    title: "Routed or marked needs attention",
    description: "Qualified leads go to the right agent. Edge cases are marked needs attention for your team to review.",
  },
];

export default function HowItQualifiesPage() {
  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <Navbar />
      <main>
        <section className="pt-16 md:pt-24 pb-12 md:pb-16 bg-[var(--section-dark)]">
          <div className={cn(CONTAINER, PAGE_PADDING, "text-center max-w-2xl mx-auto")}>
            <SectionLabel className="mb-4">Qualification Engine</SectionLabel>
            <h1 className="font-display text-3xl md:text-5xl font-extrabold tracking-[-0.02em] text-[var(--ink)] leading-[1.1]">
              How we decide a lead is{" "}
              <span className="bg-gradient-to-r from-blue-400 to-blue-300 bg-clip-text text-transparent">
                qualified
              </span>
            </h1>
            <p className="mt-5 text-[var(--muted)] text-base sm:text-lg leading-relaxed max-w-lg mx-auto">
              No black boxes. Here&apos;s exactly how LeadHandler scores, qualifies, and routes every lead — so only serious buyers and sellers reach your agents.
            </p>
          </div>
        </section>

        <FadeUp>
          <section className="py-16 md:py-20 bg-[var(--white)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="max-w-4xl mx-auto">
                <div className="flex items-center gap-3.5 mb-10">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-500/15 shadow-sm ring-1 ring-blue-500/20">
                    <MessageSquare className="h-5 w-5 text-blue-400" />
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-2xl tracking-[-0.01em] text-[var(--ink)]">Required Signals</h2>
                    <p className="text-sm text-[var(--muted)]">What the AI must capture before qualifying a lead</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  <div>
                    <h3 className="font-semibold text-[var(--ink)] mb-4 flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-500/20 text-xs font-bold text-blue-300 shadow-sm">B</span>
                      Buyer Signals
                    </h3>
                    <div className="space-y-2.5">
                      {buyerSignals.map((signal) => (
                        <div key={signal.label} className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.04] p-4 transition-all duration-200 hover:bg-white/[0.07] hover:border-blue-500/20">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 ring-1 ring-blue-500/20">
                            <signal.icon className="h-4 w-4 text-blue-400" />
                          </div>
                          <div>
                            <p className="font-medium text-sm text-[var(--ink)]">{signal.label}</p>
                            <p className="text-xs text-[var(--muted)] mt-0.5 leading-relaxed">{signal.description}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="font-semibold text-[var(--ink)] mb-4 flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/20 text-xs font-bold text-emerald-300 shadow-sm">S</span>
                      Seller Signals
                    </h3>
                    <div className="space-y-2.5">
                      {sellerSignals.map((signal) => (
                        <div key={signal.label} className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.04] p-4 transition-all duration-200 hover:bg-white/[0.07] hover:border-emerald-500/20">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 ring-1 ring-emerald-500/20">
                            <signal.icon className="h-4 w-4 text-emerald-400" />
                          </div>
                          <div>
                            <p className="font-medium text-sm text-[var(--ink)]">{signal.label}</p>
                            <p className="text-xs text-[var(--muted)] mt-0.5 leading-relaxed">{signal.description}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-8 rounded-xl border border-blue-500/20 bg-blue-500/[0.06] p-5">
                  <p className="text-sm text-blue-300 leading-relaxed">
                    <strong>All signals required.</strong> A lead isn&apos;t marked qualified until every gate is passed. This prevents premature routing of unvetted leads to your agents.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-16 md:py-20 bg-[var(--off)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="max-w-4xl mx-auto">
                <div className="flex items-center gap-3.5 mb-10">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-purple-500/15 shadow-sm ring-1 ring-purple-500/20">
                    <BarChart3 className="h-5 w-5 text-purple-400" />
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-2xl tracking-[-0.01em] text-[var(--ink)]">Readiness Scoring (0–100)</h2>
                    <p className="text-sm text-[var(--muted)]">How the numerical score is calculated</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {scoreComponents.map((comp) => (
                    <div key={comp.label} className="rounded-xl border border-white/[0.08] bg-white/[0.04] p-4 flex items-start gap-3 transition-all duration-200 hover:bg-white/[0.07] hover:border-purple-500/20">
                      <span className="shrink-0 mt-0.5 inline-flex items-center rounded-lg bg-purple-500/15 px-2.5 py-1 text-xs font-bold text-purple-300 font-mono ring-1 ring-purple-500/20">
                        {comp.range}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm text-[var(--ink)]">{comp.label}</p>
                        <p className="text-xs text-[var(--muted)] mt-0.5 leading-relaxed">{comp.description}</p>
                        {comp.pct > 0 && (
                          <div className="mt-2 h-1.5 rounded-full bg-purple-500/10 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-purple-400 to-purple-500"
                              style={{ width: `${(comp.pct / 30) * 100}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-10 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="rounded-2xl border border-red-500/20 bg-red-500/[0.06] p-6 text-center">
                    <div className="text-3xl font-extrabold text-red-400 mb-1 tracking-tight">0–39</div>
                    <div className="text-xs font-semibold text-[var(--muted)] uppercase tracking-wide">Low Readiness</div>
                    <p className="text-xs text-[var(--subtle)] mt-2 leading-relaxed">AI continues nurturing</p>
                  </div>
                  <div className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.06] p-6 text-center">
                    <div className="text-3xl font-extrabold text-amber-400 mb-1 tracking-tight">40–59</div>
                    <div className="text-xs font-semibold text-[var(--muted)] uppercase tracking-wide">Medium Readiness</div>
                    <p className="text-xs text-[var(--subtle)] mt-2 leading-relaxed">May be marked needs attention</p>
                  </div>
                  <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.06] p-6 text-center ring-2 ring-emerald-500/20">
                    <div className="text-3xl font-extrabold text-emerald-400 mb-1 tracking-tight">60–100</div>
                    <div className="text-xs font-semibold text-[var(--muted)] uppercase tracking-wide">High Readiness</div>
                    <p className="text-xs text-[var(--subtle)] mt-2 leading-relaxed">Qualified &amp; routed to agent</p>
                  </div>
                </div>

                <div className="mt-8 rounded-xl border border-purple-500/20 bg-purple-500/[0.06] p-5">
                  <p className="text-sm text-purple-300 leading-relaxed">
                    <strong>Score alone isn&apos;t enough.</strong> Even a score of 80+ won&apos;t qualify a lead if required gates (intent, location, timeline) haven&apos;t been captured.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-16 md:py-20 bg-[var(--white)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="max-w-4xl mx-auto">
                <div className="flex items-center gap-3.5 mb-10">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 shadow-sm ring-1 ring-amber-500/20">
                    <ShieldCheck className="h-5 w-5 text-amber-400" />
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-2xl tracking-[-0.01em] text-[var(--ink)]">When Your Team Gets Looped In</h2>
                    <p className="text-sm text-[var(--muted)]">Some things are best handled by a real person</p>
                  </div>
                </div>

                <p className="text-[var(--muted)] text-sm leading-relaxed mb-6 max-w-2xl">
                  The AI handles qualification, but some situations genuinely need a person — like scheduling a showing or answering property-specific questions. When that happens, your team gets notified immediately.
                </p>

                <div className="space-y-2.5">
                  {humanReviewTriggers.map((trigger, i) => (
                    <div key={i} className="flex items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-4 transition-all duration-200 hover:bg-amber-500/[0.1]">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 mt-0.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                      </div>
                      <p className="text-sm text-[var(--ink)] leading-relaxed">{trigger}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-8 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-5">
                  <p className="text-sm text-amber-300 leading-relaxed">
                    <strong>Your team stays in control.</strong> Leads marked needs attention appear in your dashboard with the specific reason so you can make the final call.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-16 md:py-20 bg-[var(--off)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="max-w-4xl mx-auto">
                <div className="flex items-center gap-3.5 mb-10">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 shadow-sm ring-1 ring-emerald-500/20">
                    <GitBranch className="h-5 w-5 text-emerald-400" />
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-2xl tracking-[-0.01em] text-[var(--ink)]">Routing Logic</h2>
                    <p className="text-sm text-[var(--muted)]">How qualified leads get to the right agent</p>
                  </div>
                </div>

                <div className="space-y-0">
                  {routingSteps.map((step, i) => (
                    <div key={step.step} className="flex items-start gap-4">
                      <div className="flex flex-col items-center">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-sm font-bold text-emerald-300 shadow-sm ring-1 ring-emerald-500/20">
                          {step.step}
                        </div>
                        {i < routingSteps.length - 1 && (
                          <div className="w-px h-8 bg-gradient-to-b from-emerald-500/30 to-emerald-500/10 mt-1" />
                        )}
                      </div>
                      <div className="rounded-xl border border-white/[0.08] bg-white/[0.04] p-4 flex-1 mb-2 transition-all duration-200 hover:bg-white/[0.07] hover:border-emerald-500/20">
                        <p className="font-medium text-sm text-[var(--ink)]">{step.title}</p>
                        <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed">{step.description}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-8 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] p-5">
                  <p className="text-sm text-emerald-300 leading-relaxed">
                    <strong>Configurable routing rules.</strong> Route by area, lead type, agent availability, or round-robin. Set up in minutes from your dashboard.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-16 md:py-24 bg-[var(--white)]">
            <div className={cn(CONTAINER, PAGE_PADDING, "text-center max-w-2xl mx-auto")}>
              <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 shadow-sm ring-1 ring-emerald-500/20 mb-5">
                <CheckCircle2 className="h-7 w-7 text-emerald-400" />
              </div>
              <h2 className="font-display font-bold text-2xl md:text-3xl tracking-[-0.01em] text-[var(--ink)] mb-3">
                Built for broker confidence
              </h2>
              <p className="text-[var(--muted)] text-sm sm:text-base leading-relaxed mb-8 max-w-md mx-auto">
                Every qualification decision is explainable. Your agents see why a lead was scored the way it was, what signals were captured, and what&apos;s still missing.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <Link
                  href="/signup"
                  className="mkt-btn-primary gap-2"
                >
                  Get Started
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/contact"
                  className="mkt-btn-secondary"
                >
                  Talk to Sales
                </Link>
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
