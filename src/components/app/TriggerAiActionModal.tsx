"use client";

import { useState, useEffect, useCallback } from "react";
import { X, Bot, Sparkles, Send, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

interface TriggerAiActionModalProps {
  leadId: string;
  leadName?: string;
  leadPhone?: string;
  onClose: () => void;
  onSent?: () => void;
}

export function TriggerAiActionModal({
  leadId,
  leadName: nameProp,
  leadPhone: phoneProp,
  onClose,
  onSent,
}: TriggerAiActionModalProps) {
  const [previewText, setPreviewText] = useState("");
  const [editedText, setEditedText] = useState("");
  const [resolvedLabel, setResolvedLabel] = useState<string>("");
  const [generating, setGenerating] = useState(true);
  const [sending, setSending] = useState(false);
  const [resolvedPhone, setResolvedPhone] = useState<string | null>(phoneProp ?? null);
  const [resolvedName, setResolvedName] = useState<string | null>(nameProp ?? null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (resolvedPhone) return;
    fetch(`/api/v2/leads/${leadId}`, { credentials: "include" })
      .then((r) => r.json())
      .then((json) => {
        const lead = json.data ?? json;
        if (lead?.phone) setResolvedPhone(lead.phone);
        if (lead?.name && !resolvedName) setResolvedName(lead.name);
      })
      .catch(() => undefined);
  }, [leadId, resolvedPhone, resolvedName]);

  const generate = useCallback(async () => {
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}/ai-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ actionType: "auto" }),
      });
      const data = await res.json();
      if (data.success && data.data?.previewText) {
        setPreviewText(data.data.previewText);
        setEditedText(data.data.previewText);
        setResolvedLabel(data.data.resolvedLabel ?? "");
      } else {
        setError(data.error?.message ?? data.error ?? "Failed to generate. Try again.");
      }
    } catch {
      setError("Failed to generate. Try again.");
    } finally {
      setGenerating(false);
    }
  }, [leadId]);

  useEffect(() => {
    void generate();
  }, [generate]);

  async function handleSend() {
    if (!editedText.trim() || !resolvedPhone) return;
    setSending(true);
    try {
      const res = await fetch("/api/messages/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          leadId,
          body: editedText.trim(),
          brokerApprovedAi: true,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Message sent");
        onSent?.();
        onClose();
      } else {
        toast.error(data.error?.message ?? "Failed to send message");
      }
    } catch {
      toast.error("Failed to send message");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-black/30" aria-hidden onClick={onClose} />
      <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl border border-[#f0f0f0] w-full max-w-[480px]">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#f0f0f0]">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-xl bg-blue-50 flex items-center justify-center">
                <Bot className="h-4 w-4 text-blue-600" />
              </div>
              <div>
                <p className="text-[14px] font-semibold text-[#111]">AI Re-engage</p>
                <p className="text-[11px] text-[#999]">
                  {resolvedName ? `${resolvedName} · ` : ""}
                  {resolvedLabel || "AI is choosing the best next message"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[#aaa] hover:text-[#555] hover:bg-[#f5f5f5] transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-blue-500" />
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#999]">
                  AI Preview
                </p>
              </div>
              <button
                type="button"
                onClick={generate}
                disabled={generating}
                className="text-[11px] text-[#888] hover:text-[#222] inline-flex items-center gap-1 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${generating ? "animate-spin" : ""}`} />
                Regenerate
              </button>
            </div>

            {generating && !previewText ? (
              <div className="rounded-xl border border-[#e2e2e2] px-4 py-6 mb-4 flex items-center justify-center text-[#888] text-sm gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Drafting…
              </div>
            ) : (
              <Textarea
                value={editedText}
                onChange={(e) => setEditedText(e.target.value)}
                rows={4}
                className="resize-none rounded-xl border-[#e2e2e2] text-sm text-[#222] mb-3"
                placeholder="Edit the message before sending..."
              />
            )}

            {error && (
              <p className="text-[11px] text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-3">
                {error}
              </p>
            )}

            {!resolvedPhone && !generating && (
              <p className="text-[11px] text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-3">
                No phone number on file for this lead. Edit the message and copy it manually.
              </p>
            )}

            <p className="text-[11px] text-[#aaa] mb-4">
              Edit before sending. Will be sent as a real SMS to the lead.
            </p>

            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={onClose}>
                Cancel
              </Button>
              <Button
                className="flex-1 bg-[#111] hover:bg-[#222] text-white gap-2"
                onClick={handleSend}
                disabled={sending || generating || !editedText.trim() || !resolvedPhone}
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {sending ? "Sending..." : "Confirm & Send"}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
