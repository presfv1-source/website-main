"use client";

import { Users, ChevronDown, ChevronUp } from "lucide-react";
import { PlanBadge, StatusBadge, formatDate } from "./helpers";

interface SignupRow {
  id: string;
  name: string;
  plan: string;
  subscriptionStatus: string | null;
  createdAt: string;
  ownerEmail: string | null;
  hasActivity: boolean;
}

interface RecentSignupsProps {
  signups: SignupRow[];
  expanded: boolean;
  onToggle: () => void;
}

export function RecentSignups({ signups, expanded, onToggle }: RecentSignupsProps) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between px-5 py-4 hover:bg-gray-50/50 transition-colors"
      >
        <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
          <Users className="w-5 h-5 text-emerald-600" />
          Recent Signups
          <span className="text-sm font-normal text-gray-400">(last 10)</span>
        </h2>
        {expanded ? <ChevronUp className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />}
      </button>
      {expanded && (
        <div className="border-t border-gray-100 divide-y divide-gray-50">
          {signups.map((s) => (
            <div key={s.id} className="px-5 py-3 flex items-center justify-between hover:bg-gray-50/50 transition-colors">
              <div className="flex items-center gap-4">
                <div>
                  <p className="text-sm font-medium text-gray-900">{s.name}</p>
                  <p className="text-xs text-gray-500">{s.ownerEmail ?? "—"}</p>
                </div>
                <PlanBadge plan={s.plan} />
                <StatusBadge status={s.subscriptionStatus} />
              </div>
              <div className="flex items-center gap-4">
                <span className={`text-xs px-2 py-0.5 rounded-full ${s.hasActivity ? "bg-emerald-500/10 text-emerald-600" : "bg-gray-100 text-gray-500"}`}>
                  {s.hasActivity ? "Has leads" : "No activity"}
                </span>
                <span className="text-xs text-gray-400">{formatDate(s.createdAt)}</span>
              </div>
            </div>
          ))}
          {signups.length === 0 && (
            <div className="px-5 py-8 text-center text-gray-400 text-sm">No signups yet</div>
          )}
        </div>
      )}
    </div>
  );
}
