"use client";

import { useState, useRef } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import { AnimatedCounter } from "./AnimatedCounter";
import { ACCENT } from "@/lib/ui";
import type { AccentColor } from "@/lib/ui";
import type { LucideIcon } from "lucide-react";

interface StatCardProps {
  title: string;
  value: string | number;
  change?: string;
  changeType?: "up" | "down" | "neutral";
  trend?: { value: string; direction: "up" | "down" };
  sparklineData?: number[];
  icon: LucideIcon;
  iconBg?: string;
  accent?: AccentColor;
  numericValue?: number;
  format?: "number" | "percent" | "duration" | "currency";
  delay?: number;
  className?: string;
  tooltip?: string;
}

function sparklinePath(data: number[]): { line: string; area: string } {
  if (data.length === 0) return { line: "", area: "" };
  const max = Math.max(...data, 1);
  const n = data.length;
  const w = 120;
  const h = 40;
  const pad = 4;
  const points = data.map((v, i) => ({
    x: pad + (i / (n - 1 || 1)) * (w - pad * 2),
    y: pad + (1 - v / max) * (h - pad * 2),
  }));

  let line = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const cpx = (prev.x + curr.x) / 2;
    line += ` C${cpx},${prev.y} ${cpx},${curr.y} ${curr.x},${curr.y}`;
  }

  const area = `${line} L${points[points.length - 1].x},${h} L${points[0].x},${h} Z`;
  return { line, area };
}

function StatTooltip({ text }: { text: string }) {
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const ref = useRef<HTMLDivElement>(null);

  function handleEnter() {
    if (ref.current) {
      const rect = ref.current.getBoundingClientRect();
      setPos({ x: rect.left + rect.width / 2, y: rect.top });
    }
    setShow(true);
  }

  return (
    <div
      ref={ref}
      className="shrink-0"
      onMouseEnter={handleEnter}
      onMouseLeave={() => setShow(false)}
    >
      <svg className="h-3.5 w-3.5 text-[#ccc] cursor-help" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
      {show && createPortal(
        <div
          className="fixed z-[9999] pointer-events-none"
          style={{ left: pos.x, top: pos.y }}
        >
          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-3 py-1.5 bg-[#111] text-white text-[11px] rounded-lg shadow-xl whitespace-nowrap max-w-xs">
            {text}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export function StatCard({
  title,
  value,
  change,
  changeType = "neutral",
  trend: trendProp,
  sparklineData,
  icon: Icon,
  accent = "blue",
  numericValue,
  format,
  delay = 0,
  className,
  tooltip,
}: StatCardProps) {
  const trend =
    trendProp ??
    (change != null && changeType !== "neutral"
      ? { value: change, direction: changeType as "up" | "down" }
      : undefined);

  const spark = sparklineData && sparklineData.length > 0 ? sparklinePath(sparklineData) : null;
  const useAnimated = numericValue != null && format != null;
  const accentConfig = ACCENT[accent];
  const sparkId = `spark-${accent}-${delay}`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: [0.16, 1, 0.3, 1] as const }}
      className={cn(
        "relative bg-white rounded-2xl border border-[#f0f0f0] overflow-hidden",
        "p-4 sm:p-5 flex flex-col gap-3 min-w-0",
        "transition-all duration-200 hover:border-[#e0e0e0] hover:shadow-[0_2px_8px_rgba(0,0,0,0.04)]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={cn("h-9 w-9 rounded-xl flex items-center justify-center shrink-0", accentConfig.iconBg)}>
            <Icon className={cn("h-[18px] w-[18px]", accentConfig.iconText)} />
          </div>
          <span className="text-[11px] font-medium text-[#aaa] uppercase tracking-wide leading-tight line-clamp-2">{title}</span>
          {tooltip && (
            <StatTooltip text={tooltip} />
          )}
        </div>
        {trend != null && (
          <span
            className={cn(
              "text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0",
              trend.direction === "up"
                ? "text-emerald-700 bg-emerald-50"
                : "text-red-600 bg-red-50"
            )}
          >
            {trend.direction === "up" ? "\u2191" : "\u2193"} {trend.value}
          </span>
        )}
      </div>

      <div className="flex items-end justify-between gap-3">
        <div className="text-2xl sm:text-[28px] font-semibold font-display text-[#222] tracking-tight truncate leading-none">
          {useAnimated ? (
            <AnimatedCounter value={numericValue!} format={format} duration={1.6} />
          ) : (
            value
          )}
        </div>

        {spark && (
          <svg className="h-10 w-24 sm:w-28 shrink-0" viewBox="0 0 120 40" fill="none">
            <defs>
              <linearGradient id={sparkId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={accentConfig.hex} stopOpacity="0.15" />
                <stop offset="100%" stopColor={accentConfig.hex} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={spark.area} fill={`url(#${sparkId})`} />
            <path
              d={spark.line}
              stroke={accentConfig.hex}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              opacity="0.6"
            />
          </svg>
        )}
      </div>
    </motion.div>
  );
}
