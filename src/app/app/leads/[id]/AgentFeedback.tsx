"use client";

import { useState } from "react";
import { ThumbsUp, ThumbsDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface AgentFeedbackProps {
  leadId: string;
  initialFeedback?: string | null;
}

export function AgentFeedback({ leadId, initialFeedback }: AgentFeedbackProps) {
  const normalized = initialFeedback === "good" || initialFeedback === "positive" ? "positive" : initialFeedback === "bad" || initialFeedback === "negative" ? "negative" : null;
  const [feedback, setFeedback] = useState<"positive" | "negative" | null>(normalized);
  const [loading, setLoading] = useState(false);

  async function submit(value: "positive" | "negative") {
    if (loading) return;
    if (feedback === value) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/leads/${leadId}/feedback`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feedback: value }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Failed to submit feedback");
        return;
      }
      setFeedback(value);
      toast.success(value === "positive" ? "Marked as good qualification" : "Marked as poor qualification");
    } catch {
      toast.error("Failed to submit feedback");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[11px] font-medium text-muted-foreground mr-1">Rate AI:</span>
      <button
        type="button"
        onClick={() => submit("positive")}
        disabled={loading}
        className={cn(
          "flex h-8 w-8 items-center justify-center rounded-lg border transition-all duration-150",
          feedback === "positive"
            ? "bg-green-50 border-green-300 text-green-600"
            : "border-[#e5e5e5] text-gray-400 hover:bg-green-50 hover:border-green-200 hover:text-green-500"
        )}
        title="Good qualification"
      >
        <ThumbsUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => submit("negative")}
        disabled={loading}
        className={cn(
          "flex h-8 w-8 items-center justify-center rounded-lg border transition-all duration-150",
          feedback === "negative"
            ? "bg-red-50 border-red-300 text-red-600"
            : "border-[#e5e5e5] text-gray-400 hover:bg-red-50 hover:border-red-200 hover:text-red-500"
        )}
        title="Poor qualification"
      >
        <ThumbsDown className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
