"use client";

import { useState } from "react";
import {
  PhoneIncoming,
  PhoneOutgoing,
  ChevronDown,
  Sparkles,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCallDuration, type CallGroup } from "@/lib/messages";

interface CallCardProps {
  group: CallGroup;
  className?: string;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) {
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function CallCard({ group, className }: CallCardProps) {
  const [expanded, setExpanded] = useState(false);
  const Icon = group.inbound ? PhoneIncoming : PhoneOutgoing;
  const directionLabel = group.inbound ? "Inbound call" : "Outbound call";
  const hasTranscript = !!(group.transcript && group.transcript.length > 0);
  const summary = group.summary;
  const subtitle = summary
    ? summary
    : hasTranscript
      ? "Voice transcript available — expand to read"
      : "Call placed, no summary recorded";

  return (
    <div
      className={cn(
        "w-full max-w-[680px] mx-auto rounded-2xl border bg-white shadow-[0_2px_8px_rgba(0,0,0,0.04)] overflow-hidden",
        group.committed
          ? "border-emerald-200 bg-gradient-to-br from-emerald-50/40 to-white"
          : "border-[#e8e8e8]",
        className
      )}
    >
      <div className="flex items-start gap-3 p-4">
        <div
          className={cn(
            "h-10 w-10 rounded-full flex items-center justify-center shrink-0",
            group.inbound ? "bg-blue-50 text-blue-600" : "bg-purple-50 text-purple-600"
          )}
        >
          <Icon className="h-4 w-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-[13px] font-semibold text-[#111]">{directionLabel}</p>
            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-600 border border-purple-100">
              <Sparkles className="h-2.5 w-2.5" />
              AI Voice
            </span>
            {group.committed && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="h-2.5 w-2.5" />
                Committed
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[#888] mt-0.5">
            <span className="flex items-center gap-1 tabular-nums">
              <Clock className="h-2.5 w-2.5" />
              {formatTime(group.endedAt)}
            </span>
            {group.durationMs > 0 && (
              <span className="tabular-nums">{formatCallDuration(group.durationMs)}</span>
            )}
          </div>
          <p className="text-[13px] text-[#444] leading-relaxed mt-2 whitespace-pre-wrap line-clamp-3">
            {subtitle}
          </p>
          {(hasTranscript || group.aiResponse) && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700"
            >
              {expanded ? "Hide transcript" : "Show transcript"}
              <ChevronDown
                className={cn("h-3 w-3 transition-transform", expanded && "rotate-180")}
              />
            </button>
          )}
        </div>
      </div>
      {expanded && (
        <div className="border-t border-[#f0f0f0] bg-[#fafafa] p-4 space-y-2">
          {group.aiResponse && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-purple-600 mb-1">
                AI response
              </p>
              <p className="text-[12px] text-[#333] whitespace-pre-wrap leading-relaxed">
                {group.aiResponse}
              </p>
            </div>
          )}
          {hasTranscript && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#888] mb-1">
                Transcript
              </p>
              <p className="text-[12px] text-[#333] whitespace-pre-wrap leading-relaxed font-mono">
                {group.transcript}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
