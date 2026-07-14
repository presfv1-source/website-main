"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { motion, AnimatePresence } from "framer-motion";
import {
  CheckCircle,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Building2,
  Users,
  Link2,
  Rocket,
  Phone,
  MessageSquare,
  Loader2,
  AlertTriangle,
  Info,
  Plus,
  X,
  Globe,
  DollarSign,
  Send,
  Shield,
} from "lucide-react";
import { CrmPickerGrid } from "@/components/shared/CrmPickerGrid";
import { SEAT_PRICING, calculateMonthlyPrice } from "@/lib/marketingContent";

const TOTAL_STEPS = 4;

const STEP_META = [
  { label: "Brokerage", icon: Building2 },
  { label: "Team", icon: Users },
  { label: "Lead Sources", icon: Link2 },
  { label: "Launch", icon: Rocket },
];

const TONE_OPTIONS = [
  { key: "direct", label: "Direct", desc: "Gets to the point. Qualifies efficiently in as few messages as possible. Best for leads who respond with short answers and want to move fast." },
  { key: "conversational", label: "Conversational", desc: "Friendly and natural — feels like texting a knowledgeable friend. Builds light rapport without wasting time. Best for the majority of leads.", recommended: true },
  { key: "concierge", label: "Concierge", desc: "Premium, warm, high-touch. Makes leads feel personally taken care of. Thoughtful responses that build real rapport. Best for luxury and high-budget leads." },
];

const DEMO_CONVERSATIONS: Record<string, { from: string; text: string }[]> = {
  direct: [
    { from: "assistant", text: "hi Sarah, thanks for reaching out. i'm with Hometown Realty — are you looking to buy or sell?" },
    { from: "lead", text: "Buy" },
    { from: "assistant", text: "what area are you looking in?" },
    { from: "lead", text: "Cedar Park" },
    { from: "assistant", text: "when are you hoping to move?" },
    { from: "lead", text: "Pretty soon, next couple months" },
    { from: "assistant", text: "what's your rough budget?" },
  ],
  conversational: [
    { from: "assistant", text: "hey Sarah, thanks for reaching out to Hometown Realty. i help match people with the right agent on our team — are you looking to buy or sell?" },
    { from: "lead", text: "Looking to buy, saw a listing on Zillow" },
    { from: "assistant", text: "got it — what area are you focused on?" },
    { from: "lead", text: "Cedar Park area, we need good schools" },
    { from: "assistant", text: "that's a great area for families. how soon are you looking to make a move?" },
    { from: "lead", text: "Hoping to be in by summer" },
    { from: "assistant", text: "makes sense. what budget range are you working with? even a ballpark helps." },
  ],
  concierge: [
    { from: "assistant", text: "hi Sarah, thanks for getting in touch with Hometown Realty. i'm on the team here and i help match people with the right agent — do you mind if i ask a couple quick questions so i can find you the best fit?" },
    { from: "lead", text: "Sure! I'm looking to buy, saw a 3-bed in Cedar Park on Zillow" },
    { from: "assistant", text: "cedar park is a fantastic choice — leander ISD is one of the highest-rated districts in the area. are you focused on cedar park specifically, or open to nearby spots like leander or round rock?" },
    { from: "lead", text: "Mostly Cedar Park, we need good schools for the kids" },
    { from: "assistant", text: "you're looking in the right place. how soon are you hoping to make a move?" },
    { from: "lead", text: "Before summer ideally" },
    { from: "assistant", text: "that's a great timeline to work with. what budget range feels comfortable? even a rough number helps me make sure i'm pointing you toward the right neighborhoods." },
  ],
};

const fadeSlide = {
  initial: { opacity: 0, y: 24 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.25, 0.46, 0.45, 0.94] as const } },
  exit: { opacity: 0, y: -16, transition: { duration: 0.25 } },
};

