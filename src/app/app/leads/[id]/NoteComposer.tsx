"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StickyNote, Send, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

interface NoteComposerProps {
  leadId: string;
  demoEnabled?: boolean;
  onAdded?: () => void | Promise<void>;
}

const MAX_CHARS = 2000;

export function NoteComposer({ leadId, demoEnabled, onAdded }: NoteComposerProps) {
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [focused, setFocused] = useState(false);
  const router = useRouter();

  const charCount = content.length;
  const isOverLimit = charCount > MAX_CHARS;
  const charPercent = Math.min((charCount / MAX_CHARS) * 100, 100);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;

    if (demoEnabled) {
      toast.info("Demo: note not saved.");
      setContent("");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/v2/leads/${leadId}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ content: content.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Note added");
        setContent("");
        await onAdded?.();
        router.refresh();
      } else {
        toast.error(data.error ?? "Failed to add note");
      }
    } catch {
      toast.error("Failed to add note");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-xl border border-[#e8e8e8] bg-gradient-to-br from-white to-yellow-50/30 p-4 shadow-sm transition-shadow duration-200 hover:shadow-md">
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-muted-foreground">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-yellow-100 to-amber-100 ring-2 ring-yellow-200/50 shadow-sm">
            <StickyNote className="h-3.5 w-3.5 text-yellow-600" />
          </div>
          Add a note
        </div>
        <div
          className={`relative rounded-xl border transition-all duration-200 ${
            focused
              ? "border-amber-300 shadow-[0_0_0_3px_rgba(245,158,11,0.1)]"
              : "border-[#e0e0e0]"
          }`}
        >
          <Textarea
            placeholder="Write an internal note..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            rows={3}
            className="resize-none border-0 rounded-xl focus-visible:ring-0 focus-visible:ring-offset-0 pb-8"
          />
          <div className="absolute bottom-2 right-3 flex items-center gap-2">
            {charCount > 0 && (
              <div className="flex items-center gap-1.5">
                <div className="h-1 w-12 rounded-full bg-gray-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isOverLimit
                        ? "bg-red-500"
                        : charCount > MAX_CHARS * 0.9
                        ? "bg-amber-500"
                        : "bg-yellow-400"
                    }`}
                    style={{ width: `${charPercent}%` }}
                  />
                </div>
                <span
                  className={`text-[11px] font-medium tabular-nums ${
                    isOverLimit ? "text-red-500" : "text-muted-foreground"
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
          disabled={submitting || !content.trim() || isOverLimit}
          size="sm"
          className="gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 shadow-md shadow-amber-500/20 hover:shadow-lg hover:shadow-amber-500/30 transition-all duration-200 active:scale-95 text-white"
        >
          {submitting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Saving…
            </>
          ) : (
            <>
              <Send className="h-3.5 w-3.5" />
              Add Note
            </>
          )}
        </Button>
      </form>
    </div>
  );
}
