"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";

export function ResetLeadButton({ leadId }: { leadId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function handleReset() {
    setBusy(true);
    try {
      const res = await fetch(`/api/leads/${leadId}/reset`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(`Reset failed: ${body?.error?.message ?? res.statusText}`);
        return;
      }
      setConfirming(false);
      router.refresh();
    } catch (err) {
      alert(`Reset failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <button
        onClick={() => setConfirming(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-100 hover:border-amber-300 transition-colors"
        title="Wipe conversation, score, and qualification — keeps the phone number so you can re-test from your phone"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        Reset for testing
      </button>
    );
  }

  return (
    <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1">
      <span className="text-xs font-medium text-amber-800">Wipe everything?</span>
      <button
        onClick={handleReset}
        disabled={busy}
        className="rounded-md bg-amber-600 px-2 py-1 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
      >
        {busy ? "Resetting..." : "Yes, reset"}
      </button>
      <button
        onClick={() => setConfirming(false)}
        disabled={busy}
        className="rounded-md border border-amber-200 bg-white px-2 py-1 text-xs font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-50"
      >
        Cancel
      </button>
    </div>
  );
}
