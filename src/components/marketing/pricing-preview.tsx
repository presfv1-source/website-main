"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Sparkles, Loader2 } from "lucide-react";
import { PRICING_PLANS } from "@/lib/marketingContent";

export function PricingPreview() {
  const plans = PRICING_PLANS.slice(0, 2);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleBuyNow() {
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/checkout/public", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; url?: string; error?: string };
      if (!res.ok || !data.success || !data.url) {
        setError(data.error || "Could not start checkout. Please try again.");
        setLoading(false);
        return;
      }
      window.location.href = data.url;
    } catch {
      setError("Network error. Please try again.");
      setLoading(false);
    }
  }

  return (
    <section
      id="pricing"
      className="py-24 md:py-32 px-4 sm:px-8 bg-white"
      aria-labelledby="pricing-heading"
    >
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-14">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
            Pricing
          </p>
          <h2
            id="pricing-heading"
            className="text-3xl sm:text-4xl lg:text-[48px] tracking-[-0.02em] text-slate-900 max-w-2xl mx-auto leading-[1.08]"
            style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', Georgia, serif)" }}
          >
            One plan. Everything included.{" "}
            <span className="text-slate-400">No surprises.</span>
          </h2>
          <p className="text-[15px] text-slate-500 mt-5 max-w-lg mx-auto leading-relaxed">
            LeadHandler is priced like revenue infrastructure, not a lightweight texting tool. For brokerages already spending on online leads, better speed-to-lead and cleaner handoffs can justify the investment quickly.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-4xl mx-auto">
          {plans.map((plan) => {
            const isPopular = plan.primary;
            return (
              <div
                key={plan.id}
                className={`relative rounded-2xl overflow-hidden transition-all duration-300 hover:-translate-y-[2px] ${
                  isPopular
                    ? "bg-white border-2 border-blue-500 shadow-xl shadow-blue-500/10"
                    : "bg-white border border-slate-200 hover:border-slate-300 hover:shadow-lg"
                }`}
              >
                {isPopular && (
                  <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-lg shadow-blue-500/20">
                      <Sparkles className="h-3 w-3" />
                      Recommended
                    </span>
                  </div>
                )}
                <div className={`p-7 sm:p-8 ${isPopular ? "pt-9" : ""}`}>
                  <h3 className="font-semibold text-lg text-slate-900 mb-1">{plan.name}</h3>
                  <div className="flex items-baseline gap-1 mb-1">
                    <span className="text-4xl font-bold text-slate-900 tracking-tight">
                      {plan.price ? `$${plan.price.toLocaleString()}` : "Custom"}
                    </span>
                    {plan.price && <span className="text-slate-400 text-sm">/mo</span>}
                  </div>
                  {plan.price && (
                    <p className="text-[12px] italic text-slate-400 mb-5">
                      Often less than the monthly cost of a full-time ISA setup
                    </p>
                  )}
                  {!plan.price && (
                    <p className="text-[12px] italic text-slate-400 mb-5">
                      Tailored to your brokerage
                    </p>
                  )}
                  <p className="text-[14px] text-slate-500 mb-6 leading-[1.7]">
                    {plan.description}
                  </p>
                  <ul className="space-y-3 mb-7">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5 text-[14px] text-slate-600">
                        <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-50 border border-emerald-200">
                          <Check className="h-3 w-3 text-emerald-600" />
                        </div>
                        {f}
                      </li>
                    ))}
                  </ul>
                  {isPopular ? (
                    <button
                      type="button"
                      onClick={handleBuyNow}
                      disabled={loading}
                      className="flex items-center justify-center w-full rounded-xl min-h-[48px] text-sm font-semibold transition-all duration-200 bg-blue-600 text-white hover:bg-blue-700 shadow-lg shadow-blue-500/15 disabled:opacity-70 disabled:cursor-not-allowed"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Starting checkout…
                        </>
                      ) : (
                        "Buy Now"
                      )}
                    </button>
                  ) : (
                    <Link
                      href={plan.href}
                      className="flex items-center justify-center w-full rounded-xl min-h-[48px] text-sm font-semibold no-underline transition-all duration-200 bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200"
                    >
                      {plan.cta}
                    </Link>
                  )}
                  {isPopular && error && (
                    <p className="mt-3 text-xs text-red-600 text-center">{error}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="text-center mt-8">
          <Link
            href="/pricing"
            className="text-sm text-slate-400 hover:text-slate-600 transition-colors duration-200 no-underline"
          >
            View full pricing & feature comparison
          </Link>
        </p>
      </div>
    </section>
  );
}
