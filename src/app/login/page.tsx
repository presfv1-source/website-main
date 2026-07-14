import type { Metadata } from "next";
import { SignIn } from "@clerk/nextjs";
import Link from "next/link";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { NO_INDEX_ROBOTS } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "LeadHandler.ai — Sign in",
  description:
    "Automated SMS lead routing for real estate brokerages.",
  robots: NO_INDEX_ROBOTS,
};

export default function LoginPage() {
  return (
    <div className="min-h-screen flex">
      <div
        className={cn(
          "hidden lg:flex lg:w-1/2 flex-col justify-between p-10 xl:p-16",
          "bg-gradient-to-br from-blue-600 via-blue-700 to-blue-800"
        )}
      >
        <Link
          href="/"
          className="flex items-center gap-2.5 font-display font-bold text-xl text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 rounded-md"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/20 shadow-lg shadow-blue-900/25">
            <svg
              viewBox="0 0 14 14"
              fill="none"
              stroke="white"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
            >
              <path d="M2 7h9M7.5 3L11 7l-3.5 4" />
            </svg>
          </div>
          LeadHandler.ai
        </Link>
        <div>
          <h2 className="font-display font-bold text-3xl xl:text-4xl text-white tracking-tight mb-6">
            Every lead answered. Every agent informed.
          </h2>
          <ul className="space-y-4 font-sans text-white/90 text-sm">
            <li className="flex items-center gap-3">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
                <Check className="h-3.5 w-3.5 shrink-0 text-white" aria-hidden />
              </div>
              Instant SMS replies to every new lead
            </li>
            <li className="flex items-center gap-3">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
                <Check className="h-3.5 w-3.5 shrink-0 text-white" aria-hidden />
              </div>
              Automatic routing to the right agent
            </li>
            <li className="flex items-center gap-3">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
                <Check className="h-3.5 w-3.5 shrink-0 text-white" aria-hidden />
              </div>
              Full pipeline visibility for brokers
            </li>
          </ul>
          <div className="mt-10 pl-4 border-l-[3px] border-white/30 font-sans text-white/70 text-sm">
            Every inbound text answered instantly, qualified automatically, and routed to the right agent — no manual work required.
          </div>
        </div>
      </div>

      <div className="w-full lg:w-1/2 flex flex-col items-center justify-center bg-slate-50 px-4 py-12 sm:px-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden text-center mb-8">
            <Link
              href="/"
              className="inline-flex items-center gap-2 font-display font-bold text-xl text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-blue-700">
                <svg
                  viewBox="0 0 14 14"
                  fill="none"
                  stroke="white"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-3.5 w-3.5"
                >
                  <path d="M2 7h9M7.5 3L11 7l-3.5 4" />
                </svg>
              </div>
              LeadHandler.ai
            </Link>
          </div>
          <SignIn
            fallbackRedirectUrl="/app/dashboard"
            forceRedirectUrl="/app/dashboard"
            signUpUrl="/signup"
            appearance={{
              elements: {
                rootBox: "w-full",
                card: "shadow-xl rounded-2xl border border-slate-200 p-6 bg-white",
                headerTitle: "font-display font-bold text-2xl text-slate-900",
                headerSubtitle: "font-sans text-slate-500",
                socialButtonsBlockButton: "rounded-xl border border-slate-200 bg-white font-sans text-slate-700 hover:bg-slate-50 shadow-sm",
                formFieldLabel: "text-slate-700",
                formFieldInput: "rounded-xl border-slate-200 bg-white text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-slate-400",
                formButtonPrimary: "rounded-xl bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 font-sans font-semibold shadow-lg shadow-blue-500/15",
                footerActionLink: "text-blue-600 font-sans",
                footerActionText: "text-slate-500",
                dividerLine: "bg-slate-200",
                dividerText: "text-slate-400",
                identityPreviewEditButton: "text-blue-600",
                formFieldAction: "text-blue-600",
                otpCodeFieldInput: "border-slate-200 bg-white text-slate-900",
                alternativeMethodsBlockButton: "border-slate-200 text-slate-600",
              },
              variables: {
                colorPrimary: "#2563eb",
                colorText: "#0f172a",
                colorTextSecondary: "#64748b",
                colorBackground: "#ffffff",
                colorInputBackground: "#ffffff",
                colorInputText: "#0f172a",
              },
            }}
          />
        </div>
      </div>
    </div>
  );
}
