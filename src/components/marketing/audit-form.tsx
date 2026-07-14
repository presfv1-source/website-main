"use client";

import { useState } from "react";
import { ArrowRight, Check, Loader2 } from "lucide-react";

const INPUT =
  "w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-[14px] text-slate-900 placeholder:text-slate-400 transition-all focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15";

type Status = "idle" | "loading" | "success" | "error";

function auditSource() {
  if (typeof window === "undefined") return "audit_page";
  const params = new URLSearchParams(window.location.search);
  return params.get("src") || params.get("source") || "audit_page";
}

export function AuditForm() {
  const [form, setForm] = useState({ name: "", email: "", brokerage: "", website: "", phone: "" });
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  function set(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (status === "loading") return;
    setError(null);

    if (!form.name.trim()) {
      setError("Enter your name.");
      return;
    }
    if (!form.email.includes("@")) {
      setError("Enter a valid email.");
      return;
    }

    setStatus("loading");
    try {
      const response = await fetch("/api/audit-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, source: auditSource() }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        error?: { message?: string };
      };

      if (!response.ok || !data.success) {
        setError(data?.error?.message || "Could not submit. Please try again.");
        setStatus("error");
        return;
      }

      setStatus("success");
    } catch {
      setError("Network error. Please try again.");
      setStatus("error");
    }
  }

  if (status === "success") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50">
          <Check className="h-6 w-6 text-emerald-600" strokeWidth={2.5} />
        </div>
        <p className="text-[16px] font-semibold text-slate-900">Request received</p>
        <p className="mx-auto mt-1.5 max-w-sm text-[14px] leading-[1.6] text-slate-500">
          We will review your lead funnel and send the report shortly. Check your inbox for the
          confirmation.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input
          aria-label="Your name"
          className={INPUT}
          placeholder="Your name"
          value={form.name}
          onChange={(event) => set("name", event.target.value)}
        />
        <input
          aria-label="Work email"
          className={INPUT}
          placeholder="Work email"
          type="email"
          value={form.email}
          onChange={(event) => set("email", event.target.value)}
        />
      </div>
      <input
        aria-label="Brokerage name"
        className={INPUT}
        placeholder="Brokerage name"
        value={form.brokerage}
        onChange={(event) => set("brokerage", event.target.value)}
      />
      <input
        aria-label="Website or main lead source"
        className={INPUT}
        placeholder="Website or main lead source, like Zillow"
        value={form.website}
        onChange={(event) => set("website", event.target.value)}
      />
      <input
        aria-label="Phone"
        className={INPUT}
        placeholder="Phone (optional)"
        type="tel"
        value={form.phone}
        onChange={(event) => set("phone", event.target.value)}
      />
      <button
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-6 py-3.5 text-[15px] font-semibold text-white shadow-lg shadow-blue-600/25 transition-all hover:bg-blue-700 disabled:opacity-70"
        disabled={status === "loading"}
        type="submit"
      >
        {status === "loading" ? (
          <>
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            Submitting...
          </>
        ) : (
          <>
            Get my free audit <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>
      {error ? <p className="text-center text-[13px] text-red-600">{error}</p> : null}
      <p className="text-center text-[11px] text-slate-400">
        No cost, no obligation. We will only use this to run your audit.
      </p>
    </form>
  );
}
