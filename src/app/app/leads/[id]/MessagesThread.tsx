"use client";

import { MessageSquare, PhoneCall, Sparkles, User } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ThreadMessage {
  id: string;
  direction: "in" | "out";
  body: string;
  createdAt: string;
  isAi?: boolean;
  agentName?: string | null;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    const today = new Date();
    const sameDay =
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate();
    return sameDay
      ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : d.toLocaleString([], {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
  } catch {
    return iso;
  }
}

function voiceEventLabel(body: string): string | null {
  const normalized = body.trim().toLowerCase();
  if (normalized === "inbound voice call") return "Inbound voice call";
  if (normalized.includes("voice agent answered")) {
    return "AI assistant answered the call";
  }
  return null;
}

export function MessagesThread({
  messages,
  leadName,
  fallbackAgentName,
  emptyHint = "Start the conversation below.",
  compact = false,
}: {
  messages: ThreadMessage[];
  leadName: string;
  fallbackAgentName?: string | null;
  emptyHint?: string;
  compact?: boolean;
}) {
  if (messages.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
        <MessageSquare className="mb-2 h-7 w-7 opacity-40" />
        <p className="text-sm">No messages yet.</p>
        <p className="mt-1 text-xs text-muted-foreground/70">{emptyHint}</p>
      </div>
    );
  }

  return (
    <div className={cn(compact ? "space-y-3" : "space-y-4")}>
      {messages.map((m) => {
        const eventLabel = voiceEventLabel(m.body);
        if (eventLabel) {
          return (
            <div key={m.id} className="flex justify-center">
              <div className="inline-flex max-w-[92%] items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
                <PhoneCall className="h-3.5 w-3.5 text-emerald-600" />
                <span className="truncate">{eventLabel}</span>
                <span className="text-slate-400">{formatTime(m.createdAt)}</span>
              </div>
            </div>
          );
        }

        const isOut = m.direction === "out";
        const senderLabel = isOut
          ? m.isAi
            ? "AI Assistant"
            : (m.agentName ?? fallbackAgentName ?? "Agent")
          : leadName;

        return (
          <div
            key={m.id}
            className={cn("flex gap-2", isOut ? "justify-end" : "justify-start")}
          >
            {!isOut && !compact && (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <User className="h-3.5 w-3.5" />
              </div>
            )}
            <div
              className={cn(
                "flex min-w-0 flex-col",
                isOut ? "items-end" : "items-start",
                compact ? "max-w-[88%] sm:max-w-[76%]" : "max-w-[80%] sm:max-w-[70%]",
              )}
            >
              <p className="mb-1 px-1 text-[11px] font-medium text-muted-foreground">
                {senderLabel}
                {compact ? (
                  <span className="font-normal text-muted-foreground/70">
                    {" "}
                    - {formatTime(m.createdAt)}
                  </span>
                ) : null}
              </p>
              <div
                className={cn(
                  "whitespace-pre-wrap break-words shadow-sm",
                  compact
                    ? "rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed"
                    : "rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
                  isOut
                    ? "rounded-br-md bg-blue-600 text-white"
                    : "rounded-bl-md bg-slate-100 text-slate-950",
                )}
              >
                {m.body}
              </div>
              {!compact && (
                <p className="mt-1 px-1 text-[10px] text-muted-foreground/80">
                  {formatTime(m.createdAt)}
                </p>
              )}
            </div>
            {isOut && !compact && (
              <div
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                  m.isAi
                    ? "bg-violet-100 text-violet-600"
                    : "bg-blue-100 text-blue-600",
                )}
              >
                {m.isAi ? (
                  <Sparkles className="h-3.5 w-3.5" />
                ) : (
                  <User className="h-3.5 w-3.5" />
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
