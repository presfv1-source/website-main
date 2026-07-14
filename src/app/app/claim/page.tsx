"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, AlertTriangle } from "lucide-react";

type ClaimState = "working" | "claimed" | "taken" | "error";

/**
 * One-tap claim surface. Owner/agent notification SMS links here as
 * `/app/claim?id=<leadId>`. Because it lives under the Clerk-protected `/app`
 * tree, a link-preview bot can't claim (no session) — only the signed-in
 * recipient can. On load we POST the claim, then forward to the lead.
 */
function ClaimInner() {
  const router = useRouter();
  const params = useSearchParams();
  const [state, setState] = useState<ClaimState>("working");
  const [message, setMessage] = useState("Claiming this lead…");

  useEffect(() => {
    const id = params.get("id");
    if (!id) {
      router.replace("/app/leads");
      return;
    }

    let cancelled = false;
    const openLead = () =>
      router.replace(`/app/lead-link?id=${encodeURIComponent(id)}`);

    (async () => {
      try {
        const res = await fetch(`/api/leads/${id}/claim`, {
          method: "POST",
          credentials: "include",
        });
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;

        if (res.ok && json?.success) {
          setState("claimed");
          setMessage("You've got it — opening the lead…");
          setTimeout(openLead, 900);
        } else if (res.status === 409) {
          setState("taken");
          setMessage("A teammate already claimed this lead. Opening it…");
          setTimeout(openLead, 1800);
        } else {
          setState("error");
          setMessage("Couldn't claim this lead automatically. Opening it so you can assign manually…");
          setTimeout(openLead, 1800);
        }
      } catch {
        if (cancelled) return;
        setState("error");
        setMessage("Something went wrong. Opening the lead…");
        setTimeout(openLead, 1800);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [params, router]);

  const Icon =
    state === "claimed" ? CheckCircle2 : state === "working" ? Loader2 : AlertTriangle;
  const iconColor =
    state === "claimed"
      ? "text-emerald-600"
      : state === "working"
        ? "text-blue-600"
        : "text-amber-600";

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <Icon className={`h-10 w-10 ${iconColor} ${state === "working" ? "animate-spin" : ""}`} />
        <p className="text-base font-medium text-slate-800">{message}</p>
      </div>
    </div>
  );
}

export default function ClaimPage() {
  return (
    <Suspense fallback={null}>
      <ClaimInner />
    </Suspense>
  );
}
