import type { Metadata } from "next";
import Link from "next/link";
import { MessageSquare, Route, Users, LayoutDashboard, ArrowRight } from "lucide-react";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";
import { SectionLabel } from "@/components/marketing/SectionLabel";
import { CONTAINER, PAGE_PADDING } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { HOW_IT_WORKS_STEPS } from "@/lib/marketingContent";

export const metadata: Metadata = {
  title: "How It Works — From Lead to Booked Appointment",
  description:
    "See the LeadHandler.ai pipeline: AI voice and SMS response under 60 seconds, qualification on the 4 W's, next-step capture, and routing to the right agent.",
  alternates: { canonical: "/how-it-works" },
  openGraph: {
    title: "How It Works — LeadHandler.ai",
    description:
      "From inbound lead to booked appointment, automated end-to-end.",
    url: "/how-it-works",
    type: "website",
  },
};

const stepIcons = [Users, MessageSquare, Route, LayoutDashboard];
const stepColors = [
  { bg: "bg-blue-500/15", icon: "text-blue-400", ring: "ring-blue-500/20", connector: "from-blue-500/30 to-blue-500/10" },
  { bg: "bg-emerald-500/15", icon: "text-emerald-400", ring: "ring-emerald-500/20", connector: "from-emerald-500/30 to-emerald-500/10" },
  { bg: "bg-purple-500/15", icon: "text-purple-400", ring: "ring-purple-500/20", connector: "from-purple-500/30 to-purple-500/10" },
  { bg: "bg-amber-500/15", icon: "text-amber-400", ring: "ring-amber-500/20", connector: "from-amber-500/30 to-amber-500/10" },
];

export default function HowItWorksPage() {
  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <Navbar />

      <section className="py-16 md:py-24 bg-[var(--section-dark)]">
        <div className={cn(CONTAINER, PAGE_PADDING, "text-center max-w-2xl mx-auto")}>
          <SectionLabel className="mb-4">How it works</SectionLabel>
          <h1 className="font-display text-3xl md:text-5xl font-extrabold tracking-[-0.02em] text-[var(--ink)] leading-[1.1]">
            From first text to agent
            <span className="block mt-1 bg-gradient-to-r from-blue-400 to-blue-300 bg-clip-text text-transparent">
              in seconds.
            </span>
          </h1>
          <p className="mt-5 font-sans text-[var(--muted)] text-base sm:text-lg leading-relaxed max-w-lg mx-auto">
            From first text to routed conversation — all logged. Here&apos;s the
            step-by-step process that makes it happen.
          </p>
        </div>
      </section>

      <main className={cn(CONTAINER, PAGE_PADDING, "flex-1 py-12 md:py-20")}>
        <ol className="space-y-0 max-w-3xl mx-auto relative">
          {HOW_IT_WORKS_STEPS.map((step, i) => {
            const Icon = stepIcons[i] ?? Users;
            const color = stepColors[i] ?? stepColors[0];
            const isLast = i === HOW_IT_WORKS_STEPS.length - 1;

            return (
              <li key={step.title} className="relative flex gap-6 md:gap-8 pb-10 md:pb-14">
                <div className="flex flex-col items-center">
                  <div
                    className={cn(
                      "flex shrink-0 w-14 h-14 rounded-2xl items-center justify-center shadow-sm ring-4",
                      color.bg,
                      color.ring
                    )}
                  >
                    <Icon className={cn("h-6 w-6", color.icon)} aria-hidden />
                  </div>
                  {!isLast && (
                    <div className={cn("w-px flex-1 mt-3 bg-gradient-to-b", color.connector)} />
                  )}
                </div>
                <div className="min-w-0 pt-1 flex-1">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--subtle)] mb-2">
                    <span className={cn("inline-flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold", color.bg, color.icon)}>
                      {i + 1}
                    </span>
                    Step {i + 1}
                  </span>
                  <h2 className="font-display font-bold text-[var(--ink)] text-xl md:text-2xl tracking-[-0.01em] mt-1">
                    {step.title}
                  </h2>
                  <p className="font-sans text-[var(--muted)] mt-2 leading-relaxed text-[15px]">
                    {step.body}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>

        <div className="mt-10 md:mt-16 max-w-3xl mx-auto">
          <div className="rounded-2xl border border-blue-500/20 bg-blue-500/[0.06] p-6 md:p-8 text-center">
            <h3 className="font-display font-bold text-lg text-[var(--ink)] mb-2">
              Ready to get started?
            </h3>
            <p className="text-sm text-[var(--muted)] mb-5 max-w-md mx-auto">
              Sign up and have LeadHandler qualifying and routing your leads in minutes.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                href="/signup"
                className="mkt-btn-primary gap-2"
              >
                Get Started
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/contact"
                className="mkt-btn-secondary"
              >
                Talk to Sales
              </Link>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
