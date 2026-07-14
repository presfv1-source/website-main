"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { Calculator, ChevronDown, Info, AlertTriangle } from "lucide-react";

const PRESETS = [
  { label: "Small Team", leads: 50 },
  { label: "Growing", leads: 150 },
  { label: "Mid-Size", leads: 500 },
  { label: "Large", leads: 2000 },
];

const INDUSTRY_CONTACT_RATE = 0.22;
const PROJECTED_CONTACT_RATE = 0.72;
const CLOSE_RATE_LIFT = 1.2;
const PLATFORM_COST = 2000;

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return reduced;
}

function useCountUp(target: number, duration = 500, skipAnimation = false) {
  const [value, setValue] = useState(target);
  const frameRef = useRef<number | undefined>(undefined);
  const startRef = useRef<number | undefined>(undefined);
  const fromRef = useRef(target);

  useEffect(() => {
    if (skipAnimation) {
      setValue(target);
      return;
    }
    fromRef.current = value;
    startRef.current = undefined;

    function tick(ts: number) {
      if (startRef.current === undefined) startRef.current = ts;
      const elapsed = ts - startRef.current;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(fromRef.current + (target - fromRef.current) * eased);
      if (progress < 1) {
        frameRef.current = requestAnimationFrame(tick);
      } else {
        setValue(target);
      }
    }

    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, duration, skipAnimation]);

  return value;
}

