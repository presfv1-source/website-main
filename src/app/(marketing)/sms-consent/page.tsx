"use client";

import { useState } from "react";
import Link from "next/link";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";
import { SMS_CONSENT_TEXT as CONSENT_TEXT } from "@/lib/sms/consent-text";

const INPUT_CLASSES =
  "w-full h-11 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors";

export default function SmsConsentPage() {
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [interest, setInterest] = useState("");
  const [consent, setConsent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/sms-consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          interest: interest.trim() || null,
          consent: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        setError(data.error || "Something went wrong. Please try again.");
        return;
      }
      setSubmitted(true);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Navbar />

      <main className="min-h-screen bg-transparent pt-24 pb-16 px-4 sm:px-6">
        <div className="mx-auto max-w-md">
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] backdrop-blur-sm p-8">
            {submitted ? (
              <div className="text-center py-8">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15">
                  <svg className="h-6 w-6 text-emerald-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                </div>
                <h2 className="text-xl font-semibold text-[var(--ink)] mb-2">
                  Thanks — your inquiry has been received.
                </h2>
                <p className="text-sm text-[var(--muted)]">
                  A licensed real estate agent will follow up with you shortly.
                </p>
              </div>
            ) : (
              <>
                <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)] mb-2">
                  Request Real Estate Information
                </h1>
                <p className="text-sm text-[var(--muted)] leading-relaxed mb-8">
                  Submit your information to receive conversational text messages regarding your real estate inquiry.
                </p>

                <form onSubmit={handleSubmit} className="space-y-5">
                  <div>
                    <label htmlFor="fullName" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                      Full Name
                    </label>
                    <input
                      id="fullName"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className={INPUT_CLASSES}
                      placeholder="Jane Smith"
                    />
                  </div>

                  <div>
                    <label htmlFor="phone" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                      Mobile Phone Number
                    </label>
                    <input
                      id="phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className={INPUT_CLASSES}
                      placeholder="(555) 123-4567"
                    />
                  </div>

                  <div>
                    <label htmlFor="interest" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                      Property / Area of Interest
                      <span className="ml-1 text-[var(--subtle)] font-normal">(optional)</span>
                    </label>
                    <input
                      id="interest"
                      type="text"
                      value={interest}
                      onChange={(e) => setInterest(e.target.value)}
                      className={INPUT_CLASSES}
                      placeholder="e.g. Downtown Austin condos"
                    />
                  </div>

                  <p className="text-xs text-[var(--muted)] leading-relaxed pt-1">
                    By submitting this form, you agree to receive conversational text messages from LeadHandler.ai and/or a licensed real estate agent regarding your real estate inquiry. Message frequency varies. Message and data rates may apply. Reply STOP to opt out and HELP for help. Consent is not a condition of purchase. View our{" "}
                    <Link href="https://leadhandler.ai/privacy" className="underline text-blue-400 hover:text-blue-300">
                      Privacy Policy
                    </Link>{" "}
                    and{" "}
                    <Link href="https://leadhandler.ai/terms" className="underline text-blue-400 hover:text-blue-300">
                      Terms of Service
                    </Link>.
                  </p>

                  <div className="flex items-start gap-3 pt-2">
                    <input
                      id="smsConsent"
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-white/20 bg-white/[0.04] text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <label htmlFor="smsConsent" className="text-xs text-[var(--ink)] leading-relaxed cursor-pointer">
                      I agree to receive conversational text messages from LeadHandler.ai and/or a licensed real estate agent regarding my real estate inquiry. Message frequency varies. Message and data rates may apply. Reply STOP to opt out and HELP for help. Consent is not a condition of purchase. I have reviewed the{" "}
                      <Link href="https://leadhandler.ai/privacy" className="underline text-blue-400 hover:text-blue-300">
                        Privacy Policy
                      </Link>{" "}
                      and{" "}
                      <Link href="https://leadhandler.ai/terms" className="underline text-blue-400 hover:text-blue-300">
                        Terms of Service
                      </Link>.
                    </label>
                  </div>
                  <p className="text-[11px] text-[var(--subtle)] leading-relaxed -mt-2 ml-7">
                    SMS consent is collected through this form for compliance verification purposes.
                  </p>

                  {error ? (
                    <p className="text-sm text-red-400 -mt-2" role="alert">
                      {error}
                    </p>
                  ) : null}

                  <button
                    type="submit"
                    disabled={!name.trim() || !phone.trim() || !consent || submitting}
                    className="w-full h-11 rounded-lg bg-blue-600 text-white text-sm font-semibold transition-colors hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submitting ? "Submitting..." : "Submit Inquiry"}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </main>

      <Footer />
    </>
  );
}
