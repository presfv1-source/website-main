"use client";

import { useState } from "react";
import Link from "next/link";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";

const INPUT_CLASSES =
  "w-full h-11 rounded-lg border border-[var(--border)] bg-white px-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors";

const SELECT_CLASSES =
  "w-full h-11 rounded-lg border border-[var(--border)] bg-white px-3.5 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors appearance-none";

export default function DemoInquiryPage() {
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [interestType, setInterestType] = useState("");
  const [preferredArea, setPreferredArea] = useState("");
  const [timeline, setTimeline] = useState("");
  const [notes, setNotes] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const res = await fetch("/api/real-estate-inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          interestType,
          preferredArea: preferredArea.trim(),
          timeline,
          notes: notes.trim(),
          smsConsent,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error?.message || "Something went wrong. Please try again.");
      }

      setSubmitted(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Navbar />

      <main className="min-h-screen bg-white">
        <section className="py-16 md:py-20 bg-[var(--off)]">
          <div className="mx-auto max-w-2xl px-4 sm:px-6 text-center">
            <p className="text-sm font-semibold text-blue-600 tracking-wide uppercase mb-3">
              LeadHandler LLC
            </p>
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-[-0.5px] text-[var(--ink)]">
              Submit a Real Estate Inquiry
            </h1>
            <p className="mt-4 text-[var(--muted)] text-base sm:text-lg leading-relaxed max-w-xl mx-auto">
              LeadHandler LLC helps consumers connect with licensed real estate agents.
              When you submit an inquiry below, our team will follow up with you about your
              real estate needs, answer questions, and coordinate next steps including appointment scheduling.
            </p>
            <p className="mt-3 text-sm font-medium text-[var(--ink2)]">
              LeadHandler LLC is the operator of this inquiry form and follow-up messaging program.
            </p>
          </div>
        </section>

        <section className="py-12 md:py-16">
          <div className="mx-auto max-w-lg px-4 sm:px-6">
            {submitted ? (
              <div className="rounded-2xl border border-[var(--border)] bg-white p-8 text-center shadow-sm">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50">
                  <svg className="h-6 w-6 text-emerald-600" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                </div>
                <h2 className="text-xl font-semibold text-[var(--ink)] mb-2">
                  Thank you — your inquiry has been received.
                </h2>
                <p className="text-sm text-[var(--muted)] leading-relaxed">
                  A licensed real estate agent will follow up with you shortly
                  {smsConsent ? " via text message and/or email" : " via email"}.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-[var(--border)] bg-white p-6 sm:p-8 shadow-sm">
                <form onSubmit={handleSubmit} className="space-y-5">
                  <div>
                    <label htmlFor="fullName" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                      Full Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="fullName"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className={INPUT_CLASSES}
                      placeholder="Jane Smith"
                    />
                  </div>

                  <div>
                    <label htmlFor="phone" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                      Mobile Phone Number <span className="text-red-500">*</span>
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
                    <label htmlFor="email" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                      Email Address <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={INPUT_CLASSES}
                      placeholder="jane@example.com"
                    />
                  </div>

                  <div>
                    <label htmlFor="interestType" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                      Are you looking to buy, sell, or both? <span className="text-red-500">*</span>
                    </label>
                    <select
                      id="interestType"
                      required
                      value={interestType}
                      onChange={(e) => setInterestType(e.target.value)}
                      className={SELECT_CLASSES}
                    >
                      <option value="" disabled>Select one...</option>
                      <option value="buy">Buy</option>
                      <option value="sell">Sell</option>
                      <option value="both">Both</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="preferredArea" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                      Preferred Area <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="preferredArea"
                      type="text"
                      required
                      value={preferredArea}
                      onChange={(e) => setPreferredArea(e.target.value)}
                      className={INPUT_CLASSES}
                      placeholder="e.g. Houston Heights, Katy, Sugar Land"
                    />
                  </div>

                  <div>
                    <label htmlFor="timeline" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                      Timeline <span className="text-red-500">*</span>
                    </label>
                    <select
                      id="timeline"
                      required
                      value={timeline}
                      onChange={(e) => setTimeline(e.target.value)}
                      className={SELECT_CLASSES}
                    >
                      <option value="" disabled>Select one...</option>
                      <option value="immediately">Immediately</option>
                      <option value="1-3 months">1–3 months</option>
                      <option value="3-6 months">3–6 months</option>
                      <option value="6-12 months">6–12 months</option>
                      <option value="just exploring">Just exploring</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="notes" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                      Additional Notes
                      <span className="ml-1 text-[var(--subtle)] font-normal">(optional)</span>
                    </label>
                    <textarea
                      id="notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className={`${INPUT_CLASSES} h-auto py-2.5`}
                      rows={3}
                      placeholder="Anything else you'd like us to know..."
                    />
                  </div>

                  <div className="border-t border-[var(--border)] pt-5 space-y-4">
                    <div className="flex items-start gap-3">
                      <input
                        id="smsConsent"
                        type="checkbox"
                        checked={smsConsent}
                        onChange={(e) => setSmsConsent(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 bg-white text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                      <label htmlFor="smsConsent" className="text-xs text-[var(--ink)] leading-relaxed cursor-pointer">
                        I agree to receive conversational text messages from LeadHandler LLC about my real estate inquiry, including follow-up questions and appointment coordination. Message frequency varies. Message and data rates may apply. Reply STOP to opt out and HELP for help. Consent is not a condition of purchase.
                      </label>
                    </div>

                    <p className="text-xs text-[var(--muted)] leading-relaxed">
                      Message frequency varies. Message and data rates may apply. Reply STOP to opt out and HELP for help. View our{" "}
                      <Link href="/privacy" className="font-medium text-blue-600 hover:underline">
                        Privacy Policy
                      </Link>{" "}
                      and{" "}
                      <Link href="/terms" className="font-medium text-blue-600 hover:underline">
                        Terms &amp; Conditions
                      </Link>.
                    </p>
                  </div>

                  {error && (
                    <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 rounded-lg bg-blue-600 text-white text-sm font-semibold transition-colors hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submitting ? "Submitting..." : "Submit Inquiry"}
                  </button>
                </form>
              </div>
            )}

            <div className="mt-8 text-center space-y-2">
              <p className="text-xs text-[var(--muted)]">
                <strong className="text-[var(--ink)]">LeadHandler LLC</strong> &middot;{" "}
                <a href="mailto:support@leadhandler.ai" className="text-blue-600 hover:underline">
                  support@leadhandler.ai
                </a>
              </p>
              <p className="text-[11px] text-[var(--subtle)] leading-relaxed max-w-sm mx-auto">
                LeadHandler LLC connects consumers with licensed real estate professionals
                for inquiry follow-up and appointment coordination.
              </p>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </>
  );
}
