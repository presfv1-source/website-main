"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, XCircle } from "lucide-react";

type ClaimState = "loading" | "won" | "already_mine" | "already_claimed" | "expired" | "error";

export function ClaimTokenClient({ token }: { token: string }) {
  const [state, setState] = useState<ClaimState>("loading");
  const [leadName, setLeadName] = useState<string>("");
  const [claimerName, setClaimerName] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/claim/${encodeURIComponent(token)}`, { method: "POST" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && data.success) {
          setLeadName(data.leadName ?? "this lead");
          setState(data.state === "already_mine" ? "already_mine" : "won");
          return;
        }
        if (res.status === 410 || data.state === "expired") {
          setState("expired");
          return;
        }
        if (res.status === 409 || data.state === "already_claimed") {
          setClaimerName(data.claimerName ?? "A teammate");
          setState("already_claimed");
          return;
        }
        setState("error");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const content = {
    loading: {
      icon: <Clock className="h-9 w-9 text-slate-500" />,
      title: "Claiming lead...",
      body: "Hold on while we check whether this lead is still available.",
    },
    won: {
      icon: <CheckCircle2 className="h-9 w-9 text-emerald-600" />,
      title: "Lead claimed",
      body: `You're assigned to ${leadName || "this lead"}. We just texted you the lead details.`,
    },
    already_mine: {
      icon: <CheckCircle2 className="h-9 w-9 text-emerald-600" />,
      title: "Lead already claimed",
      body: `${leadName || "This lead"} is already assigned to you. We texted you the lead details again.`,
    },
    already_claimed: {
      icon: <XCircle className="h-9 w-9 text-amber-600" />,
      title: "A teammate beat you to this one.",
      body: `${claimerName || "A teammate"} already claimed the lead.`,
    },
    expired: {
      icon: <XCircle className="h-9 w-9 text-slate-500" />,
      title: "This claim link expired.",
      body: "Reply CLAIM with the code from the original text if the lead is still available.",
    },
    error: {
      icon: <XCircle className="h-9 w-9 text-red-600" />,
      title: "Could not claim this lead.",
      body: "Reply CLAIM with the code from the original text and we will try that path.",
    },
  }[state];

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10 text-slate-950">
      <section className="mx-auto max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="flex justify-center">{content.icon}</div>
        <h1 className="mt-4 text-xl font-semibold">{content.title}</h1>
        <p className="mt-2 text-sm text-slate-600">{content.body}</p>
        <p className="mt-5 border-t border-slate-100 pt-4 text-xs text-slate-500">
          No login is required to claim from this link. Reply CLAIM by text also works.
        </p>
      </section>
    </main>
  );
}
