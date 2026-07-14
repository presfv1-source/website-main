"use client";

import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import type { AccentColor } from "@/lib/ui";
import { cardEnterTransition, cardEnterVariants } from "./CardEnter";

interface DetailCardProps {
  title: string;
  icon?: React.ReactNode;
  accentColor?: AccentColor;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function DetailCard({
  title,
  icon,
  accentColor = "blue",
  headerAction,
  children,
  className,
}: DetailCardProps) {
  return (
    <motion.div
      initial={false}
      animate={cardEnterVariants.animate}
      transition={cardEnterTransition}
      className={cn(
        "bg-white rounded-2xl border border-[#f0f0f0] overflow-hidden",
        "shadow-[0_1px_3px_rgba(0,0,0,0.04)]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-[#f5f5f5]">
        <div className="flex items-center gap-2.5 min-w-0">
          {icon && (
            <span className="shrink-0">{icon}</span>
          )}
          <h3 className="text-[14px] font-semibold font-display text-[#222] truncate">
            {title}
          </h3>
        </div>
        {headerAction && (
          <div className="shrink-0">{headerAction}</div>
        )}
      </div>
      <div className="p-5">{children}</div>
    </motion.div>
  );
}