function ProgressBar({ step }: { step: number }) {
  const pct = ((step - 1) / (TOTAL_STEPS - 1)) * 100;
  return (
    <div className="w-full max-w-2xl mx-auto mb-2">
      <div className="flex items-center justify-between mb-3">
        {STEP_META.map((s, i) => {
          const done = i + 1 < step;
          const active = i + 1 === step;
          return (
            <div key={s.label} className="flex flex-col items-center gap-1.5">
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-all duration-300 ${
                  done
                    ? "bg-emerald-600 text-white"
                    : active
                      ? "bg-blue-600 text-white shadow-lg shadow-blue-500/25"
                      : "bg-gray-100 text-gray-400"
                }`}
              >
                {done ? (
                  <CheckCircle className="h-4.5 w-4.5" />
                ) : (
                  <s.icon className="h-4.5 w-4.5" />
                )}
              </div>
              <span
                className={`text-[11px] font-medium hidden sm:block ${
                  active ? "text-gray-900" : done ? "text-gray-500" : "text-gray-400"
                }`}
              >
                {s.label}
              </span>
            </div>
          );
        })}
      </div>
      <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
        <motion.div
          className="h-full rounded-full bg-gradient-to-r from-blue-600 to-blue-500"
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        />
      </div>
    </div>
  );
}

function StepCard({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      variants={fadeSlide}
      initial="initial"
      animate="animate"
      exit="exit"
      className="w-full max-w-2xl mx-auto"
    >
      <div className="rounded-2xl border border-gray-200 bg-white shadow-[0_4px_32px_rgba(0,0,0,0.06)] overflow-hidden">
        {children}
      </div>
    </motion.div>
  );
}

function StepHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="px-6 pt-8 pb-2 sm:px-8">
      <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-gray-900">
        {title}
      </h2>
      <p className="text-sm text-gray-500 mt-1.5 leading-relaxed">{subtitle}</p>
    </div>
  );
}

function StepBody({ children }: { children: React.ReactNode }) {
  return <div className="px-6 py-5 sm:px-8 space-y-5">{children}</div>;
}

function StepFooter({ children, inlineMsg }: { children: React.ReactNode; inlineMsg?: { type: "error" | "success"; text: string } | null }) {
  return (
    <div className="px-6 pb-7 sm:px-8">
      <div className="flex items-center gap-3">{children}</div>
      {inlineMsg && (
        <p className={`text-xs font-medium mt-2.5 text-center ${inlineMsg.type === "error" ? "text-red-600" : "text-emerald-600"}`}>
          {inlineMsg.text}
        </p>
      )}
    </div>
  );
}

function FieldGroup({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-gray-600 text-sm font-medium">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-gray-400">{hint}</p>}
    </div>
  );
}

const inputClass = "h-11 border-gray-200 focus:border-blue-300 focus:ring-blue-200 rounded-lg";

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [inlineMsg, setInlineMsg] = useState<{ type: "error" | "success"; text: string } | null>(null);

  const [brokerage, setBrokerage] = useState({
    name: "", phone: "", timezone: "", ein: "", address: "", website: "",
  });
  const [smsNumber, setSmsNumber] = useState<string | null>(null);
  const [provisioning, setProvisioning] = useState(false);
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const [portExisting, setPortExisting] = useState(false);
  const [portNumber, setPortNumber] = useState("");
  const [brokerageId, setBrokerageId] = useState<string | null>(null);

  const [agentCount, setAgentCount] = useState(8);
  const [invites, setInvites] = useState<Array<{ email: string; role: "broker" | "agent" }>>([]);

  const [selectedCrmOption, setSelectedCrmOption] = useState<"none" | "connect">("none");
  const [crmConnected, setCrmConnected] = useState(false);

  const [conversationStyle, setConversationStyle] = useState<string>("conversational");
  const [commitmentEnabled, setCommitmentEnabled] = useState(true);
  const [smsConsentAgreed, setSmsConsentAgreed] = useState(false);
  const [importConsentSource, setImportConsentSource] = useState<string>("");
  const [importConsentOverride, setImportConsentOverride] = useState<boolean>(false);

  const [testPhone, setTestPhone] = useState("");
  const [testSending, setTestSending] = useState(false);
  const [testSent, setTestSent] = useState(false);

  const monthlyPrice = useMemo(() => calculateMonthlyPrice(agentCount), [agentCount]);
  const additionalSeats = useMemo(() => Math.max(0, agentCount - SEAT_PRICING.includedSeats), [agentCount]);

  useEffect(() => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) setBrokerage((p) => ({ ...p, timezone: tz }));
    } catch {}

    const params = new URLSearchParams(window.location.search);
    const stepParam = params.get("step");
    const crmSuccess = params.get("crm_success");
    const crmError = params.get("crm_error");

    // Step-routing precedence (most specific wins, computed once):
    //   1. ?step=N in the URL
    //   2. ?crm_success / ?crm_error → CRM step
    //   3. inferred from brokerage state (last incomplete step)
    let urlForcedStep: number | null = null;
    if (stepParam) {
      const s = parseInt(stepParam, 10);
      if (s >= 1 && s <= TOTAL_STEPS) urlForcedStep = s;
    } else if (crmSuccess || crmError) {
      urlForcedStep = 3;
    }
    if (urlForcedStep != null) setStep(urlForcedStep);
    if (crmSuccess) {
      setCrmConnected(true);
      setSelectedCrmOption("connect");
    }
    if (crmError) {
      setInlineMsg({ type: "error", text: `CRM connection failed: ${crmError}` });
    }

    // Single brokerage fetch — hydrates form fields AND, only if no URL forced
    // a step, infers the last incomplete step from persisted state.
    fetch("/api/v2/brokerage", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const b = d?.data;
        if (!b) return;
        if (b.id) setBrokerageId(b.id);
        if (b.twilioFromNumber) setSmsNumber(b.twilioFromNumber);
        if (b.conversationStyle) setConversationStyle(b.conversationStyle);
        if (b.name) setBrokerage((p) => ({ ...p, name: b.name }));
        if (typeof b.importConsentSource === "string") setImportConsentSource(b.importConsentSource);
        if (typeof b.importConsentOverride === "boolean") setImportConsentOverride(b.importConsentOverride);
        else if (typeof b.assumeConsentForCrmImports === "boolean") setImportConsentOverride(b.assumeConsentForCrmImports);

        if (urlForcedStep == null && !b.launchedAt) {
          const hasProfile = Boolean(b.name && b.twilioFromNumber);
          const hasAi = Boolean(b.conversationStyle);
          if (hasAi) setStep(4);
          else if (b.crmConnectedAt || b.skipCrm) setStep(4);
          else if (hasProfile) setStep(3);
          else if (b.name) setStep(2);
        }
      })
      .catch(() => {});

    fetch("/api/integrations/crm/connect", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.connected) {
          setCrmConnected(true);
          setSelectedCrmOption("connect");
        }
      })
      .catch(() => {});
  }, []);

  const goNext = useCallback(() => { setInlineMsg(null); setStep((s) => Math.min(s + 1, TOTAL_STEPS)); }, []);
  const goBack = useCallback(() => { setInlineMsg(null); setStep((s) => Math.max(s - 1, 1)); }, []);

  async function handleStep1() {
    if (!brokerage.name.trim()) {
      setInlineMsg({ type: "error", text: "Please enter your brokerage name" });
      return;
    }
    setLoading(true);
    setInlineMsg(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: 1,
          brokerage,
          ...(portExisting && portNumber.trim() ? { portNumber: portNumber.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (data.success) {
        if (!smsNumber) {
          setProvisioning(true);
          setProvisionError(null);
          try {
            const brokerageRes = await fetch("/api/v2/brokerage");
            const brokerageData2 = await brokerageRes.json();
            if (brokerageData2?.data?.twilioFromNumber) {
              setSmsNumber(brokerageData2.data.twilioFromNumber);
            } else {
              const areaCode = brokerage.phone?.replace(/\D/g, "").slice(1, 4) || undefined;
              const provRes = await fetch("/api/onboarding/provision-number", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ areaCode }),
              });
              const provData = await provRes.json();
              if (provData.success && provData.data?.phoneNumber) {
                setSmsNumber(provData.data.phoneNumber);
              } else {
                setProvisionError(provData.error?.message ?? "Could not provision a number.");
              }
            }
          } catch {
            setProvisionError("Network error — could not reach the server.");
          } finally {
            setProvisioning(false);
          }
        }
        goNext();
      } else {
        setInlineMsg({ type: "error", text: data.error?.message ?? "Failed to save" });
      }
    } catch {
      setInlineMsg({ type: "error", text: "Something went wrong" });
    } finally {
      setLoading(false);
    }
  }

  async function handleStep2() {
    setLoading(true);
    setInlineMsg(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: 2,
          agentCount,
          invites: invites.filter((inv) => inv.email.trim()),
        }),
      });
      const data = await res.json();
      if (data.success) {
        const skipped = (data.data?.skippedInvites ?? []) as { email: string; reason: string }[];
        if (skipped.length > 0) {
          // Surface seat-limit skips so the owner knows they need to
          // upgrade before those teammates can be invited.
          const list = skipped.map((s) => s.email).join(", ");
          setInlineMsg({
            type: "error",
            text: `Couldn't invite ${skipped.length} teammate${skipped.length > 1 ? "s" : ""} (${list}) — your plan's paid seats are full. Upgrade in Settings → Billing to add more seats, then invite them from the Agents page.`,
          });
          // Don't auto-advance: let the owner read the message and choose
          // to upgrade or continue manually.
          return;
        }
        goNext();
      } else {
        setInlineMsg({ type: "error", text: data.error?.message ?? "Failed to save" });
      }
    } catch {
      setInlineMsg({ type: "error", text: "Something went wrong" });
    } finally {
      setLoading(false);
    }
  }

  async function handleStep3() {
    setLoading(true);
    setInlineMsg(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: 3 }),
      });
      const data = await res.json();
      if (data.success) {
        goNext();
      } else {
        setInlineMsg({ type: "error", text: data.error?.message ?? "Failed to save" });
      }
    } catch {
      setInlineMsg({ type: "error", text: "Something went wrong" });
    } finally {
      setLoading(false);
    }
  }

  async function handleSendTest() {
    if (!testPhone.trim()) {
      setInlineMsg({ type: "error", text: "Please enter your phone number" });
      return;
    }
    setTestSending(true);
    setInlineMsg(null);
    try {
      const res = await fetch("/api/onboarding/test-sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: testPhone.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setInlineMsg({ type: "success", text: "Test message sent! Check your phone." });
        setTestSent(true);
      } else {
        setInlineMsg({ type: "error", text: data.error?.message ?? "Could not send test" });
      }
    } catch {
      setInlineMsg({ type: "error", text: "Could not send test message" });
    } finally {
      setTestSending(false);
    }
  }

  async function handleLaunch() {
    if (!smsConsentAgreed) {
      setInlineMsg({ type: "error", text: "Please agree to the consent terms" });
      return;
    }
    setLoading(true);
    setInlineMsg(null);
    try {
      try {
        await fetch("/api/v2/brokerage", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            importConsentSource,
            importConsentOverride,
            assumeConsentForCrmImports: importConsentOverride,
          }),
        });
      } catch {
        /* non-blocking — onboarding completion proceeds */
      }
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: 4,
          complete: true,
          smsConsentAgreed,
          conversationStyle,
          commitmentSystemEnabled: commitmentEnabled,
          importConsentSource,
          importConsentOverride,
        }),
      });
      const data = await res.json();
      if (data.success) {
        router.push("/app/dashboard");
        router.refresh();
      } else {
        setInlineMsg({ type: "error", text: data.error?.message ?? "Failed" });
      }
    } catch {
      setInlineMsg({ type: "error", text: "Something went wrong" });
    } finally {
      setLoading(false);
    }
  }

  function addInvite() {
    setInvites((prev) => [...prev, { email: "", role: "agent" }]);
  }

  function removeInvite(index: number) {
    setInvites((prev) => prev.filter((_, i) => i !== index));
  }

  function updateInvite(index: number, field: "email" | "role", value: string) {
    setInvites((prev) => prev.map((inv, i) => i === index ? { ...inv, [field]: value } : inv));
  }

  return (
    <div className="min-h-[80vh] flex flex-col items-center justify-start py-6 sm:py-10 px-4">
      <div className="w-full max-w-2xl mx-auto mb-2">
        <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-400 hover:text-gray-600 transition-colors">
          <ArrowLeft className="h-3 w-3" />
          Back to home
        </Link>
      </div>
      <div className="w-full max-w-2xl mx-auto mb-8 text-center">
        <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 border border-blue-100 px-4 py-1.5 mb-4">
          <Sparkles className="h-3.5 w-3.5 text-blue-600" />
          <span className="text-xs font-semibold text-blue-700">Setup &bull; Step {step} of {TOTAL_STEPS}</span>
        </div>
      </div>

      <ProgressBar step={step} />

      <div className="w-full mt-6">
        <AnimatePresence mode="wait">

          {step === 1 && (
            <StepCard key="brokerage">
              <StepHeader
                title="Brokerage profile"
                subtitle="Tell us about your brokerage so we can set up your account."
              />
              <StepBody>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <FieldGroup label="Brokerage legal name" htmlFor="brokerage-name">
                      <Input
                        id="brokerage-name"
                        value={brokerage.name}
                        onChange={(e) => setBrokerage((p) => ({ ...p, name: e.target.value }))}
                        placeholder="e.g. Premier Realty Group LLC"
                        className={inputClass}
                      />
                    </FieldGroup>
                  </div>
                  <FieldGroup label="EIN / Tax ID" htmlFor="brokerage-ein" hint="Required for Texting Approval">
                    <Input
                      id="brokerage-ein"
                      value={brokerage.ein}
                      onChange={(e) => setBrokerage((p) => ({ ...p, ein: e.target.value }))}
                      placeholder="XX-XXXXXXX"
                      className={inputClass}
                    />
                  </FieldGroup>
                  <FieldGroup label="Office phone" htmlFor="brokerage-phone">
                    <Input
                      id="brokerage-phone"
                      type="tel"
                      value={brokerage.phone}
                      onChange={(e) => setBrokerage((p) => ({ ...p, phone: e.target.value }))}
                      placeholder="+1 555 123 4567"
                      className={inputClass}
                    />
                  </FieldGroup>
                  <div className="sm:col-span-2">
                    <FieldGroup label="Business address" htmlFor="brokerage-address">
                      <Input
                        id="brokerage-address"
                        value={brokerage.address}
                        onChange={(e) => setBrokerage((p) => ({ ...p, address: e.target.value }))}
                        placeholder="123 Main St, Suite 200, Houston, TX 77001"
                        className={inputClass}
                      />
                    </FieldGroup>
                  </div>
                  <div className="sm:col-span-2">
                    <FieldGroup label="Website" htmlFor="brokerage-website" hint="Optional">
                      <div className="relative">
                        <Globe className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                        <Input
                          id="brokerage-website"
                          value={brokerage.website}
                          onChange={(e) => setBrokerage((p) => ({ ...p, website: e.target.value }))}
                          placeholder="https://www.yourrealty.com"
                          className={`${inputClass} pl-10`}
                        />
                      </div>
                    </FieldGroup>
                  </div>
                </div>

                {smsNumber && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-center">
                    <p className="text-xs text-emerald-600 font-medium mb-1 flex items-center justify-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      Your LeadHandler toll-free number
                    </p>
                    <p className="text-xl font-semibold text-gray-900 tracking-wide">{smsNumber}</p>
                  </div>
                )}

                {provisioning && (
                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-center">
                    <Loader2 className="h-6 w-6 animate-spin text-blue-500 mx-auto mb-2" />
                    <p className="text-sm font-medium text-gray-600">Provisioning your SMS number&hellip;</p>
                  </div>
                )}

                {provisionError && !smsNumber && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-center">
                    <AlertTriangle className="h-6 w-6 text-amber-500 mx-auto mb-2" />
                    <p className="text-sm font-medium text-gray-600">{provisionError}</p>
                    <Button
                      variant="outline"
                      onClick={async () => {
                        setProvisioning(true);
                        setProvisionError(null);
                        try {
                          const areaCode = brokerage.phone?.replace(/\D/g, "").slice(1, 4) || undefined;
                          const res = await fetch("/api/onboarding/provision-number", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ areaCode }),
                          });
                          const data = await res.json();
                          if (data.success && data.data?.phoneNumber) {
                            setSmsNumber(data.data.phoneNumber);
                          } else {
                            setProvisionError(data.error?.message ?? "Could not provision.");
                          }
                        } catch { setProvisionError("Network error."); }
                        finally { setProvisioning(false); }
                      }}
                      className="mt-2 gap-1.5 text-xs"
                      size="sm"
                      disabled={provisioning}
                    >
                      Try again
                    </Button>
                  </div>
                )}

                <div className="border-t border-gray-100 pt-4">
                  <button
                    type="button"
                    onClick={() => setPortExisting(!portExisting)}
                    className="flex items-center gap-2 text-xs font-medium text-gray-500 hover:text-gray-700 transition-colors"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    I want to port an existing number
                  </button>

                  {portExisting && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      className="mt-3 space-y-3 overflow-hidden"
                    >
                      <FieldGroup label="Number to port" htmlFor="port-number">
                        <Input
                          id="port-number"
                          type="tel"
                          value={portNumber}
                          onChange={(e) => setPortNumber(e.target.value)}
                          placeholder="+1 555 000 0000"
                          className={inputClass}
                        />
                      </FieldGroup>
                      <div className="flex items-start gap-2 rounded-lg bg-blue-50 border border-blue-100 p-3">
                        <Info className="h-4 w-4 text-blue-500 mt-0.5 shrink-0" />
                        <p className="text-xs text-blue-700 leading-relaxed">
                          Porting typically takes 1&ndash;2 weeks. In the meantime, we&apos;ll provision a new number so you can start receiving leads right away. Once the port completes, your existing number will replace it.
                        </p>
                      </div>
                    </motion.div>
                  )}
                </div>
              </StepBody>
              <StepFooter inlineMsg={inlineMsg}>
                <Button
                  onClick={handleStep1}
                  disabled={loading || provisioning}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white gap-2 shadow-lg shadow-blue-500/20 h-12 text-sm font-medium"
                >
                  {loading || provisioning ? "Setting up…" : "Continue"}
                  {!loading && !provisioning && <ArrowRight className="h-4 w-4" />}
                </Button>
              </StepFooter>
            </StepCard>
          )}

          {step === 2 && (
            <StepCard key="team">
              <StepHeader
                title="Team &amp; pricing"
                subtitle="Configure your team size and see your monthly cost."
              />
              <StepBody>
                <div className="space-y-5">
                  <FieldGroup label="How many agents will use LeadHandler?" htmlFor="agent-count">
                    <div className="flex items-center gap-3">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-11 w-11 shrink-0 border-gray-200"
                        onClick={() => setAgentCount((c) => Math.max(1, c - 1))}
                        disabled={agentCount <= 1}
                      >
                        <span className="text-lg">−</span>
                      </Button>
                      <Input
                        id="agent-count"
                        type="number"
                        min={1}
                        max={200}
                        value={agentCount}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          if (!isNaN(v) && v >= 1 && v <= 200) setAgentCount(v);
                        }}
                        className={`${inputClass} text-center text-lg font-semibold w-24`}
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-11 w-11 shrink-0 border-gray-200"
                        onClick={() => setAgentCount((c) => Math.min(200, c + 1))}
                        disabled={agentCount >= 200}
                      >
                        <span className="text-lg">+</span>
                      </Button>
                      <span className="text-sm text-gray-500">agents</span>
                    </div>
                  </FieldGroup>

                  <div className="rounded-xl border-2 border-blue-200 bg-gradient-to-br from-blue-50/80 to-white p-5">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100">
                        <DollarSign className="h-4 w-4 text-blue-600" />
                      </div>
                      <span className="text-sm font-semibold text-gray-900">Monthly price breakdown</span>
                    </div>
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm text-gray-600">Base fee (up to {SEAT_PRICING.includedSeats} agents)</span>
                        <span className="text-sm font-semibold text-gray-900">${SEAT_PRICING.baseFee.toLocaleString()}</span>
                      </div>
                      {additionalSeats > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-sm text-gray-600">
                            ${SEAT_PRICING.perAdditionalSeatFee} &times; {additionalSeats} additional agent{additionalSeats === 1 ? "" : "s"}
                          </span>
                          <span className="text-sm font-semibold text-gray-900">
                            ${(additionalSeats * SEAT_PRICING.perAdditionalSeatFee).toLocaleString()}
                          </span>
                        </div>
                      )}
                      <div className="border-t border-blue-200 pt-2.5 flex items-center justify-between">
                        <span className="text-sm font-semibold text-gray-900">Total per month</span>
                        <span className="text-xl font-bold text-blue-600">${monthlyPrice.toLocaleString()}/mo</span>
                      </div>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-3">Pay annually and get 2 months free</p>
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-gray-900">Invite team members</p>
                        <p className="text-xs text-gray-500 mt-0.5">Add brokers and agents now, or invite them later from Settings</p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={addInvite}
                        className="gap-1.5 text-xs border-gray-200 text-gray-600"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </Button>
                    </div>

                    {invites.map((inv, i) => (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="flex items-center gap-2"
                      >
                        <Input
                          type="email"
                          value={inv.email}
                          onChange={(e) => updateInvite(i, "email", e.target.value)}
                          placeholder="agent@email.com"
                          className={`${inputClass} flex-1`}
                        />
                        <select
                          value={inv.role}
                          onChange={(e) => updateInvite(i, "role", e.target.value)}
                          className="h-11 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 focus:border-blue-300 focus:ring-blue-200"
                        >
                          <option value="agent">Agent</option>
                          <option value="broker">Broker</option>
                        </select>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 shrink-0 text-gray-400 hover:text-red-500"
                          onClick={() => removeInvite(i)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </motion.div>
                    ))}
                  </div>
                </div>
              </StepBody>
              <StepFooter inlineMsg={inlineMsg}>
                <Button variant="ghost" onClick={goBack} disabled={loading} className="text-gray-500 gap-1">
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button
                  onClick={handleStep2}
                  disabled={loading}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 text-white gap-2 h-12 text-sm font-medium"
                >
                  {loading ? "Saving…" : "Continue"}
                  {!loading && <ArrowRight className="h-4 w-4" />}
                </Button>
              </StepFooter>
            </StepCard>
          )}

          {step === 3 && (
            <StepCard key="crm">
              <StepHeader
                title="CRM connection"
                subtitle="Connect your CRM or use LeadHandler standalone. You can always change this later."
              />
              <StepBody>
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setSelectedCrmOption("none")}
                    className={`w-full rounded-xl border-2 p-5 text-left transition-all duration-200 ${
                      selectedCrmOption === "none" && !crmConnected
                        ? "border-blue-500 bg-blue-50/40 shadow-sm"
                        : "border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                    }`}
                  >
                    <div className="flex items-start gap-3.5">
                      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        selectedCrmOption === "none" && !crmConnected ? "bg-blue-100" : "bg-gray-100"
                      }`}>
                        <MessageSquare className={`h-5 w-5 ${
                          selectedCrmOption === "none" && !crmConnected ? "text-blue-600" : "text-gray-400"
                        }`} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-gray-900 text-sm">No CRM needed</span>
                          <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">Default</span>
                        </div>
                        <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                          I use Zillow, Facebook, website forms, or other lead sources. Forward leads to your LeadHandler number and the AI handles the rest.
                        </p>
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedCrmOption("connect")}
                    className={`w-full rounded-xl border-2 p-5 text-left transition-all duration-200 ${
                      selectedCrmOption === "connect" || crmConnected
                        ? "border-blue-500 bg-blue-50/40 shadow-sm"
                        : "border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                    }`}
                  >
                    <div className="flex items-start gap-3.5">
                      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        selectedCrmOption === "connect" || crmConnected ? "bg-blue-100" : "bg-gray-100"
                      }`}>
                        <Link2 className={`h-5 w-5 ${
                          selectedCrmOption === "connect" || crmConnected ? "text-blue-600" : "text-gray-400"
                        }`} />
                      </div>
                      <div>
                        <span className="font-semibold text-gray-900 text-sm">Connect your CRM</span>
                        <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                          Follow Up Boss, kvCORE, or Sierra Interactive. Automatically push qualified leads so your agents can follow up instantly.
                        </p>
                      </div>
                    </div>
                  </button>

                  {(selectedCrmOption === "connect" || crmConnected) && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      className="overflow-hidden"
                    >
                      <div className="pt-1">
                        <CrmPickerGrid
                          variant="onboarding"
                          onConnectionChange={(connected) => setCrmConnected(connected)}
                        />
                      </div>
                    </motion.div>
                  )}
                </div>
              </StepBody>
              <StepFooter inlineMsg={inlineMsg}>
                <Button variant="ghost" onClick={goBack} disabled={loading} className="text-gray-500 gap-1">
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button
                  onClick={handleStep3}
                  disabled={loading}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 text-white gap-2 h-12 text-sm font-medium"
                >
                  {loading ? "Saving…" : "Continue"}
                  {!loading && <ArrowRight className="h-4 w-4" />}
                </Button>
              </StepFooter>
            </StepCard>
          )}

          {step === 4 && (
            <StepCard key="launch">
              <StepHeader
                title="AI preferences &amp; launch"
                subtitle="Configure your AI, review your setup, and go live."
              />
              <StepBody>
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">AI conversation style</p>
                  {TONE_OPTIONS.map((tone) => (
                    <button
                      key={tone.key}
                      type="button"
                      onClick={() => setConversationStyle(tone.key)}
                      className={`w-full rounded-xl border-2 p-4 text-left transition-all duration-200 ${
                        conversationStyle === tone.key
                          ? "border-blue-500 bg-blue-50/40 shadow-sm"
                          : "border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-semibold text-gray-900 text-sm">{tone.label}</span>
                        {tone.recommended && (
                          <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">Recommended</span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 leading-relaxed">{tone.desc}</p>
                    </button>
                  ))}
                </div>

                {conversationStyle && DEMO_CONVERSATIONS[conversationStyle] && (
                  <motion.div
                    key={conversationStyle}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-gray-200 bg-gray-50 p-4"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 mb-3">Preview conversation</p>
                    <div className="space-y-2">
                      {DEMO_CONVERSATIONS[conversationStyle].map((msg, i) => (
                        <div
                          key={i}
                          className={`flex ${msg.from === "assistant" ? "justify-start" : "justify-end"}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                              msg.from === "assistant"
                                ? "bg-white border border-gray-200 text-gray-700"
                                : "bg-blue-600 text-white"
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}

                <div className="rounded-xl border-2 border-gray-200 bg-gray-50/50 p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex-1 pr-4">
                      <div className="flex items-center gap-2 mb-1">
                        <Sparkles className="h-4 w-4 text-blue-600" />
                        <span className="text-sm font-semibold text-gray-900">Post-Qualification Commitment System</span>
                      </div>
                      <p className="text-xs text-gray-500 leading-relaxed">
                        After qualifying a lead, the AI offers and secures a next step (consultation, follow-up call, showing) before handing off to the agent. Leads arrive with a committed appointment — not just a name.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCommitmentEnabled(!commitmentEnabled)}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                        commitmentEnabled ? "bg-blue-600" : "bg-gray-300"
                      }`}
                    >
                      <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        commitmentEnabled ? "translate-x-6" : "translate-x-1"
                      }`} />
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-gray-200 bg-gray-50/50 p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Send className="h-4 w-4 text-gray-500" />
                    <p className="text-sm font-medium text-gray-700">Send a test message</p>
                  </div>
                  <p className="text-xs text-gray-500">See how your AI responds by sending a test SMS to your phone.</p>
                  {!testSent ? (
                    <div className="flex items-center gap-2">
                      <Input
                        type="tel"
                        value={testPhone}
                        onChange={(e) => setTestPhone(e.target.value)}
                        placeholder="+1 555 000 0000"
                        className={`${inputClass} flex-1`}
                      />
                      <Button
                        onClick={handleSendTest}
                        disabled={testSending || !testPhone.trim() || !smsNumber}
                        className="shrink-0 bg-gray-900 hover:bg-gray-800 text-white gap-1.5 h-11"
                      >
                        {testSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        {testSending ? "Sending…" : "Send"}
                      </Button>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-emerald-100 bg-emerald-50/50 p-3 text-center">
                      <p className="text-sm text-emerald-700 font-medium flex items-center justify-center gap-2">
                        <CheckCircle className="h-4 w-4" />
                        Test message sent! Check your phone.
                      </p>
                    </div>
                  )}
                  {!smsNumber && (
                    <p className="text-xs text-amber-600 flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Your SMS number hasn&apos;t been provisioned yet. Go back to Step 1 to set it up.
                    </p>
                  )}
                </div>

                <div className="rounded-xl border-2 border-blue-200 bg-gradient-to-br from-blue-50/60 to-white p-5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 mb-3">Final review</p>
                  <div className="space-y-2.5">
                    {smsNumber && (
                      <div className="flex items-center justify-between py-1">
                        <span className="text-sm text-gray-600">Your number</span>
                        <span className="text-sm font-semibold text-gray-900">{smsNumber}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between py-1">
                      <span className="text-sm text-gray-600">Agent seats</span>
                      <span className="text-sm font-semibold text-gray-900">{agentCount}</span>
                    </div>
                    <div className="flex items-center justify-between py-1">
                      <span className="text-sm text-gray-600">Estimated monthly</span>
                      <span className="text-sm font-bold text-blue-600">${monthlyPrice.toLocaleString()}/mo</span>
                    </div>
                    <div className="flex items-center justify-between py-1">
                      <span className="text-sm text-gray-600">AI style</span>
                      <span className="text-sm font-semibold text-gray-900 capitalize">{conversationStyle}</span>
                    </div>
                    <div className="flex items-center justify-between py-1">
                      <span className="text-sm text-gray-600">Commitment system</span>
                      <span className={`text-sm font-semibold ${commitmentEnabled ? "text-emerald-600" : "text-gray-400"}`}>
                        {commitmentEnabled ? "Enabled" : "Disabled"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
                  <div className="flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-amber-600" />
                    <span className="text-xs font-semibold text-gray-700">Imported lead consent</span>
                  </div>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Where does the prior express consent for the leads you&apos;ll be importing from your CRM come from? This is recorded for compliance.
                  </p>
                  <select
                    className="w-full h-10 text-xs rounded-lg border border-gray-200 bg-white px-3 text-gray-700 focus:border-blue-300 focus:ring-blue-200"
                    value={importConsentSource}
                    onChange={(e) => setImportConsentSource(e.target.value)}
                  >
                    <option value="">Not specified</option>
                    <option value="crm_legacy">Existing CRM relationship</option>
                    <option value="broker_attestation">Broker attestation (we have prior consent)</option>
                    <option value="captured_at_signup">Consent captured at lead signup</option>
                    <option value="double_opt_in">Double opt-in confirmation</option>
                    <option value="other">Other / documented elsewhere</option>
                  </select>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={importConsentOverride}
                      onChange={(e) => setImportConsentOverride(e.target.checked)}
                      className="rounded border-gray-300 text-blue-600 mt-0.5 h-4 w-4"
                    />
                    <div>
                      <p className="text-[11px] font-medium text-gray-700">Allow auto-text for unknown-consent imports</p>
                      <p className="text-[11px] text-gray-500 leading-relaxed">
                        When OFF, imported leads with unknown consent are stored but never auto-texted. Turn ON only if your attestation above covers them.
                      </p>
                    </div>
                  </label>
                </div>

                <label className="flex items-start gap-3 cursor-pointer rounded-xl border border-gray-200 bg-white p-4">
                  <input
                    type="checkbox"
                    checked={smsConsentAgreed}
                    onChange={(e) => setSmsConsentAgreed(e.target.checked)}
                    className="rounded border-gray-300 text-blue-600 mt-0.5 h-4 w-4"
                  />
                  <div>
                    <div className="flex items-center gap-1.5 mb-1">
                      <Shield className="h-3.5 w-3.5 text-gray-500" />
                      <span className="text-xs font-semibold text-gray-700">SMS &amp; Voice Consent</span>
                    </div>
                    <p className="text-[11px] text-gray-500 leading-relaxed">
                      I confirm that all inbound leads have given prior express consent for SMS and voice communication. I accept responsibility for lead consent compliance under TCPA, and agree to LeadHandler&apos;s Terms of Service and Acceptable Use Policy.
                    </p>
                  </div>
                </label>
              </StepBody>
              <StepFooter inlineMsg={inlineMsg}>
                <Button variant="ghost" onClick={goBack} disabled={loading} className="text-gray-500 gap-1">
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
                <Button
                  onClick={handleLaunch}
                  disabled={loading || !smsConsentAgreed || !smsNumber}
                  className="flex-1 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-700 hover:to-blue-600 text-white gap-2 h-12 text-sm font-medium shadow-lg shadow-blue-500/25 disabled:opacity-50"
                >
                  {loading ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> Launching…</>
                  ) : (
                    <><Rocket className="h-4 w-4" /> Launch LeadHandler</>
                  )}
                </Button>
              </StepFooter>
            </StepCard>
          )}

        </AnimatePresence>
      </div>
    </div>
  );
}
