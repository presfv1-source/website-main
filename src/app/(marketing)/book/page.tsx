"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Calendar, ArrowLeft } from "lucide-react";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";
import { track } from "@/lib/analytics";

// Set NEXT_PUBLIC_BOOKING_URL to your Google Calendar appointment-scheduling
// link (or a Cal.com embed URL) to render the live scheduler.
const BOOKING_URL = process.env.NEXT_PUBLIC_BOOKING_URL;

export default function BookPage() {
  useEffect(() => {
    track("booking_opened", { from: "book_page" });
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <Navbar />
      <main className="flex-1">
        <section className="px-4 sm:px-8 pt-28 sm:pt-32 pb-20">
          <div className="mx-auto max-w-[820px] text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 mb-4">
              Book a demo
            </p>
            <h1
              className="text-3xl sm:text-4xl lg:text-[44px] font-normal tracking-[-0.02em] text-slate-900 leading-[1.08]"
              style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
            >
              See LeadHandler run your{" "}
              <span className="text-slate-400">online lead flow</span>
            </h1>
            <p className="text-[16px] text-slate-500 leading-[1.7] mt-5 max-w-[560px] mx-auto">
              Pick a time below. We&apos;ll walk through your lead sources, your agent setup, and
              show you exactly how the system handles a lead from first contact to agent handoff.
            </p>
          </div>

          <div className="mx-auto max-w-[900px] mt-12">
            {BOOKING_URL ? (
              <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
                <iframe
                  src={BOOKING_URL}
                  title="Book a LeadHandler demo"
                  className="w-full"
                  style={{ height: "720px", border: 0 }}
                  loading="lazy"
                />
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-blue-50">
                  <Calendar className="h-6 w-6 text-blue-600" strokeWidth={1.8} />
                </div>
                <p className="text-[15px] font-semibold text-slate-800">Scheduler embed goes here</p>
                <p className="mt-1.5 text-[13px] text-slate-500 max-w-md mx-auto leading-[1.6]">
                  Set <code className="text-slate-600">NEXT_PUBLIC_BOOKING_URL</code> to your Google
                  Calendar appointment-scheduling link to render it here. Meanwhile, reach us at{" "}
                  <a href="tel:+14092043334" className="text-blue-600 no-underline">(409) 204-3334</a>{" "}
                  or{" "}
                  <a href="mailto:support@leadhandler.ai" className="text-blue-600 no-underline">
                    support@leadhandler.ai
                  </a>
                  .
                </p>
              </div>
            )}
          </div>

          <div className="text-center mt-8">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 no-underline hover:text-slate-800 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" /> Back to home
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
