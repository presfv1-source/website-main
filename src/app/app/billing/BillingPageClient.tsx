"use client";

import { useState, useEffect } from "react";
import { PageHeader } from "@/components/app/PageHeader";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { GlowCard } from "@/components/app/GlowCard";
import {
  CreditCard,
  Building2,
  Check,
  ArrowRight,
  Sparkles,
  ExternalLink,
  Mail,
  AlertTriangle,
  Calendar,
} from "lucide-react";
import { toast } from "sonner";
import { BILLING_PLANS, SEAT_PRICING } from "@/lib/marketingContent";
import { motion } from "framer-motion";

type PlanId = "free" | "pro" | "enterprise";
type SubscriptionStatus = "active" | "inactive" | "past_due" | "canceled" | "trialing";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function statusLabel(status: SubscriptionStatus): string {
  switch (status) {
    case "active": return "Active";
    case "trialing": return "Trial";
    case "past_due": return "Past Due";
    case "canceled": return "Canceled";
    default: return "Inactive";
  }
}

function statusColor(status: SubscriptionStatus): string {
  switch (status) {
    case "active":
    case "trialing":
      return "text-emerald-600 bg-emerald-50 border-emerald-200";
    case "past_due":
      return "text-amber-700 bg-amber-50 border-amber-200";
    case "canceled":
      return "text-red-600 bg-red-50 border-red-200";
    default:
      return "text-gray-600 bg-gray-50 border-gray-200";
  }
}

interface BillingPageClientProps {
  isSuperAdmin?: boolean;
}

const stagger = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08 } },
};
const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] as const } },
};

