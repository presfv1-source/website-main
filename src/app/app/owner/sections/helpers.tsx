"use client";

import {
  DollarSign,
} from "lucide-react";

export function StatCard({
  label,
  value,
  subtitle,
  icon: Icon,
  color = "blue",
}: {
  label: string;
  value: string | number;
  subtitle?: string;
  icon: typeof DollarSign;
  color?: "blue" | "emerald" | "purple" | "amber" | "red" | "gray";
}) {
  const colorMap = {
    blue: "bg-blue-500/10 text-blue-600",
    emerald: "bg-emerald-500/10 text-emerald-600",
    purple: "bg-purple-500/10 text-purple-600",
    amber: "bg-amber-500/10 text-amber-600",
    red: "bg-red-500/10 text-red-600",
    gray: "bg-gray-500/10 text-gray-600",
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
      <div className="flex items-start justify-between">
        <div className="space-y-1">
          <p className="text-sm font-medium text-gray-500">{label}</p>
          <p className="text-2xl font-bold text-gray-900">{value}</p>
          {subtitle && (
            <p className="text-xs text-gray-400">{subtitle}</p>
          )}
        </div>
        <div className={`p-2 rounded-lg ${colorMap[color]}`}>
          <Icon className="w-5 h-5" />
        </div>
      </div>
    </div>
  );
}

export function StatusIndicator({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`w-2 h-2 rounded-full ${ok ? "bg-emerald-500" : "bg-red-500"}`} />
      <span className="text-sm text-gray-700">{label}</span>
    </div>
  );
}

export function PlanBadge({ plan }: { plan: string }) {
  const isPro = plan === "pro";
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
        isPro ? "bg-purple-500/10 text-purple-600" : "bg-gray-500/10 text-gray-600"
      }`}
    >
      {isPro ? "Pro" : "Legacy"}
    </span>
  );
}

export function StatusBadge({ status }: { status: string | null }) {
  const s = status ?? "inactive";
  const colors: Record<string, string> = {
    active: "bg-emerald-500/10 text-emerald-600",
    trialing: "bg-blue-500/10 text-blue-600",
    past_due: "bg-amber-500/10 text-amber-600",
    canceled: "bg-red-500/10 text-red-600",
    inactive: "bg-gray-500/10 text-gray-600",
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${colors[s] ?? colors.inactive}`}>
      {s}
    </span>
  );
}

export function formatDate(dateStr: string | null): string {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatTrialEnd(dateStr: string | null, status: string | null): string {
  if (status !== "trialing" || !dateStr) return "—";
  const end = new Date(dateStr).getTime();
  const now = Date.now();
  const daysLeft = Math.max(0, Math.ceil((end - now) / (1000 * 60 * 60 * 24)));
  return `${daysLeft} day${daysLeft !== 1 ? "s" : ""} left`;
}

export function getMrr(plan: string, status: string | null): string {
  if (status !== "active") return "$0";
  if (plan === "pro") return "$2,000";
  return "$0";
}

export function formatTimestamp(dateStr: string | null): string {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}
