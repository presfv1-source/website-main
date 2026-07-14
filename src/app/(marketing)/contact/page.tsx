"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";
import { FadeUp } from "@/components/marketing/FadeUp";
import { SectionLabel } from "@/components/marketing/SectionLabel";
import { CONTAINER, PAGE_PADDING } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { Mail, Phone, MapPin, Clock, ArrowRight } from "lucide-react";

const AGENTS_OPTIONS = ["1-5", "6-15", "16-40", "40+"];
const COMPANY_PHONE_DISPLAY = process.env.NEXT_PUBLIC_COMPANY_PHONE_DISPLAY?.trim() ?? "";
const COMPANY_PHONE_TEL = process.env.NEXT_PUBLIC_COMPANY_PHONE_TEL?.trim() ?? "";

const CONTACT_INFO = [
  {
    icon: Mail,
    label: "Email",
    value: "support@leadhandler.ai",
    href: "mailto:support@leadhandler.ai",
  },
  ...(COMPANY_PHONE_DISPLAY
    ? [{
        icon: Phone,
        label: "Phone",
        value: COMPANY_PHONE_DISPLAY,
        href: COMPANY_PHONE_TEL ? `tel:${COMPANY_PHONE_TEL}` : undefined,
      }]
    : []),
  {
    icon: MapPin,
    label: "Location",
    value: "Houston, TX",
  },
  {
    icon: Clock,
    label: "Response time",
    value: "Usually within a few hours",
  },
];

const INPUT_CLASSES =
  "w-full h-11 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-3 font-sans text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none transition-all duration-200";

