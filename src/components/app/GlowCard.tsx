"use client";

import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import type { AccentColor } from "@/lib/ui";

interface GlowCardProps {
  children: React.ReactNode;
  className?: string;
  accent?: AccentColor | "neutral";
  hover?: boolean;
  delay?: number;
  padding?: boolean;
}

export function GlowCard({
  children,
  className,
  accent = "neutral",
  hover = true,
  delay = 0,
  padding = false,
}: GlowCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: [0.16, 1, 0.3, 1] as const }}
      className={cn(
        "relative bg-white rounded-2xl border border-[#f0f0f0] overflow-hidden",
        hover && "transition-all duration-200 hover:border-[#e0e0e0] hover:shadow-[0_2px_8px_rgba(0,0,0,0.04)]",
        padding && "p-5 sm:p-6",
        className
      )}
    >
      {children}
    </motion.div>
  );
}
