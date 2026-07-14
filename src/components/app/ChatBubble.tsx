"use client";

import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCheck, Clock, Sparkles } from "lucide-react";

interface ChatBubbleProps {
  message: string;
  sender: "ai" | "agent" | "lead";
  timestamp: string;
  status?: "sent" | "delivered" | "read";
  showTimestamp?: boolean;
  className?: string;
}

function formatMessageTime(time: string): string {
  const d = new Date(time);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) {
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const senderStyles = {
  ai: "bg-gradient-to-br from-purple-50/90 to-indigo-50/90 text-[#111111] border border-purple-100/40 rounded-bl-md shadow-[0_2px_8px_rgba(139,92,246,0.06),0_1px_2px_rgba(0,0,0,0.02)]",
  agent: "bg-gradient-to-br from-[#111111] to-[#2a2a2a] text-white rounded-br-md shadow-[0_2px_8px_rgba(0,0,0,0.12),0_1px_3px_rgba(0,0,0,0.08)]",
  lead: "bg-white text-[#111111] border border-[#e8e8e8] rounded-bl-md shadow-[0_2px_8px_rgba(0,0,0,0.04),0_1px_2px_rgba(0,0,0,0.02)]",
};

export function ChatBubble({
  message,
  sender,
  timestamp,
  status,
  showTimestamp = false,
  className,
}: ChatBubbleProps) {
  const isOutbound = sender === "ai" || sender === "agent";

  return (
    <div
      className={cn(
        "flex flex-col gap-0.5 max-w-[75%] mb-1.5",
        isOutbound ? "ml-auto items-end" : "mr-auto items-start",
        className
      )}
    >
      {sender === "ai" && (
        <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-gradient-to-r from-purple-50 to-indigo-50 text-purple-600 rounded-md px-2 py-0.5 border border-purple-100/60 mb-1 shadow-[0_1px_2px_rgba(139,92,246,0.08)]">
          <Sparkles className="h-2.5 w-2.5" />
          AI Assistant
        </span>
      )}
      <div
        className={cn(
          "rounded-2xl px-4 py-3 text-[13.5px] leading-relaxed transition-all duration-200 relative",
          senderStyles[sender]
        )}
      >
        {message}
      </div>
      <AnimatePresence>
        {showTimestamp && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.15 }}
            className="flex items-center gap-1.5 px-1 overflow-hidden mt-0.5"
          >
            {isOutbound && status && (
              <span className="text-[#b0b0b0]">
                <CheckCheck className="h-3 w-3" />
              </span>
            )}
            {sender === "ai" && isOutbound && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-gradient-to-r from-purple-50 to-indigo-50 text-purple-600 rounded-md px-1.5 py-0.5 border border-purple-100/60 shadow-[0_1px_2px_rgba(139,92,246,0.08)]">
                <Sparkles className="h-2.5 w-2.5" />
                AI
              </span>
            )}
            <span className="text-[10.5px] text-[#bbb] tabular-nums flex items-center gap-1">
              <Clock className="h-2.5 w-2.5" />
              {formatMessageTime(timestamp)}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
