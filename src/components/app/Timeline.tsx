"use client";

import { cn } from "@/lib/utils";
import { MessageSquare, Tag, UserPlus, Sparkles, PlusCircle, StickyNote, Handshake, AlertTriangle, Route, Cog } from "lucide-react";
import { motion } from "framer-motion";

export interface TimelineItem {
  id: string;
  title: string;
  description?: string;
  time?: string;
  sortKey?: number;
  type?: "message" | "status" | "note" | "assignment" | "qualification" | "created" | "commitment" | "escalation" | "routing" | "system" | "default";
}

interface TimelineProps {
  items: TimelineItem[];
  className?: string;
}

const iconMap = {
  message: MessageSquare,
  status: Tag,
  assignment: UserPlus,
  qualification: Sparkles,
  created: PlusCircle,
  note: StickyNote,
  commitment: Handshake,
  escalation: AlertTriangle,
  routing: Route,
  system: Cog,
  default: Tag,
};

const colorMap: Record<string, { bg: string; text: string; glow: string; ring: string }> = {
  message: { bg: "bg-blue-50", text: "text-blue-500", glow: "shadow-[0_0_8px_rgba(59,130,246,0.25)]", ring: "ring-blue-100" },
  status: { bg: "bg-emerald-50", text: "text-emerald-500", glow: "shadow-[0_0_8px_rgba(16,185,129,0.25)]", ring: "ring-emerald-100" },
  assignment: { bg: "bg-violet-50", text: "text-violet-500", glow: "shadow-[0_0_8px_rgba(139,92,246,0.25)]", ring: "ring-violet-100" },
  qualification: { bg: "bg-amber-50", text: "text-amber-500", glow: "shadow-[0_0_8px_rgba(245,158,11,0.25)]", ring: "ring-amber-100" },
  created: { bg: "bg-gray-50", text: "text-gray-400", glow: "shadow-sm", ring: "ring-gray-100" },
  note: { bg: "bg-yellow-50", text: "text-yellow-600", glow: "shadow-[0_0_8px_rgba(234,179,8,0.2)]", ring: "ring-yellow-100" },
  commitment: { bg: "bg-teal-50", text: "text-teal-600", glow: "shadow-[0_0_8px_rgba(20,184,166,0.25)]", ring: "ring-teal-100" },
  escalation: { bg: "bg-red-50", text: "text-red-600", glow: "shadow-[0_0_8px_rgba(239,68,68,0.25)]", ring: "ring-red-100" },
  routing: { bg: "bg-indigo-50", text: "text-indigo-600", glow: "shadow-[0_0_8px_rgba(99,102,241,0.25)]", ring: "ring-indigo-100" },
  system: { bg: "bg-slate-50", text: "text-slate-500", glow: "shadow-sm", ring: "ring-slate-100" },
  default: { bg: "bg-gray-50", text: "text-gray-400", glow: "shadow-sm", ring: "ring-gray-100" },
};

export function Timeline({ items, className }: TimelineProps) {
  return (
    <div className={cn("relative", className)}>
      <div
        className="absolute left-[17px] top-2 bottom-2 w-px"
        style={{
          background: "linear-gradient(to bottom, transparent, #e0e0e0 6%, #e0e0e0 94%, transparent)",
        }}
      />
      <ul className="space-y-1">
        {items.map((item, index) => {
          const type = item.type ?? "default";
          const Icon = iconMap[type] ?? iconMap.default;
          const colors = colorMap[type] ?? colorMap.default;

          const isMessage = type === "message";
          const isNote = type === "note";
          const isQualification = type === "qualification";
          const isInbound = item.title?.toLowerCase().includes("inbound");

          return (
            <motion.li
              key={item.id}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.35, delay: index * 0.04 }}
              className="relative flex gap-3 pl-12 py-2 group"
            >
              <div
                className={cn(
                  "absolute left-0 top-3 flex h-[34px] w-[34px] items-center justify-center rounded-full ring-2 z-10 transition-shadow duration-300",
                  colors.bg,
                  colors.text,
                  colors.glow,
                  colors.ring,
                  "group-hover:shadow-md"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </div>

              {isMessage ? (
                <div className="flex-1 min-w-0">
                  <div
                    className={cn(
                      "rounded-2xl px-4 py-3 max-w-[90%] transition-shadow duration-200",
                      isInbound
                        ? "bg-white border border-[#e8e8e8] rounded-tl-sm shadow-sm hover:shadow-md"
                        : "bg-gradient-to-br from-blue-50 to-blue-50/80 border border-blue-100 rounded-tr-sm ml-auto shadow-sm hover:shadow-md"
                    )}
                  >
                    <p className={cn(
                      "text-[11px] font-semibold mb-1.5 uppercase tracking-wider",
                      isInbound ? "text-muted-foreground" : "text-blue-500"
                    )}>
                      {item.title}
                    </p>
                    {item.description && (
                      <p className="text-sm whitespace-pre-wrap leading-relaxed">{item.description}</p>
                    )}
                  </div>
                  {item.time && (
                    <p className={cn(
                      "text-[11px] text-muted-foreground mt-1.5 opacity-60 group-hover:opacity-100 transition-opacity",
                      !isInbound && "text-right"
                    )}>
                      {item.time}
                    </p>
                  )}
                </div>
              ) : isNote ? (
                <div className="flex-1 min-w-0">
                  <div className="rounded-xl px-4 py-3 bg-gradient-to-br from-yellow-50/90 to-amber-50/60 border border-yellow-200/50 shadow-sm hover:shadow-md transition-shadow duration-200">
                    <p className="text-[11px] font-semibold mb-1.5 text-yellow-700 uppercase tracking-wider">{item.title}</p>
                    {item.description && (
                      <p className="text-sm text-yellow-900/80 whitespace-pre-wrap leading-relaxed">{item.description}</p>
                    )}
                  </div>
                  {item.time && (
                    <p className="text-[11px] text-muted-foreground mt-1.5 opacity-60 group-hover:opacity-100 transition-opacity">{item.time}</p>
                  )}
                </div>
              ) : isQualification ? (
                <div className="flex-1 min-w-0">
                  <div className="rounded-xl px-4 py-3 bg-gradient-to-br from-amber-50 to-orange-50/80 border border-amber-200/50 shadow-sm hover:shadow-md transition-shadow duration-200">
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <Sparkles className="h-3 w-3 text-amber-500" />
                      <p className="text-[11px] font-semibold text-amber-600 uppercase tracking-wider">{item.title}</p>
                    </div>
                    {item.description && (
                      <p className="text-sm text-amber-900/80 whitespace-pre-wrap leading-relaxed">{item.description}</p>
                    )}
                  </div>
                  {item.time && (
                    <p className="text-[11px] text-muted-foreground mt-1.5 opacity-60 group-hover:opacity-100 transition-opacity">{item.time}</p>
                  )}
                </div>
              ) : (
                <div className="flex-1 min-w-0 pt-1">
                  <p className="text-sm font-medium">{item.title}</p>
                  {item.description && (
                    <p className="text-sm text-muted-foreground mt-0.5 whitespace-pre-wrap">{item.description}</p>
                  )}
                  {item.time && (
                    <p className="text-[11px] text-muted-foreground mt-1.5 opacity-60 group-hover:opacity-100 transition-opacity">{item.time}</p>
                  )}
                </div>
              )}
            </motion.li>
          );
        })}
      </ul>
    </div>
  );
}