export function BillingPageClient({ isSuperAdmin = false }: BillingPageClientProps) {
  const [loading, setLoading] = useState(false);
  const [planId, setPlanId] = useState<PlanId | null>(null);
  const [hasStripe, setHasStripe] = useState(false);
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus>("inactive");
  const [nextBillingDate, setNextBillingDate] = useState<string | null>(null);
  const [billingAmount, setBillingAmount] = useState<number | null>(null);
  const [cancelAtPeriodEnd, setCancelAtPeriodEnd] = useState(false);
  const [cancelAt, setCancelAt] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ messagesSent: number; leadsReceived: number; leadsQualified: number; leadsRouted: number; avgQualifyTime: string } | null>(null);
  const [seatUsage, setSeatUsage] = useState<{
    used: number;
    paidSeatLimit: number;
    remaining: number;
    isOverLimit: boolean;
    canAddAgent: boolean;
    perAdditionalSeatFee: number;
    includedSeats: number;
  } | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const displayPlanId: PlanId = planId ?? "free";

  function refetchPlan() {
    fetch("/api/billing/plan")
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.data) {
          const rawPlan = data.data.planId ?? "free";
          setPlanId(rawPlan === "essentials" ? "pro" : rawPlan);
          setHasStripe(Boolean(data.data.hasStripe));
          setSubscriptionStatus(data.data.subscriptionStatus ?? "inactive");
          setNextBillingDate(data.data.nextBillingDate ?? null);
          setBillingAmount(data.data.billingAmount ?? null);
          setCancelAtPeriodEnd(data.data.cancelAtPeriodEnd ?? false);
          setCancelAt(data.data.cancelAt ?? null);
        } else {
          setPlanId("free");
          setHasStripe(false);
        }
      })
      .catch(() => {
        setPlanId("free");
        setHasStripe(false);
      });
  }

  useEffect(() => {
    refetchPlan();
  }, []);

  useEffect(() => {
    fetch("/api/billing/usage")
      .then(r => r.json())
      .then(data => { if (data.success) setUsage(data.data); })
      .catch(() => {});
    fetch("/api/v2/seats")
      .then(r => r.json())
      .then(data => { if (data.success) setSeatUsage(data.data); })
      .catch(() => {});
  }, []);

  async function handleSubscribe() {
    setLoading(true);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: "pro" }),
      });
      const data = await res.json();
      if (data.success && data.data?.url) {
        window.location.href = data.data.url;
      } else {
        toast.info("Unable to start checkout right now. Please try again or contact support.");
      }
    } catch {
      toast.error("Failed to start checkout");
    } finally {
      setLoading(false);
    }
  }

  async function handleCancel() {
    setLoading(true);
    try {
      const res = await fetch("/api/billing/cancel", { method: "POST" });
      const data = await res.json();
      if (data.success) {
        const endDate = data.data?.endDate ? formatDate(data.data.endDate) : "the end of your billing period";
        toast.success(`Your subscription will end on ${endDate}. You'll keep access until then.`);
        setShowCancelConfirm(false);
        refetchPlan();
      } else {
        toast.error(data.error?.message ?? "Cancellation failed");
      }
    } catch {
      toast.error("Cancellation failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleReactivate() {
    setLoading(true);
    try {
      const res = await fetch("/api/billing/cancel", { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        toast.success("Your subscription has been reactivated!");
        refetchPlan();
      } else {
        toast.error(data.error?.message ?? "Reactivation failed");
      }
    } catch {
      toast.error("Reactivation failed");
    } finally {
      setLoading(false);
    }
  }

  async function handlePortal() {
    setLoading(true);
    try {
      const res = await fetch("/api/stripe/portal", { method: "POST" });
      const data = await res.json();
      if (data.success && data.data?.url) {
        window.location.href = data.data.url;
      } else {
        toast.info("Unable to open the billing portal right now. Please try again or contact support.");
      }
    } catch {
      toast.error("Failed to open portal");
    } finally {
      setLoading(false);
    }
  }

  const proPlan = BILLING_PLANS.find((p) => p.id === "pro");
  const isActive = subscriptionStatus === "active" || subscriptionStatus === "trialing";
  const isPastDue = subscriptionStatus === "past_due";
  const isCanceled = subscriptionStatus === "canceled";

  return (
    <motion.div
      className="space-y-6 sm:space-y-8"
      variants={stagger}
      initial="hidden"
      animate="show"
    >
      <motion.div variants={fadeUp}>
        <PageHeader
          title="Billing & Plan"
          subtitle="Subscription, seats, usage, and invoices."
        />
      </motion.div>

      {isPastDue && (
        <motion.div variants={fadeUp}>
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <h3 className="font-semibold text-amber-800 text-sm">Payment failed</h3>
                <p className="text-sm text-amber-700 mt-1">
                  Please update your payment method to continue using LeadHandler. Outbound messaging is paused until payment is resolved.
                </p>
                <Button
                  onClick={handlePortal}
                  disabled={loading}
                  className="mt-3 bg-amber-600 hover:bg-amber-700 text-white font-sans gap-2"
                  size="sm"
                >
                  <CreditCard className="h-4 w-4" />
                  Update Payment Method
                </Button>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      {cancelAtPeriodEnd && !isCanceled && (
        <motion.div variants={fadeUp}>
          <div className="rounded-2xl border border-orange-200 bg-orange-50 p-5">
            <div className="flex items-start gap-3">
              <Calendar className="h-5 w-5 text-orange-600 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <h3 className="font-semibold text-orange-800 text-sm">Cancellation scheduled</h3>
                <p className="text-sm text-orange-700 mt-1">
                  Your subscription will end on {formatDate(cancelAt)}. You'll keep full access until then.
                </p>
                <Button
                  onClick={handleReactivate}
                  disabled={loading}
                  variant="outline"
                  className="mt-3 border-orange-300 text-orange-700 hover:bg-orange-100 font-sans gap-2"
                  size="sm"
                >
                  Keep my subscription
                </Button>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      <motion.div variants={fadeUp}>
        <GlowCard accent="blue" hover={false}>
          <div className="p-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <Badge className="bg-gradient-to-r from-[#111] to-[#333] text-white font-sans px-3 py-1 shadow-sm">
                    {displayPlanId === "free" ? "No Plan" : "LeadHandler Pro"}
                  </Badge>
                  {displayPlanId !== "free" && (
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold font-sans px-2.5 py-0.5 rounded-full border ${statusColor(subscriptionStatus)}`}>
                      {(isActive && !cancelAtPeriodEnd) && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />}
                      {statusLabel(subscriptionStatus)}
                    </span>
                  )}
                </div>
                <p className="text-3xl font-display font-bold text-[#111111] tracking-tight">
                  {displayPlanId === "pro" && proPlan?.price != null
                    ? `$${proPlan.price.toLocaleString()}`
                    : displayPlanId === "free" ? "$0" : ""}
                  {proPlan?.price != null && displayPlanId === "pro" && (
                    <span className="text-base font-normal text-[#a0a0a0] font-sans ml-1">/mo</span>
                  )}
                </p>
                {displayPlanId === "pro" && (
                  <p className="text-xs text-[#999] font-sans">
                    {SEAT_PRICING.includedSeats} agents included · ${SEAT_PRICING.perAdditionalSeatFee}/mo per additional
                  </p>
                )}
                <p className="text-sm text-[#888] font-sans">
                  {nextBillingDate && isActive && !cancelAtPeriodEnd
                    ? `Next billing: ${formatDate(nextBillingDate)}${billingAmount != null ? ` · $${billingAmount}` : ""}`
                    : cancelAtPeriodEnd
                      ? `Access until ${formatDate(cancelAt ?? nextBillingDate)}`
                      : displayPlanId === "free" ? "No active subscription" : "Renews next billing cycle"
                  }
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {displayPlanId === "free" && (
                  <Button
                    onClick={handleSubscribe}
                    disabled={loading}
                    className="bg-blue-600 hover:bg-blue-700 text-white font-sans gap-2 shadow-lg shadow-blue-500/20"
                  >
                    <Sparkles className="h-4 w-4" />
                    Subscribe to Pro
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                )}
                {hasStripe && displayPlanId === "pro" && (
                  <Button variant="outline" onClick={handlePortal} disabled={loading} className="font-sans gap-2">
                    <ExternalLink className="h-4 w-4" />
                    Manage Subscription
                  </Button>
                )}
              </div>
            </div>
            <div className="mt-6 grid gap-3 border-t border-[#f0f0f0] pt-5 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Included seats</p>
                <p className="mt-1 text-lg font-bold text-slate-950">{SEAT_PRICING.includedSeats}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Extra agent seat</p>
                <p className="mt-1 text-lg font-bold text-slate-950">${SEAT_PRICING.perAdditionalSeatFee}/mo</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Billing status</p>
                <p className="mt-1 text-lg font-bold text-slate-950">{statusLabel(subscriptionStatus)}</p>
              </div>
            </div>
          </div>
        </GlowCard>
      </motion.div>

      {proPlan && displayPlanId !== "pro" && (
        <motion.div variants={fadeUp}>
          {/* No overflow-hidden: the "Everything Included" chip sits half above
              the card edge and was getting clipped. mt-3 gives it headroom. */}
          <div className="relative mt-3 rounded-2xl bg-gradient-to-b from-blue-50/70 to-white">
            <div
              className="absolute inset-0 rounded-2xl pointer-events-none"
              style={{
                padding: "2px",
                background: "linear-gradient(135deg, #2563eb, #0f172a, #0891b2, #2563eb)",
                mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                maskComposite: "exclude",
                WebkitMaskComposite: "xor",
              }}
            />
            <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-blue-600 to-slate-900 px-4 py-1.5 text-xs font-semibold text-white shadow-lg shadow-blue-500/25">
                <Sparkles className="h-3 w-3" />
                Everything Included
              </span>
            </div>
            <CardHeader className="pt-8">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-blue-100 to-slate-50 shadow-sm">
                  <Building2 className="h-6 w-6 text-blue-600" />
                </div>
              </div>
              <CardTitle className="font-display text-xl mt-3">{proPlan.name}</CardTitle>
              <div className="flex items-baseline gap-1 mt-1">
                <span className="text-4xl font-display font-bold text-[#111111]">
                  ${proPlan.price?.toLocaleString()}
                </span>
                <span className="text-sm text-[#a0a0a0] font-sans">/mo</span>
              </div>
              <p className="text-xs text-[#999] font-sans mt-1">
                {SEAT_PRICING.includedSeats} agents included · ${SEAT_PRICING.perAdditionalSeatFee}/mo per additional
              </p>
            </CardHeader>
            <CardContent className="space-y-6 pb-6">
              <p className="text-sm text-[#777] font-sans leading-relaxed">{proPlan.description}</p>
              <div className="h-px bg-gradient-to-r from-transparent via-[#e5e5e5] to-transparent" />
              <ul className="space-y-2.5 text-sm font-sans">
                {proPlan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-100 to-slate-50">
                      <Check className="h-3 w-3 text-blue-600" />
                    </div>
                    <span className="text-[#444]">{f}</span>
                  </li>
                ))}
              </ul>
              <Button
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-sans gap-2 shadow-lg shadow-blue-500/20 h-11"
                onClick={handleSubscribe}
                disabled={loading}
              >
                <Sparkles className="h-4 w-4" />
                Subscribe to Pro
                <ArrowRight className="h-4 w-4" />
              </Button>
            </CardContent>
          </div>
        </motion.div>
      )}

      {seatUsage && (
        <motion.div variants={fadeUp}>
          <GlowCard accent={seatUsage.canAddAgent ? "green" : "purple"} hover={false}>
            <div className="p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <h3 className="font-display font-semibold text-[#111] text-base">Agent seats</h3>
                  <p className="text-sm text-[#777] font-sans mt-1">
                    {seatUsage.used} of {seatUsage.paidSeatLimit} paid seats used
                    {seatUsage.remaining > 0 && ` · ${seatUsage.remaining} remaining`}
                    {seatUsage.isOverLimit && ` · ${seatUsage.used - seatUsage.paidSeatLimit} grandfathered`}
                  </p>
                  <p className="text-xs text-[#999] font-sans mt-1">
                    Pro includes {seatUsage.includedSeats} agents · ${seatUsage.perAdditionalSeatFee}/mo per additional
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="text-2xl font-bold tabular-nums text-[#111]">
                      {seatUsage.used}
                      <span className="text-base text-[#999] font-normal">/{seatUsage.paidSeatLimit}</span>
                    </p>
                  </div>
                  {hasStripe && displayPlanId === "pro" && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handlePortal}
                      disabled={loading}
                      className="font-sans"
                    >
                      Add seats
                    </Button>
                  )}
                </div>
              </div>
              {seatUsage.isOverLimit && (
                <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 font-sans">
                  You currently have more agents than your plan covers. Existing agents stay active, but you&apos;ll need to upgrade to invite anyone new.
                </div>
              )}
              {!seatUsage.canAddAgent && !seatUsage.isOverLimit && (
                <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 font-sans">
                  All paid seats are in use. Upgrade your subscription to invite additional agents.
                </div>
              )}
            </div>
          </GlowCard>
        </motion.div>
      )}

      {usage && (
        <motion.div variants={fadeUp}>
          <GlowCard accent="blue" hover={false}>
            <div className="p-5 sm:p-6">
              <div className="flex items-center gap-2 mb-4">
                <h3 className="font-display font-semibold text-[#111] text-base">This Month</h3>
                <div className="h-px flex-1 bg-gradient-to-r from-[#e5e5e5] to-transparent" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {[
                  { label: "Messages Sent", value: usage.messagesSent },
                  { label: "Leads Received", value: usage.leadsReceived },
                  { label: "Leads Qualified", value: usage.leadsQualified },
                  { label: "Leads Routed", value: usage.leadsRouted },
                  { label: "Avg Qualify Time", value: usage.avgQualifyTime },
                ].map((stat) => (
                  <div key={stat.label} className="text-center">
                    <p className="text-2xl font-bold text-[#111] tabular-nums">{stat.value}</p>
                    <p className="text-[11px] text-[#999] mt-1 font-medium">{stat.label}</p>
                  </div>
                ))}
              </div>
            </div>
          </GlowCard>
        </motion.div>
      )}

      <motion.div variants={fadeUp}>
        <div className="relative overflow-hidden rounded-2xl border border-[#e2e2e2] bg-gradient-to-br from-[#fafafa] via-white to-[#f5f5f5] p-6">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_left,rgba(99,102,241,0.04),transparent_60%)] pointer-events-none" />
          <div className="relative flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-[#111] to-[#333] shadow-md">
                <Building2 className="h-6 w-6 text-white" />
              </div>
              <div>
                <p className="font-display font-semibold text-[#111] text-base">Need a custom plan?</p>
                <p className="text-sm text-[#777] font-sans mt-0.5">Enterprise plans with unlimited agents, dedicated support, and SLA guarantees.</p>
              </div>
            </div>
            <Button
              variant="outline"
              className="font-sans gap-2 border-[#ccc] hover:border-[#999] hover:bg-[#f5f5f5] shrink-0"
              onClick={() => window.open("mailto:support@leadhandler.ai?subject=Enterprise%20Plan%20Inquiry", "_blank")}
            >
              <Mail className="h-4 w-4" />
              Contact Sales
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </motion.div>

      {hasStripe && displayPlanId === "pro" && (
        <motion.div variants={fadeUp}>
          <GlowCard accent="green" hover={false}>
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-100 to-emerald-50 shadow-sm">
                  <CreditCard className="h-5 w-5 text-emerald-600" />
                </div>
                <div>
                  <CardTitle className="font-display">Billing & Invoices</CardTitle>
                  <p className="text-sm text-[#888] font-sans mt-0.5">View payment history, update payment method, and download invoices</p>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button onClick={handlePortal} disabled={loading} className="bg-gradient-to-r from-[#111] to-[#333] hover:from-[#222] hover:to-[#444] text-white font-sans gap-2 shadow-lg shadow-black/10">
                <ExternalLink className="h-4 w-4" />
                Open Billing Portal
                <ArrowRight className="h-4 w-4" />
              </Button>
              {!cancelAtPeriodEnd && isActive && (
                <Button
                  variant="ghost"
                  onClick={() => setShowCancelConfirm(true)}
                  disabled={loading}
                  className="text-[#999] hover:text-red-600 hover:bg-red-50 font-sans text-sm"
                >
                  Cancel subscription
                </Button>
              )}
            </CardContent>
          </GlowCard>
        </motion.div>
      )}

      {showCancelConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowCancelConfirm(false)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display font-semibold text-red-600 text-lg">Cancel subscription?</h3>
            <p className="text-sm text-[#666] font-sans mt-3 leading-relaxed">
              Are you sure? You'll lose access to LeadHandler at the end of your billing period
              {nextBillingDate ? ` (${formatDate(nextBillingDate)})` : ""}. Your data will be retained for 30 days.
            </p>
            <div className="flex gap-3 mt-5">
              <Button
                onClick={handleCancel}
                disabled={loading}
                variant="outline"
                className="flex-1 font-sans border-red-200 text-red-600 hover:bg-red-50"
              >
                {loading ? "Processing..." : "Yes, cancel"}
              </Button>
              <Button
                onClick={() => setShowCancelConfirm(false)}
                className="flex-1 bg-[#111] text-white font-sans"
              >
                Keep subscription
              </Button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