function AnimatedNumber({
  value,
  prefix = "",
  suffix = "",
  decimals = 0,
  skipAnimation = false,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  skipAnimation?: boolean;
}) {
  const animated = useCountUp(value, 500, skipAnimation);

  const formatted =
    decimals > 0
      ? animated.toFixed(decimals)
      : animated >= 1000
        ? Math.round(animated).toLocaleString("en-US")
        : Math.round(animated).toString();

  return (
    <span>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

export function RoiCalculator() {
  const [activePreset, setActivePreset] = useState(1);
  const [customInput, setCustomInput] = useState("");
  const [isCustom, setIsCustom] = useState(false);
  const [closeRate, setCloseRate] = useState("2");
  const [avgCommission, setAvgCommission] = useState("8000");
  const [showMethodology, setShowMethodology] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  const leads = isCustom
    ? Math.max(0, Math.min(100000, parseInt(customInput, 10) || 0))
    : PRESETS[activePreset].leads;

  const parsedCloseRate = Math.max(0, Math.min(100, parseFloat(closeRate) || 2)) / 100;
  const parsedCommission = Math.max(0, Math.min(500000, parseInt(avgCommission, 10) || 8000));

  const projectedCloseRate = Math.min(1, parsedCloseRate * CLOSE_RATE_LIFT);

  const currentClosings = leads * INDUSTRY_CONTACT_RATE * parsedCloseRate;
  const projectedClosings = leads * PROJECTED_CONTACT_RATE * projectedCloseRate;
  const additionalClosings = Math.max(0, projectedClosings - currentClosings);

  const currentConversations = leads * INDUSTRY_CONTACT_RATE;
  const projectedConversations = leads * PROJECTED_CONTACT_RATE;
  const additionalConversations = Math.max(0, projectedConversations - currentConversations);

  const additionalGrossCommission = additionalClosings * parsedCommission;
  const netMonthly = additionalGrossCommission - PLATFORM_COST;
  const annualImpact = netMonthly * 12;
  const roiMultiple = PLATFORM_COST > 0 ? additionalGrossCommission / PLATFORM_COST : 0;

  const handlePresetClick = useCallback((idx: number) => {
    setActivePreset(idx);
    setIsCustom(false);
    setCustomInput("");
  }, []);

  const handleCustomChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/[^0-9]/g, "");
    setCustomInput(val);
    setIsCustom(true);
  }, []);

  return (
    <section
      id="roi"
      className="py-24 md:py-32 px-4 sm:px-8 bg-white"
      aria-labelledby="roi-heading"
    >
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-12">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
            Revenue impact
          </p>
          <h2
            id="roi-heading"
            className="text-3xl sm:text-4xl lg:text-[48px] font-normal tracking-[-0.02em] text-slate-900 max-w-3xl mx-auto leading-[1.08]"
            style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
          >
            What bad lead handling is costing{" "}
            <span className="text-slate-400">your brokerage every month</span>
          </h2>
          <p className="text-[15px] text-slate-500 max-w-[560px] mx-auto leading-[1.7] mt-5">
            Plug in your numbers. See how much commission you&apos;re leaving on the table with slow response times â€” and what changes when first response gets dramatically faster and follow-up becomes more structured.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-2">
            <div className="p-6 sm:p-8 lg:border-r border-slate-200">
              <div className="flex items-center gap-2.5 mb-6">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50">
                  <Calculator className="h-4.5 w-4.5 text-blue-600" strokeWidth={1.8} />
                </div>
                <span className="text-[14px] font-semibold text-slate-700">Your numbers</span>
              </div>

              <div className="space-y-5">
                <div>
                  <label className="text-[11px] text-slate-500 font-semibold uppercase tracking-[0.08em] mb-2.5 block">
                    Monthly online leads
                  </label>
                  <div className="flex flex-wrap gap-2 mb-2.5">
                    {PRESETS.map((p, i) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => handlePresetClick(i)}
                        className={`px-4 py-2 rounded-lg text-[12px] font-medium transition-all duration-200 ${
                          !isCustom && activePreset === i
                            ? "bg-blue-600 text-white shadow-lg shadow-blue-500/20"
                            : "bg-slate-50 border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                        }`}
                      >
                        {p.leads.toLocaleString()}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="custom-leads" className="text-[10px] text-slate-400 font-medium">Custom:</label>
                    <input
                      id="custom-leads"
                      type="text"
                      inputMode="numeric"
                      value={customInput}
                      onChange={handleCustomChange}
                      onFocus={() => setIsCustom(true)}
                      placeholder="leads/mo"
                      aria-label="Custom monthly lead count"
                      className="w-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-900 placeholder:text-slate-300 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="close-rate" className="text-[11px] text-slate-500 font-semibold uppercase tracking-[0.08em] mb-2 block">
                      Close rate (%)
                    </label>
                    <input
                      id="close-rate"
                      type="text"
                      inputMode="decimal"
                      value={closeRate}
                      onChange={(e) => setCloseRate(e.target.value.replace(/[^0-9.]/g, ""))}
                      placeholder="2"
                      aria-label="Current lead-to-close rate percentage"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-[13px] text-slate-900 placeholder:text-slate-300 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-all"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">Industry avg: 1.5â€“4%</p>
                  </div>
                  <div>
                    <label htmlFor="avg-commission" className="text-[11px] text-slate-500 font-semibold uppercase tracking-[0.08em] mb-2 block">
                      Avg commission ($)
                    </label>
                    <input
                      id="avg-commission"
                      type="text"
                      inputMode="numeric"
                      value={avgCommission}
                      onChange={(e) => setAvgCommission(e.target.value.replace(/[^0-9]/g, ""))}
                      placeholder="8000"
                      aria-label="Average commission per closing"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-[13px] text-slate-900 placeholder:text-slate-300 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-all"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">Platform cost</span>
                    <span className="text-[14px] font-bold text-slate-700">${PLATFORM_COST.toLocaleString()}/mo</span>
                  </div>
                  <p className="text-[10px] text-slate-400">LeadHandler Pro Â· 5 agents included Â· $397/mo per additional</p>
                </div>
              </div>
            </div>

            <div className="p-6 sm:p-8 bg-slate-50/50">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 mb-5">
                Estimated monthly impact
              </p>

              <div className="space-y-3 mb-6">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400 mb-1">
                      Additional conversations
                    </p>
                    <p className="text-2xl font-bold text-slate-900 tracking-tight">
                      +<AnimatedNumber value={additionalConversations} decimals={0} skipAnimation={reducedMotion} />
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400 mb-1">
                      Projected additional closings
                    </p>
                    <p className="text-2xl font-bold text-emerald-600 tracking-tight">
                      +<AnimatedNumber value={additionalClosings} decimals={1} skipAnimation={reducedMotion} />
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-600 mb-1">
                    Projected commission impact / month
                  </p>
                  <p className="text-3xl font-bold text-emerald-700 tracking-tight">
                    <AnimatedNumber value={additionalGrossCommission} prefix="$" skipAnimation={reducedMotion} />
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-blue-500 mb-1">
                      Net monthly
                    </p>
                    <p className="text-lg font-bold text-blue-700 tracking-tight">
                      <AnimatedNumber value={netMonthly} prefix="$" skipAnimation={reducedMotion} />
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-slate-400 mb-1">
                      Annual impact
                    </p>
                    <p className="text-lg font-bold text-slate-900 tracking-tight">
                      <AnimatedNumber value={annualImpact} prefix="$" skipAnimation={reducedMotion} />
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-slate-400 mb-1">
                      ROI
                    </p>
                    <p className="text-lg font-bold text-slate-900 tracking-tight">
                      <AnimatedNumber value={roiMultiple} decimals={1} skipAnimation={reducedMotion} />x
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex justify-center">
                <Link
                  href="/book"
                  className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-6 py-3 text-[14px] font-semibold text-white no-underline transition-all duration-200 hover:bg-blue-700 shadow-lg shadow-blue-600/20"
                >
                  Book a Demo
                </Link>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-3 w-3 text-slate-400 mt-0.5 shrink-0" strokeWidth={1.6} />
              <p className="text-[10px] text-slate-500 leading-relaxed">
                Model estimate only. Results depend on lead quality, source mix, team responsiveness, routing setup, and local market conditions. Based on industry research comparing slow response times to sub-60-second first response.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowMethodology(!showMethodology)}
            className="flex items-center gap-2 text-[10px] font-medium text-slate-400 hover:text-slate-600 transition-colors ml-1"
          >
            <Info className="h-3 w-3" />
            How this estimate works
            <ChevronDown className={`h-3 w-3 transition-transform duration-200 ${showMethodology ? "rotate-180" : ""}`} />
          </button>

          {showMethodology && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[10px] text-slate-500 leading-relaxed space-y-1.5">
              <p>
                At a ~15hr industry average response time, only ~22% of internet leads are ever contacted. LeadHandler targets sub-60-second first response in configured workflows, projecting a 72% contact rate.
              </p>
              <p className="pt-1 border-t border-slate-200">
                <strong className="text-slate-600">Current closings</strong> = leads x 22% contact rate x your close rate
              </p>
              <p>
                <strong className="text-slate-600">Projected closings</strong> = leads x 72% contact rate x (close rate x 1.2x lift)
              </p>
              <p>
                <strong className="text-slate-600">Recovered commission</strong> = additional closings x avg commission
              </p>
              <p>
                <strong className="text-slate-600">Estimated ROI</strong> = recovered commission / platform cost
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
