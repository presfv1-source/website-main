"use client";

import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { Check, ArrowRight, Sparkles, Building2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { BILLING_PLANS, SEAT_PRICING } from "@/lib/marketingContent";

const stagger = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.1 } },
};
const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.25, 0.46, 0.45, 0.94] as const } },
};

export default function ChoosePlanPage() {
  const [loading, setLoading] = useState(false);
  const searchParams = useSearchParams();
  const autoTriggered = useRef(false);

  async function handleSelectPlan() {
    setLoading(true);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priceId: "pro" }),
      });
      const data = await res.json();
      if (data.success && data.data?.url) {
        window.location.href = data.data.url;
      } else {
        toast.error("Unable to start checkout. Please try again.");
      }
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const canceled = searchParams.get("canceled") === "1";

  useEffect(() => {
    if (canceled) {
      toast.info("Checkout canceled. You can try again whenever you're ready.");
    }
  }, [canceled]);

  useEffect(() => {
    if (canceled) return;
    const proPrice = process.env.NEXT_PUBLIC_STRIPE_PRICE_ID_PRO;
    if (!proPrice) return;
    const planParam = searchParams.get("plan");
    if (planParam === "pro" && !autoTriggered.current) {
      autoTriggered.current = true;
      handleSelectPlan();
    }
  }, [searchParams, canceled]);

  const proPlan = BILLING_PLANS.find((p) => p.id === "pro");
  const proPriceId = process.env.NEXT_PUBLIC_STRIPE_PRICE_ID_PRO;

  if (!proPriceId) {
    return (
      <div className="flex min-h-[80vh] flex-col items-center justify-center px-4">
        <div className="w-full max-w-md text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100">
            <Sparkles className="h-7 w-7 text-amber-600" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#111]">Billing setup in progress</h1>
          <p className="text-[#777] font-sans text-sm">
            We&apos;re finishing payment configuration. Please check back shortly or contact{" "}
            <a href="mailto:support@leadhandler.ai" className="text-blue-600 hover:underline">support@leadhandler.ai</a>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center px-4">
      <motion.div
        className="w-full max-w-lg space-y-8"
        variants={stagger}
        initial="hidden"
        animate="show"
      >
        <motion.div variants={fadeUp} className="text-center space-y-3">
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#111]">
            Subscribe to LeadHandler
          </h1>
          <p className="text-[#777] font-sans text-base sm:text-lg max-w-lg mx-auto">
            Your subscription is required to access LeadHandler. Start your subscription below to get started.
          </p>
        </motion.div>

        {proPlan && (
          <motion.div variants={fadeUp}>
            <div className="relative rounded-2xl overflow-hidden bg-gradient-to-b from-purple-50/80 to-white">
              <div
                className="absolute inset-0 rounded-2xl pointer-events-none"
                style={{
                  padding: "2px",
                  background: "linear-gradient(135deg, #9333ea, #7c3aed, #6366f1, #9333ea)",
                  mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                  WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                  maskComposite: "exclude",
                  WebkitMaskComposite: "xor",
                }}
              />
              <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-purple-600 to-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-lg shadow-purple-500/30">
                  <Sparkles className="h-3 w-3" />
                  Everything Included
                </span>
              </div>
              <div className="p-6 sm:p-8 pt-8">
                <div className="flex items-center gap-3 mb-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-purple-100 to-purple-50 shadow-sm">
                    <Building2 className="h-6 w-6 text-purple-600" />
                  </div>
                </div>
                <h2 className="font-display text-xl font-semibold text-[#111]">
                  {proPlan.name}
                </h2>
                <div className="flex items-baseline gap-1 mt-2 mb-1">
                  <span className="text-4xl font-display font-bold text-[#111]">
                    ${SEAT_PRICING.baseFee.toLocaleString()}
                  </span>
                  <span className="text-sm text-[#a0a0a0] font-sans">/month</span>
                </div>
                <p className="text-xs text-[#999] font-sans mb-4">
                  {SEAT_PRICING.includedSeats} agent seats included · ${SEAT_PRICING.perAdditionalSeatFee}/mo per additional seat
                </p>
                <p className="text-sm text-[#777] font-sans leading-relaxed mb-6">
                  {proPlan.description}
                </p>
                <div className="h-px bg-gradient-to-r from-transparent via-[#e5e5e5] to-transparent mb-6" />
                <ul className="space-y-3 mb-8 text-sm font-sans">
                  {proPlan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5">
                      <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-purple-50">
                        <Check className="h-3 w-3 text-purple-600" />
                      </div>
                      <span className="text-[#444]">{f}</span>
                    </li>
                  ))}
                </ul>
                <Button
                  className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-sans gap-2 shadow-lg shadow-purple-500/20 h-12 text-base"
                  onClick={handleSelectPlan}
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Starting checkout…
                    </>
                  ) : (
                    <>
                      Subscribe Now
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>
                <p className="text-xs text-center text-[#999] font-sans mt-2">
                  You&apos;ll add a payment method to complete your subscription.
                </p>
              </div>
            </div>
          </motion.div>
        )}

        <motion.div variants={fadeUp} className="text-center space-y-3">
          <p className="text-sm text-[#999] font-sans">
            Need unlimited agents or custom features?{" "}
            <a
              href="mailto:support@leadhandler.ai?subject=Enterprise%20Plan%20Inquiry"
              className="text-[#555] hover:text-[#111] underline underline-offset-2 transition-colors"
            >
              Contact us for Enterprise pricing
            </a>
          </p>
          <p className="text-xs text-[#999] font-sans">
            Not ready yet?{" "}
            <a
              href="/"
              className="text-[#555] hover:text-[#111] underline underline-offset-2 transition-colors"
            >
              Back to home
            </a>
            {" "}— your account is saved and you can subscribe anytime.
          </p>
        </motion.div>
      </motion.div>
    </div>
  );
}
