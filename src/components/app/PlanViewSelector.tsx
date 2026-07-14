"use client";

import { useState, useEffect } from "react";
import { Eye } from "lucide-react";

const PLAN_STORAGE_KEY = "lh_view_as_plan";

export type ViewPlan = "pro";

export function PlanViewSelector({ className }: { className?: string }) {
  return (
    <div className={className}>
      <div className="flex items-center gap-1.5 h-8 px-3 text-xs font-sans border border-dashed border-amber-400 bg-amber-50/50 rounded-md">
        <Eye className="h-3.5 w-3.5 text-amber-600" />
        <span className="text-amber-700 font-medium">Pro (single plan)</span>
      </div>
    </div>
  );
}

export function useViewPlan(): ViewPlan {
  return "pro";
}
