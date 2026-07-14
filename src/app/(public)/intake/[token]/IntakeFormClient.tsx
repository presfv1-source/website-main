"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { CheckCircle2, Send } from "lucide-react";

interface IntakeFormClientProps {
  token: string;
  brokerageName: string;
}

export function IntakeFormClient({ token, brokerageName }: IntakeFormClientProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    const form = new FormData(event.currentTarget);
    const payload = {
      name: String(form.get("name") ?? ""),
      phone: String(form.get("phone") ?? ""),
      email: String(form.get("email") ?? ""),
      intent: String(form.get("intent") ?? ""),
      message: String(form.get("message") ?? ""),
      company: String(form.get("company") ?? ""),
      smsConsent: form.get("smsConsent") === "on",
    };

    try {
      const res = await fetch(`/api/intake/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || "Could not send your request.");
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your request.");
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-6 text-center">
        <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" />
        <h2 className="mt-3 text-lg font-semibold text-slate-950">Request received</h2>
        <p className="mt-2 text-sm text-slate-600">
          {brokerageName} has your information. You may receive a text from their AI assistant to confirm the best next step.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input className="hidden" name="company" tabIndex={-1} autoComplete="off" />

      <label className="block">
        <span className="text-sm font-medium text-slate-800">Name</span>
        <input name="name" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900" />
      </label>

      <label className="block">
        <span className="text-sm font-medium text-slate-800">Mobile number</span>
        <input name="phone" required inputMode="tel" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900" />
      </label>

      <label className="block">
        <span className="text-sm font-medium text-slate-800">Email</span>
        <input name="email" type="email" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900" />
      </label>

      <label className="block">
        <span className="text-sm font-medium text-slate-800">What can we help with?</span>
        <select name="intent" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900">
          <option value="">Select one</option>
          <option value="buying">Buying</option>
          <option value="selling">Selling</option>
          <option value="buying and selling">Buying and selling</option>
          <option value="just exploring">Just exploring</option>
        </select>
      </label>

      <label className="block">
        <span className="text-sm font-medium text-slate-800">Message</span>
        <textarea name="message" rows={4} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900" />
      </label>

      <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
        <input name="smsConsent" type="checkbox" required className="mt-1 h-4 w-4" />
        <span>
          I agree to receive text messages from {brokerageName} about my real estate inquiry. Message and data rates may apply. Reply STOP to opt out.
        </span>
      </label>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
      >
        <Send className="h-4 w-4" />
        {submitting ? "Sending..." : "Send request"}
      </button>
    </form>
  );
}