export default function ContactPage() {
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    name: "",
    brokerage: "",
    email: "",
    phone: "",
    agents: "",
    message: "",
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          email: form.email,
          brokerage: form.brokerage || undefined,
          phone: form.phone || undefined,
          interest: form.agents || undefined,
          message: form.message,
        }),
      });
      const data = await res.json();
      if (data.success !== false) {
        setSubmitted(true);
        toast.success("Message sent! We'll be in touch within a few hours.");
      }
      else setError((data.error as { message?: string })?.message ?? "Something went wrong. Email us at support@leadhandler.ai.");
    } catch {
      setError("Could not send. Email us at support@leadhandler.ai.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <Navbar />
      <main>
        <section className="pt-16 pb-10 md:pt-24 md:pb-14 bg-[var(--section-dark)]">
          <div className={cn(CONTAINER, PAGE_PADDING, "text-center max-w-2xl mx-auto")}>
            <SectionLabel className="mb-4">Contact</SectionLabel>
            <h1 className="text-3xl md:text-[42px] md:leading-[1.15] font-extrabold tracking-[-0.5px] text-[var(--ink)]">
              Let&apos;s talk about your brokerage.
            </h1>
            <p className="mt-4 text-[var(--muted)] text-base sm:text-lg leading-relaxed max-w-lg mx-auto">
              Whether you want a demo, have questions about pricing, or want to talk about your specific setup — we&apos;re here.
            </p>
          </div>
        </section>
        <FadeUp>
          <section className="py-16 md:py-24 bg-[var(--white)]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-start max-w-5xl mx-auto">
                <div className="lg:pt-4">
                  <h2 className="font-display font-bold text-xl text-[var(--ink)] mb-3">Get in touch</h2>
                  <p className="font-sans text-[var(--muted)] text-base leading-relaxed mb-8">
                    Real humans, fast replies. Reach out however works best for you.
                  </p>
                  <div className="space-y-5">
                    {CONTACT_INFO.map((item) => {
                      const Icon = item.icon;
                      const content = (
                        <div className="flex items-start gap-4">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
                            <Icon className="h-[18px] w-[18px]" />
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-[var(--subtle)] uppercase tracking-wider mb-0.5">{item.label}</p>
                            <p className="text-sm font-medium text-[var(--ink)]">{item.value}</p>
                          </div>
                        </div>
                      );
                      if (item.href) {
                        return (
                          <a
                            key={item.label}
                            href={item.href}
                            className="block rounded-xl p-3 -mx-3 transition-colors duration-200 hover:bg-white/[0.04] no-underline"
                          >
                            {content}
                          </a>
                        );
                      }
                      return (
                        <div key={item.label} className="p-3 -mx-3">
                          {content}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-6 sm:p-8 max-w-md lg:max-w-none mx-auto lg:mx-0" style={{ boxShadow: "var(--shadow-xl)" }}>
                  {submitted ? (
                    <div className="text-center py-12">
                      <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 flex items-center justify-center mx-auto mb-4">
                        <svg className="h-7 w-7 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                      </div>
                      <p className="font-display font-bold text-[var(--ink)] text-xl mb-2">
                        Thanks!
                      </p>
                      <p className="font-sans text-[var(--muted)] text-sm leading-relaxed">
                        We&apos;ll be in touch within a few hours.
                      </p>
                    </div>
                  ) : (
                    <>
                      {error && (
                        <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-3 mb-5">
                          <p className="text-sm text-red-400 font-sans font-medium">{error}</p>
                        </div>
                      )}
                    <form onSubmit={handleSubmit} className="space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                        <div>
                          <label
                            htmlFor="name"
                            className="block text-[13px] font-sans font-semibold text-[var(--ink)] mb-1.5"
                          >
                            Full name
                          </label>
                          <input
                            id="name"
                            type="text"
                            required
                            value={form.name}
                            onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
                            className={INPUT_CLASSES}
                            placeholder="Your name"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="brokerage"
                            className="block text-[13px] font-sans font-semibold text-[var(--ink)] mb-1.5"
                          >
                            Brokerage name
                          </label>
                          <input
                            id="brokerage"
                            type="text"
                            required
                            value={form.brokerage}
                            onChange={(e) =>
                              setForm((s) => ({ ...s, brokerage: e.target.value }))
                            }
                            className={INPUT_CLASSES}
                            placeholder="Your brokerage"
                          />
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="email"
                          className="block text-[13px] font-sans font-semibold text-[var(--ink)] mb-1.5"
                        >
                          Email
                        </label>
                        <input
                          id="email"
                          type="email"
                          required
                          value={form.email}
                          onChange={(e) => setForm((s) => ({ ...s, email: e.target.value }))}
                          className={INPUT_CLASSES}
                          placeholder="you@brokerage.com"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                        <div>
                          <label
                            htmlFor="phone"
                            className="block text-[13px] font-sans font-semibold text-[var(--ink)] mb-1.5"
                          >
                            Phone <span className="text-[var(--subtle)] font-normal">(optional)</span>
                          </label>
                          <input
                            id="phone"
                            type="tel"
                            value={form.phone}
                            onChange={(e) => setForm((s) => ({ ...s, phone: e.target.value }))}
                            className={INPUT_CLASSES}
                            placeholder="(555) 000-0000"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="agents"
                            className="block text-[13px] font-sans font-semibold text-[var(--ink)] mb-1.5"
                          >
                            Number of agents
                          </label>
                          <select
                            id="agents"
                            value={form.agents}
                            onChange={(e) =>
                              setForm((s) => ({ ...s, agents: e.target.value }))
                            }
                            className={INPUT_CLASSES}
                          >
                            <option value="">Select</option>
                            {AGENTS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="message"
                          className="block text-[13px] font-sans font-semibold text-[var(--ink)] mb-1.5"
                        >
                          Message
                        </label>
                        <textarea
                          id="message"
                          required
                          rows={4}
                          value={form.message}
                          onChange={(e) =>
                            setForm((s) => ({ ...s, message: e.target.value }))
                          }
                          className={cn(INPUT_CLASSES, "h-auto min-h-[110px] resize-none")}
                          placeholder="How can we help?"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full mkt-btn-primary rounded-xl px-6 py-3.5 font-sans font-semibold text-white min-h-[48px] disabled:opacity-70 transition-all"
                      >
                        {loading ? "Sending…" : "Send message"}
                      </button>
                    </form>
                    </>
                  )}
                </div>
              </div>
            </div>
          </section>
        </FadeUp>

        <FadeUp>
          <section className="py-14 md:py-20 bg-[var(--off)] border-t border-white/[0.06]">
            <div className={cn(CONTAINER, PAGE_PADDING)}>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-4xl mx-auto">
                {[
                  {
                    q: "How fast can I get started?",
                    a: "No technical setup needed. We\u2019ll help you connect your lead sources and set up routing.",
                  },
                  {
                    q: "Do you offer demos?",
                    a: "Yes. Book a call and we\u2019ll walk you through the full platform with your own brokerage in mind.",
                  },
                  {
                    q: "How do I get started?",
                    a: "Sign up on our website. You can be live in under 5 minutes.",
                  },
                ].map((item) => (
                  <div key={item.q} className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-6">
                    <h3 className="font-display font-bold text-[var(--ink)] text-[15px] mb-2">
                      {item.q}
                    </h3>
                    <p className="font-sans text-[var(--muted)] text-sm leading-relaxed">
                      {item.a}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </FadeUp>
        <Footer />
      </main>
    </div>
  );
}
