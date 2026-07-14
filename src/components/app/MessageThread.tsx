"use client";

import { cn } from "@/lib/utils";
import { ChatBubble } from "@/components/app/ChatBubble";
import { CallCard } from "@/components/app/CallCard";
import { buildThread, stripLegacyBracketPrefix, type MessageLike } from "@/lib/messages";
import { AlertTriangle, Check, CheckCheck, Clock, Info, RotateCw } from "lucide-react";
import { useState } from "react";

interface MessageThreadProps {
  messages: MessageLike[];
  className?: string;
  /** When true (LeadDrawer style), use compact gap. */
  compact?: boolean;
  /** Thread item id (`call-<callId>` or `msg-<messageId>`) to highlight. */
  highlightId?: string | null;
  /** When true, hide voice CallCards (SMS-only chat view). */
  smsOnly?: boolean;
  /** Optional handler for retrying failed/undelivered outbound messages. */
  onRetry?: (messageId: string) => Promise<void> | void;
}

/**
 * DOM id used for deep-linking from the Activity tab. Format:
 *   call: `thread-call-<callId>`
 *   sms:  `thread-msg-<messageId>`
 */
export function threadDomId(item: { kind: "call"; callId: string } | { kind: "sms"; message: { id: string } }) {
  return item.kind === "call" ? `thread-call-${item.callId}` : `thread-msg-${item.message.id}`;
}

function isSystemMessage(meta: Record<string, unknown> | null | undefined): boolean {
  const t = meta?.type;
  return typeof t === "string" && t.startsWith("system.");
}

type DeliveryTone = "muted" | "success" | "error";
interface DeliveryIndicator {
  label: string;
  tone: DeliveryTone;
  icon: typeof Check;
}

function deliveryIndicator(status: string | null | undefined): DeliveryIndicator | null {
  if (!status) return null;
  switch (status.toLowerCase()) {
    case "queued":
    case "accepted":
    case "scheduled":
      return { label: "Queued", tone: "muted", icon: Clock };
    case "sending":
      return { label: "Sending", tone: "muted", icon: Clock };
    case "sent":
      return { label: "Sent", tone: "muted", icon: Check };
    case "delivered":
    case "read":
      return { label: status.toLowerCase() === "read" ? "Read" : "Delivered", tone: "success", icon: CheckCheck };
    case "undelivered":
      return { label: "Undelivered", tone: "error", icon: AlertTriangle };
    case "failed":
      return { label: "Delivery failed", tone: "error", icon: AlertTriangle };
    default:
      return null;
  }
}

/**
 * Render a chronological message thread mixing SMS bubbles with grouped
 * voice CallCards. Voice events sharing a callId collapse into one card.
 */
export function MessageThread({ messages, className, compact, highlightId, smsOnly, onRetry }: MessageThreadProps) {
  const items = buildThread(messages).filter((it) => !smsOnly || it.kind !== "call");
  const [retrying, setRetrying] = useState<string | null>(null);
  const handleRetry = async (messageId: string) => {
    if (!onRetry || retrying) return;
    setRetrying(messageId);
    try {
      await onRetry(messageId);
    } finally {
      setRetrying(null);
    }
  };
  return (
    <div className={cn("space-y-3", compact && "space-y-2", className)}>
      {items.map((item) => {
        const domId = threadDomId(item);
        const isHighlighted = highlightId && domId === highlightId;
        const wrapperClass = cn(
          "transition-shadow duration-500 rounded-2xl",
          isHighlighted && "ring-2 ring-blue-400/60 ring-offset-2 ring-offset-white"
        );
        if (item.kind === "call") {
          return (
            <div id={domId} key={item.id} className={wrapperClass} data-thread-id={domId}>
              <CallCard group={item} />
            </div>
          );
        }
        const m = item.message;

        if (isSystemMessage(m.metadata)) {
          const reason = (m.metadata?.reason as string | undefined) ?? "";
          return (
            <div id={domId} key={item.id} className={cn(wrapperClass, "flex justify-center")} data-thread-id={domId}>
              <div className="max-w-[80%] flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[12.5px] text-amber-900 shadow-sm">
                <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600" />
                <div className="flex-1">
                  <div className="font-medium">System</div>
                  <div className="opacity-90">{stripLegacyBracketPrefix(m.body)}</div>
                  {reason ? <div className="mt-0.5 text-[11px] uppercase tracking-wide opacity-60">{reason}</div> : null}
                </div>
              </div>
            </div>
          );
        }

        const isOutbound = m.direction === "outbound";
        const sender: "ai" | "agent" | "lead" = isOutbound
          ? m.isAiGenerated ? "ai" : "agent"
          : "lead";
        const indicator = isOutbound ? deliveryIndicator(m.deliveryStatus) : null;
        const toneClass =
          indicator?.tone === "error"
            ? "text-red-600"
            : indicator?.tone === "success"
            ? "text-emerald-600"
            : "text-muted-foreground";
        const Icon = indicator?.icon;
        const tooltip =
          indicator?.tone === "error" && m.deliveryError
            ? `${indicator.label} — ${m.deliveryError}`
            : indicator?.label;
        return (
          <div id={domId} key={item.id} className={wrapperClass} data-thread-id={domId}>
            <ChatBubble
              message={stripLegacyBracketPrefix(m.body)}
              sender={sender}
              timestamp={m.createdAt}
              showTimestamp
            />
            {indicator && Icon ? (
              <div
                className={cn("mt-1 flex items-center justify-end gap-1 pr-1 text-[11px]", toneClass)}
                title={tooltip}
                aria-label={tooltip}
              >
                <Icon className="h-3 w-3" />
                <span>
                  {indicator.label}
                  {indicator.tone === "error" && m.deliveryError ? ` — ${m.deliveryError}` : ""}
                </span>
                {indicator.tone === "error" && onRetry ? (
                  <button
                    type="button"
                    onClick={() => handleRetry(m.id)}
                    disabled={retrying === m.id}
                    className="ml-1.5 inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-1.5 py-0.5 text-[10.5px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
                    title="Resend this message"
                  >
                    <RotateCw className={cn("h-2.5 w-2.5", retrying === m.id && "animate-spin")} />
                    {retrying === m.id ? "Retrying" : "Retry"}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
