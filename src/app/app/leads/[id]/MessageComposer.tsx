"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";

interface MessageComposerProps {
  leadId: string;
  compact?: boolean;
  leadName?: string;
}

const MAX_CHARS = 1600;

export function MessageComposer({
  leadId,
  compact = false,
  leadName,
}: MessageComposerProps) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [focused, setFocused] = useState(false);

  const firstName = leadName?.trim().split(/\s+/)[0];
  const placeholder = firstName ? `Text ${firstName}...` : "Type your message...";
  const charCount = body.length;
  const isOverLimit = charCount > MAX_CHARS;
  const charPercent = Math.min((charCount / MAX_CHARS) * 100, 100);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() || isOverLimit || loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: body.trim() }),
        credentials: "include",
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Message sent");
        setBody("");
        router.refresh();
      } else {
        const message =
          (typeof data.error === "object" && data.error?.message) ||
          (typeof data.error === "string" && data.error) ||
          "Failed to send";
        toast.error(message);
      }
    } catch {
      toast.error("Failed to send");
    } finally {
      setLoading(false);
    }
  }

  if (compact) {
    return (
      <form onSubmit={handleSend} className="flex items-end gap-2">
        <Textarea
          placeholder={placeholder}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (body.trim() && !loading && !isOverLimit) {
                handleSend(e as unknown as React.FormEvent);
              }
            }
          }}
          rows={1}
          className="min-h-[46px] max-h-28 flex-1 resize-none rounded-2xl border-slate-200 bg-white px-4 py-3 text-[16px] leading-snug shadow-sm focus-visible:ring-blue-200 md:text-sm"
        />
        <Button
          type="submit"
          disabled={loading || !body.trim() || isOverLimit}
          size="icon"
          className="h-11 w-11 shrink-0 rounded-2xl bg-blue-600 text-white hover:bg-blue-700"
          aria-label="Send"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={handleSend} className="space-y-3">
      <div
        className={`relative rounded-xl border transition-all duration-200 ${
          focused
            ? "border-blue-300 shadow-[0_0_0_3px_rgba(59,130,246,0.1)]"
            : "border-slate-200"
        }`}
      >
        <Textarea
          placeholder={placeholder}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          rows={3}
          className="resize-none rounded-xl border-0 pr-4 pb-8 focus-visible:ring-0 focus-visible:ring-offset-0"
        />
        <div className="absolute bottom-2 right-3 flex items-center gap-2">
          {charCount > 0 && (
            <div className="flex items-center gap-1.5">
              <div className="h-1 w-12 overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isOverLimit
                      ? "bg-red-500"
                      : charCount > MAX_CHARS * 0.9
                        ? "bg-amber-500"
                        : "bg-blue-400"
                  }`}
                  style={{ width: `${charPercent}%` }}
                />
              </div>
              <span
                className={`text-[11px] font-medium tabular-nums ${
                  isOverLimit
                    ? "text-red-500"
                    : charCount > MAX_CHARS * 0.9
                      ? "text-amber-500"
                      : "text-muted-foreground"
                }`}
              >
                {charCount}/{MAX_CHARS}
              </span>
            </div>
          )}
        </div>
      </div>
      <Button
        type="submit"
        disabled={loading || !body.trim() || isOverLimit}
        size="sm"
        className="gap-2 rounded-xl bg-blue-600 text-white shadow-md shadow-blue-500/20 hover:bg-blue-700"
      >
        {loading ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Sending...
          </>
        ) : (
          <>
            <Send className="h-3.5 w-3.5" />
            Send Message
          </>
        )}
      </Button>
    </form>
  );
}
