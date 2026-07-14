"use client";

import { useState, useRef, useCallback } from "react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";

interface WinBackLeadsSectionProps {
  brokerage: { reEngagementEnabled?: boolean; reEngagementDays?: number };
}

export function WinBackLeadsSection({ brokerage }: WinBackLeadsSectionProps) {
  const [enabled, setEnabled] = useState(brokerage.reEngagementEnabled ?? false);
  const [days, setDays] = useState(String(brokerage.reEngagementDays ?? 14));

  const DAY_OPTIONS = [
    { value: "3", label: "3 days", desc: "Quick follow-up for warm leads" },
    { value: "7", label: "7 days", desc: "Standard check-in" },
    { value: "14", label: "14 days", desc: "Give them space, then reconnect" },
    { value: "21", label: "21 days", desc: "Longer wait for slower timelines" },
    { value: "30", label: "30 days", desc: "Monthly check-in" },
    { value: "60", label: "60 days", desc: "For leads still exploring" },
  ];

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const autoSave = useCallback((overrides: Record<string, unknown> = {}) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        const res = await fetch("/api/v2/brokerage", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ reEngagementEnabled: enabled, reEngagementDays: Number(days) || 14, ...overrides }),
        });
        const d = await res.json();
        if (d.success) toast.success("Saved");
        else toast.error(d.error ?? "Failed to save");
      } catch { toast.error("Failed to save"); }
    }, 300);
  }, [enabled, days]);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-semibold text-[#111] text-[15px]">Win Back Cold Leads</h3>
        <p className="text-xs text-[#999] mt-1">When a lead stops replying, your assistant will send a friendly check-in to restart the conversation. You choose how long to wait before reaching out.</p>
      </div>

      <div className="flex items-center justify-between rounded-lg border border-[#eee] p-4">
        <div>
          <Label className="font-medium text-sm">Automatic follow-ups</Label>
          <p className="text-xs text-[#999] mt-0.5">Your assistant will check in with leads who go quiet</p>
        </div>
        <Switch checked={enabled} onCheckedChange={(v) => { setEnabled(v); autoSave({ reEngagementEnabled: v }); }} />
      </div>

      <AnimatePresence>
        {enabled && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="space-y-3 pt-1">
              <Label className="text-xs font-medium text-[#555]">How long to wait before following up</Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {DAY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => { setDays(opt.value); autoSave({ reEngagementDays: Number(opt.value) }); }}
                    className={cn(
                      "text-left rounded-lg border-2 p-3 transition-all duration-150",
                      days === opt.value
                        ? "border-blue-500 bg-blue-50/50"
                        : "border-[#eee] hover:border-[#ddd][0.1]"
                    )}
                  >
                    <span className={cn("text-sm font-semibold", days === opt.value ? "text-blue-600" : "text-[#111]")}>{opt.label}</span>
                    <p className="text-[11px] text-[#999] mt-0.5">{opt.desc}</p>
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#bbb]">Each lead only gets one follow-up message. The assistant handles the rest if they reply.</p>

              <div className="mt-4 pt-4 border-t border-[#eee]">
                <p className="text-xs font-semibold text-[#555] mb-3">Re-engagement sequence</p>
                <div className="space-y-2">
                  {[
                    { step: 1, time: "3 hours", label: "Quick check-in", desc: "Friendly bump with a simple choice to keep them engaged" },
                    { step: 2, time: "1 day", label: "Value offer", desc: "Personalized message using what we know about their search" },
                    { step: 3, time: "3 days", label: "Timeline re-check", desc: "Ask if their timeline has changed" },
                    { step: 4, time: "7 days", label: "Final follow-up", desc: "Last check — close the lead or stay in touch" },
                  ].map((s) => (
                    <div key={s.step} className="flex items-start gap-3 px-3 py-2.5 rounded-lg border border-[#eee] bg-[#fafafa]">
                      <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-100 text-blue-600 text-[11px] font-bold shrink-0">{s.step}</div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[#111]">{s.label}</span>
                          <span className="text-[10px] text-[#999]">{s.time} after silence</span>
                        </div>
                        <p className="text-[11px] text-[#777] mt-0.5">{s.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
