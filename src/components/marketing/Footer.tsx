"use client";

import Link from "next/link";

const productLinks = [
  { href: "#product", label: "Product" },
  { href: "#how-it-works", label: "How It Works" },
  { href: "#roi", label: "ROI Calculator" },
  { href: "#pricing", label: "Pricing" },
];

const companyLinks = [
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

const legalLinks = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/sms-consent", label: "SMS Consent" },
];

export function Footer() {
  return (
    <footer className="relative bg-slate-900 pt-0 pb-8">
      <div className="h-px w-full bg-slate-800" />

      <div className="mx-auto max-w-[1100px] px-5 sm:px-8 pt-14">
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-5 gap-x-8 gap-y-10 mb-14">
          <div className="col-span-2 lg:col-span-2 pr-4">
            <div className="flex items-center gap-2.5 mb-3">
              <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-600 shadow-[0_0_12px_rgba(37,99,235,0.3)]">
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
              <span className="text-[16px] font-bold text-white tracking-[-0.3px]">
                LeadHandler.ai
              </span>
            </div>
            <p className="text-[13.5px] text-slate-400 leading-relaxed max-w-[280px] mb-5">
              The lead operating system for real estate brokerages. Voice, SMS, qualification, next-step capture, routing, and brokerage visibility.
            </p>
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.5)]" />
              <span className="text-[12px] text-slate-500 font-medium">All systems operational</span>
            </div>
          </div>

          <div>
            <h4 className="text-[11.5px] font-semibold text-slate-500 uppercase tracking-[0.08em] mb-4">
              Product
            </h4>
            <ul className="flex flex-col gap-2.5 list-none p-0 m-0">
              {productLinks.map(({ href, label }) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="text-[13.5px] text-slate-400 no-underline transition-colors duration-200 hover:text-white"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="text-[11.5px] font-semibold text-slate-500 uppercase tracking-[0.08em] mb-4">
              Company
            </h4>
            <ul className="flex flex-col gap-2.5 list-none p-0 m-0">
              {companyLinks.map(({ href, label }) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="text-[13.5px] text-slate-400 no-underline transition-colors duration-200 hover:text-white"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="text-[11.5px] font-semibold text-slate-500 uppercase tracking-[0.08em] mb-4">
              Legal
            </h4>
            <ul className="flex flex-col gap-2.5 list-none p-0 m-0">
              {legalLinks.map(({ href, label }) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="text-[13.5px] text-slate-400 no-underline transition-colors duration-200 hover:text-white"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="h-px w-full bg-slate-800" />

        <div className="pt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <span className="text-[12.5px] text-slate-500 text-center sm:text-left">
            &copy; {new Date().getFullYear()} LeadHandler.ai &mdash; All rights reserved.
          </span>
          <div className="flex items-center justify-center sm:justify-end gap-5">
            <Link href="/privacy" className="text-[12px] text-slate-500 no-underline transition-colors duration-200 hover:text-white">
              Privacy
            </Link>
            <Link href="/terms" className="text-[12px] text-slate-500 no-underline transition-colors duration-200 hover:text-white">
              Terms
            </Link>
            <Link href="/security" className="text-[12px] text-slate-500 no-underline transition-colors duration-200 hover:text-white">
              Security
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
