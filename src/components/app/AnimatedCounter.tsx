"use client";

import { useEffect, useRef, useState } from "react";
import { useInView, animate } from "framer-motion";

interface AnimatedCounterProps {
  value: number;
  format?: "number" | "percent" | "duration" | "currency";
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
}

function formatValue(v: number, format: AnimatedCounterProps["format"]): string {
  switch (format) {
    case "percent":
      return `${Math.round(v)}%`;
    case "duration": {
      if (v < 60) return `${Math.round(v)}s`;
      if (v < 3600) return `${Math.round(v / 60)}m`;
      return `${(v / 3600).toFixed(1)}h`;
    }
    case "currency":
      return `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
    default:
      return v >= 1000
        ? v.toLocaleString("en-US", { maximumFractionDigits: 0 })
        : String(Math.round(v));
  }
}

export function AnimatedCounter({
  value,
  format = "number",
  prefix = "",
  suffix = "",
  duration = 1.2,
  className,
}: AnimatedCounterProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const isInView = useInView(ref, { once: true, margin: "-40px" });
  const [display, setDisplay] = useState(formatValue(0, format));
  const valueRef = useRef({ current: 0 });

  useEffect(() => {
    if (!isInView) return;
    const controls = animate(valueRef.current.current, value, {
      duration,
      ease: [0.16, 1, 0.3, 1] as const,
      onUpdate(v) {
        setDisplay(formatValue(v, format));
        valueRef.current.current = v;
      },
    });
    return () => controls.stop();
  }, [isInView, value, format, duration]);

  return (
    <span ref={ref} className={className}>
      {prefix}{display}{suffix}
    </span>
  );
}
