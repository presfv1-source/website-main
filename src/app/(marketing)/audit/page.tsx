import type { Metadata } from "next";
import { Clock, FileText, Search } from "lucide-react";
import { Footer } from "@/components/marketing/Footer";
import { Navbar } from "@/components/marketing/Navbar";
import { AuditForm } from "@/components/marketing/audit-form";
import { createPageMetadata } from "@/lib/seo";

export const metadata: Metadata = createPageMetadata({
  title: "Free Lead Response Audit",
  description:
    "Get a free lead response audit for your real estate brokerage. See how fast your team responds to online leads and where lead opportunities are slipping through.",
  path: "/audit",
  keywords: ["free real estate lead audit", "lead response audit", "speed to lead audit"],
});

const STEPS = [
  {
    icon: Search,
    title: "We mystery-shop your funnel",
    body: "We submit a test lead the way a real buyer would, through your main lead source.",
  },
  {
    icon: Clock,
    title: "We time the response",
    body: "How long until first contact by call or text, and how many follow-up touches actually happen.",
  },
  {
    icon: FileText,
    title: "You get the report",
    body: "A clear readout of where leads leak in the first five minutes and what to fix first.",
  },
];

export default function AuditPage() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <Navbar />
      <main className="flex-1">
        <section className="px-4 pb-20 pt-24 sm:px-8 sm:pt-28">
          <div className="mx-auto max-w-[760px] text-center">
            <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">
              Free pipeline audit
            </p>
            <h1
              className="text-3xl font-normal leading-[1.08] tracking-[-0.02em] text-slate-900 sm:text-4xl lg:text-[46px]"
              style={{ fontFamily: "var(--font-instrument-serif, 'Instrument Serif', serif)" }}
            >
              See exactly where your brokerage is losing online leads.
            </h1>
            <p className="mx-auto mt-5 max-w-[570px] text-[16px] leading-[1.7] text-slate-500">
              Most brokerages think they respond fast. Most do not. We will mystery-shop your lead
              funnel and send a practical report showing what happens after a new lead comes in.
            </p>
          </div>

          <div className="mx-auto mt-12 grid max-w-[900px] grid-cols-1 gap-4 md:grid-cols-3">
            {STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <div key={step.title} className="rounded-2xl border border-slate-200 bg-slate-50 p-6">
                  <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600">
                    <Icon className="h-5 w-5 text-white" strokeWidth={1.8} />
                  </div>
                  <h2 className="mb-1.5 text-[15px] font-semibold text-slate-900">{step.title}</h2>
                  <p className="text-[13px] leading-[1.65] text-slate-500">{step.body}</p>
                </div>
              );
            })}
          </div>

          <div className="mx-auto mt-12 max-w-[560px]">
            <AuditForm />
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
