"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Sparkles, ArrowRight } from "lucide-react";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";
import { CtaBanner } from "@/components/marketing/CtaBanner";
import { FadeUp } from "@/components/marketing/FadeUp";
import { SectionLabel } from "@/components/marketing/SectionLabel";
import { CONTAINER, PAGE_PADDING } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { PRICING_PLANS, PRICING_COMPARISON, SEAT_PRICING } from "@/lib/marketingContent";

const PLANS = PRICING_PLANS.map((p) => ({
  id: p.id,
  name: p.name,
  badge: p.badge,
  price: p.price,
  period: p.period,
  description: p.description,
  features: p.features,
  featured: p.primary ?? false,
  cta: p.cta,
  href: p.href,
}));


const FAQ_ITEMS = [
  {
    q: "How do I get started?",
    a: "Book a demo and we'll map your lead sources, routing rules, texting setup, and launch checklist. Many brokerages can move quickly, but live messaging depends on provider and compliance readiness.",
  },
  {
    q: "What's included in the 5 agent seats?",
    a: `The $${SEAT_PRICING.baseFee.toLocaleString()}/mo base includes ${SEAT_PRICING.includedSeats} agent seats. Additional agents are $${SEAT_PRICING.perAdditionalSeatFee}/mo each. All agents get the same full feature set.`,
  },
  {
    q: "How many leads can I handle?",
    a: "Pricing is based on agent seats, not lead volume. High-volume brokerages may need custom messaging, voice, or support terms.",
  },
  {
    q: "Do I need technical setup?",
    a: "No. There's nothing to install, no code to write, and no IT department needed. We handle the infrastructure.",
  },
  {
    q: "Is there a discount for annual billing?",
    a: `Yes — pay annually and get ${SEAT_PRICING.annualDiscountMonths} months free. That's 10 months for the price of 12.`,
  },
  {
    q: "Do you offer refunds?",
    a: "We offer refunds on a case-by-case basis. Contact us if you're not satisfied.",
  },
];

function FaqItem({
  question,
  answer,
  open,
  onToggle,
}: {
  question: string;
  answer: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="border-b border-white/[0.06] last:border-0">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-4 py-5 text-left font-sans group"
      >
        <span className="font-medium text-[var(--ink)] group-hover:text-blue-400 transition-colors">{question}</span>
        <ChevronDown
          className={cn("h-5 w-5 shrink-0 text-[var(--subtle)] transition-all duration-300", open && "rotate-180 text-blue-400")}
          aria-hidden
        />
      </button>
      <div
        className={cn(
          "overflow-hidden transition-all duration-300",
          open ? "max-h-40 opacity-100 pb-5" : "max-h-0 opacity-0"
        )}
      >
        <p className="font-sans text-[var(--muted)] text-sm leading-relaxed pr-8">{answer}</p>
      </div>
    </div>
  );
}

