"use client";

import { cn } from "@/lib/utils";
import { Breadcrumbs } from "./Breadcrumbs";
import type { BreadcrumbSegment } from "./Breadcrumbs";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  right?: React.ReactNode;
  breadcrumbs?: BreadcrumbSegment[];
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  action,
  right,
  breadcrumbs,
  className,
}: PageHeaderProps) {
  const actions = action ?? right;
  return (
    <div className={cn("flex items-start justify-between mb-6", className)}>
      <div className="min-w-0">
        {breadcrumbs != null && breadcrumbs.length > 0 && (
          <Breadcrumbs segments={breadcrumbs} className="mb-2" />
        )}
        <h1 className="text-[22px] font-display font-semibold tracking-tight text-[#111111]">
          {title}
        </h1>
        {subtitle && (
          <p className="text-[13px] text-[#999] font-sans mt-1">{subtitle}</p>
        )}
      </div>
      {actions != null && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}
