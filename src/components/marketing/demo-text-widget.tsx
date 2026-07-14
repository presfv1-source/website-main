"use client";

import { useState } from "react";
import Link from "next/link";
import { Phone, Loader2, Check, ArrowRight } from "lucide-react";
import { track } from "@/lib/analytics";

type Status = "idle" | "loading" | "success" | "error";

export function DemoTextWidget() {
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (status === "loading") return;
    setError(null);
    if (!consent) {
      setError("Please agree to receive the demo text.");
      return;
    }
    setStatus("loading");
    track("demo_started");
    try {
      const res = await fetch("/api/demo/text-me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, consent }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !data.success) {
        const msg = data?.error?.message || "Couldn't send the text. Please try again.";
        setError(msg);
        setStatus("error");
        track("demo_error", { message: msg });
        return;
      }
      setStatus("success");
      track("demo_text_sent");
    } catch {
      setError("Network error. Please try again.");
      setStatus("error");
      track("demo_error", { message: "network" });
    }
  }

  if (status === "success") {
    return (
      <div className="w-full max-w-[460px] rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50">
          <Check className="h-5 w-5 text-emerald-600" strokeWidth={2.5} />
        </div>
        <p className="text-[15px] font-semibold text-slate-900">On its way — check your phone 📲</p>
        <p className="mt-1.5 text-[13px] text-slate-500 leading-[1.6]">
          That&apos;s the first 60 seconds every one of your leads would get. Want to see the full system?
        </p>
        <Link
          href="/book"
          onClick={() => track("booking_opened", { from: "demo_success" })}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-[14px] font-semibold text-white no-underline transition-colors hover:bg-blue-700"
        >
          Book a full demo <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-[460px]">
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Phone
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
            strokeWidth={1.8}
          />
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Your cell number"
            aria-label="Your mobile phone number"
            className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3.5 py-3.5 text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-all"
          />
        </div>
        <button
          type="submit"
          disabled={status === "loading"}
          className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-6 py-3.5 text-[15px] font-semibold text-white transition-all duration-200 hover:bg-blue-700 shadow-lg shadow-blue-600/25 hover:-translate-y-[1px] active:translate-y-0 disabled:opacity-70 disabled:translate-y-0 whitespace-nowrap"
        >
          {status === "loading" ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Texting you…
            </>
          ) : (
            "Text me a demo"
          )}
        </button>
      </div>
      <label className="mt-3 flex items-start gap-2 text-left cursor-pointer">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-2 focus:ring-blue-500/30"
        />
        <span className="text-[12px] leading-[1.5] text-slate-400">
          I agree to receive a one-time demo text from LeadHandler. Msg &amp; data rates may apply. Reply STOP to opt out.
        </span>
      </label>
      {error && <p className="mt-2 text-[13px] text-red-600 text-left">{error}</p>}
    </form>
  );
}