export default function PricingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <Navbar />
      <main>
        <section className="pt-16 md:pt-24 pb-8 md:pb-10 bg-[var(--section-dark)]">
          <div className={cn(CONTAINER, PAGE_PADDING, "text-center max-w-2xl mx-auto")}>
            <SectionLabel className="mb-4">Pricing</SectionLabel>
            <h1 className="font-display text-3xl sm:text-4xl md:text-[2.75rem] font-extrabold tracking-[-0.02em] text-[var(--ink)] leading-[1.15]">
              One plan. Everything included.
            </h1>
            <p className="mt-4 text-[var(--muted)] text-base sm:text-lg leading-relaxed max-w-md mx-auto">
              Base brokerage pricing with clear per-agent expansion. No cheap plan maze.
            </p>
          </div>
        </section>

        <FadeUp>
          <section className="pt-0 pb-16 md:pb-24 bg-[var(--white)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 lg:gap-6 max-w-4xl mx-auto items-start">
                {PLANS.map((plan) => {
                  const isEnterprise = plan.price == null;
                  return (
                    <div
                      key={plan.id}
                      className={cn(
                        "rounded-2xl p-6 sm:p-8 flex flex-col relative overflow-hidden transition-all duration-300",
                        plan.featured
                          ? "bg-gradient-to-b from-blue-600 via-blue-700 to-indigo-800 text-white shadow-xl shadow-blue-600/20 ring-1 ring-blue-500/30 md:scale-[1.02] z-10"
                          : "bg-white/[0.04] border border-white/[0.08] backdrop-blur-sm hover:bg-white/[0.07] hover:-translate-y-[2px]"
                      )}
                    >
                      {plan.badge && (
                        <div className="mb-4">
                          <span className={cn(
                            "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold border",
                            plan.featured
                              ? "bg-white/15 backdrop-blur-sm text-white border-white/20"
                              : "bg-blue-500/10 text-blue-400 border-blue-500/20"
                          )}>
                            <Sparkles className="h-3 w-3" />
                            {plan.badge}
                          </span>
                        </div>
                      )}
                      <div>
                        <h2 className={cn(
                          "font-display font-semibold text-lg mb-1",
                          plan.featured ? "text-blue-100" : "text-[var(--muted)]"
                        )}>
                          {plan.name}
                        </h2>
                        <div className="flex items-baseline gap-1.5 mb-2 flex-wrap">
                          {isEnterprise ? (
                            <span className={cn(
                              "font-display text-3xl sm:text-4xl font-bold",
                              plan.featured ? "text-white" : "text-[var(--ink)]"
                            )}>Custom</span>
                          ) : (
                            <>
                              <span className={cn(
                                "font-display text-4xl sm:text-5xl font-bold tracking-tight",
                                plan.featured ? "text-white" : "text-[var(--ink)]"
                              )}>
                                ${plan.price?.toLocaleString()}
                              </span>
                              <span className={cn(
                                "font-sans text-sm",
                                plan.featured ? "text-blue-200" : "text-[var(--muted)]"
                              )}>/mo</span>
                            </>
                          )}
                        </div>
                        {plan.id === "pro" && (
                          <p className="text-xs italic text-blue-200/80 mb-4">
                            Includes {SEAT_PRICING.includedSeats} agent seats · ${SEAT_PRICING.perAdditionalSeatFee}/mo per additional
                          </p>
                        )}
                        <p className={cn(
                          "font-sans text-sm mb-6 leading-relaxed",
                          plan.featured ? "text-blue-100/90" : "text-[var(--muted)]"
                        )}>
                          {plan.description}
                        </p>
                        <ul className="space-y-3 mb-8 flex-1">
                          {plan.features.map((f) => (
                            <li key={f} className={cn(
                              "flex items-start gap-2.5 text-sm font-sans",
                              plan.featured ? "text-blue-50" : "text-[var(--muted)]"
                            )}>
                              <div className={cn(
                                "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
                                plan.featured ? "bg-white/15" : "bg-emerald-500/15"
                              )}>
                                <Check className={cn(
                                  "h-3 w-3",
                                  plan.featured ? "text-white" : "text-emerald-400"
                                )} aria-hidden />
                              </div>
                              {f}
                            </li>
                          ))}
                        </ul>
                        <Link
                          href={plan.href}
                          className={cn(
                            "inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3.5 font-sans font-semibold min-h-[48px] w-full transition-all duration-200",
                            plan.featured
                              ? "bg-white text-blue-700 hover:bg-blue-50 shadow-lg shadow-black/10"
                              : "border-2 border-white/[0.14] text-[var(--ink)] hover:bg-white/[0.06] hover:border-white/[0.25]"
                          )}
                        >
                          {plan.cta}
                          <ArrowRight className="h-4 w-4" aria-hidden />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-16 md:py-24 bg-[var(--off)] border-t border-white/[0.06]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="text-center mb-10">
                <SectionLabel>Compare Plans</SectionLabel>
                <h2 className="font-display font-bold text-[var(--ink)] text-2xl sm:text-3xl tracking-[-0.02em]">
                  Compare Pro and Enterprise
                </h2>
              </div>
              <div className="max-w-3xl mx-auto overflow-x-auto overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03]">
                <table className="w-full text-left font-sans text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.06] bg-white/[0.04]">
                      <th className="px-5 py-4 font-semibold text-[var(--ink)]">Feature</th>
                      <th className="px-5 py-4 font-semibold text-blue-400">Pro</th>
                      <th className="px-5 py-4 font-semibold text-[var(--ink)]">Enterprise</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PRICING_COMPARISON.map((row, i) => {
                      const renderCell = (value: string) => {
                        if (value === "✓") {
                          return (
                            <div className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15">
                              <Check className="h-3 w-3 text-emerald-400" aria-hidden />
                            </div>
                          );
                        } else if (value === "—") {
                          return <span className="text-[var(--subtle)]">—</span>;
                        } else {
                          return <span className="text-[var(--ink)] font-medium">{value}</span>;
                        }
                      };

                      return (
                        <tr
                          key={row.feature}
                          className={cn(
                            "border-b border-white/[0.06] last:border-0 transition-colors",
                            i % 2 === 1 ? "bg-white/[0.02]" : ""
                          )}
                        >
                          <td className="px-5 py-3.5 text-[var(--muted)] font-medium">{row.feature}</td>
                          <td className="px-5 py-3.5">{renderCell(row.pro)}</td>
                          <td className="px-5 py-3.5">{renderCell(row.enterprise)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-16 md:py-24 bg-[var(--white)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="text-center mb-10">
                <SectionLabel>FAQ</SectionLabel>
                <h2 className="font-display font-bold text-[var(--ink)] text-2xl sm:text-3xl tracking-[-0.02em]">
                  Common questions
                </h2>
              </div>
              <div className="max-w-2xl mx-auto rounded-2xl border border-white/[0.08] bg-white/[0.03] p-6 sm:p-8">
                {FAQ_ITEMS.map((item, i) => (
                  <FaqItem
                    key={item.q}
                    question={item.q}
                    answer={item.a}
                    open={openFaq === i}
                    onToggle={() => setOpenFaq(openFaq === i ? null : i)}
                  />
                ))}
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
