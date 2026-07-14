"use client";

import Link from "next/link";
import { Building2, ChevronDown, ChevronUp } from "lucide-react";
import { PlanBadge, StatusBadge, formatDate, formatTrialEnd, getMrr } from "./helpers";

interface BrokerageRow {
  id: string;
  name: string;
  plan: string;
  subscriptionStatus: string | null;
  twilioFromNumber: string | null;
  stripeCustomerId: string | null;
  trialEndDate: string | null;
  createdAt: string;
  ownerEmail: string | null;
  leadsTotal: number;
  leads7d: number;
  qualified7d: number;
}

interface BrokerageTableProps {
  brokerages: BrokerageRow[];
  expanded: boolean;
  onToggle: () => void;
  onImpersonate: (id: string) => void;
  onCancel: (id: string, name: string) => void;
  onPlanChange: (brokerage: { id: string; name: string; currentPlan: string }) => void;
}

export function BrokerageTable({
  brokerages,
  expanded,
  onToggle,
  onImpersonate,
  onCancel,
  onPlanChange,
}: BrokerageTableProps) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between px-5 py-4 hover:bg-gray-50/50 transition-colors"
      >
        <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
          <Building2 className="w-5 h-5 text-blue-600" />
          Brokerage Accounts
          <span className="text-sm font-normal text-gray-400">({brokerages.length})</span>
        </h2>
        {expanded ? <ChevronUp className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />}
      </button>
      {expanded && (
        <div className="overflow-x-auto border-t border-gray-100">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100">
                <th className="text-left px-4 py-3 font-medium text-gray-500">Brokerage</th>
                <th className="text-left px-4 py-3 font-medium text-gray-500">Owner</th>
                <th className="text-left px-4 py-3 font-medium text-gray-500">Plan</th>
                <th className="text-left px-4 py-3 font-medium text-gray-500">Status</th>
                <th className="text-right px-4 py-3 font-medium text-gray-500">MRR</th>
                <th className="text-right px-4 py-3 font-medium text-gray-500">Leads</th>
                <th className="text-right px-4 py-3 font-medium text-gray-500">7d</th>
                <th className="text-right px-4 py-3 font-medium text-gray-500">Qual 7d</th>
                <th className="text-left px-4 py-3 font-medium text-gray-500">Trial</th>
                <th className="text-left px-4 py-3 font-medium text-gray-500">Joined</th>
                <th className="text-right px-4 py-3 font-medium text-gray-500">Actions</th>
              </tr>
            </thead>
            <tbody>
              {brokerages.map((b) => (
                <tr key={b.id} className="border-b border-gray-50 hover:bg-gray-50/50 transition-colors">
                  <td className="px-4 py-3 font-medium text-gray-900">{b.name}</td>
                  <td className="px-4 py-3 text-gray-600 text-xs">{b.ownerEmail ?? "—"}</td>
                  <td className="px-4 py-3"><PlanBadge plan={b.plan} /></td>
                  <td className="px-4 py-3"><StatusBadge status={b.subscriptionStatus} /></td>
                  <td className="px-4 py-3 text-right text-gray-700 font-medium">{getMrr(b.plan, b.subscriptionStatus)}</td>
                  <td className="px-4 py-3 text-right text-gray-600">{b.leadsTotal}</td>
                  <td className="px-4 py-3 text-right text-gray-600">{b.leads7d}</td>
                  <td className="px-4 py-3 text-right text-gray-600">{b.qualified7d}</td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{formatTrialEnd(b.trialEndDate, b.subscriptionStatus)}</td>
                  <td className="px-4 py-3 text-gray-500 text-xs">{formatDate(b.createdAt)}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Link
                        href={`/app/owner/brokerages/${b.id}`}
                        className="px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 rounded transition-colors"
                      >
                        Open
                      </Link>
                      <button
                        onClick={() => onImpersonate(b.id)}
                        className="px-2 py-1 text-xs font-medium text-purple-600 hover:bg-purple-50 rounded transition-colors"
                      >
                        Impersonate
                      </button>
                      <button
                        onClick={() => onPlanChange({ id: b.id, name: b.name, currentPlan: b.plan })}
                        className="px-2 py-1 text-xs font-medium text-amber-600 hover:bg-amber-50 rounded transition-colors"
                      >
                        Plan
                      </button>
                      {b.subscriptionStatus === "active" && (
                        <button
                          onClick={() => onCancel(b.id, b.name)}
                          className="px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 rounded transition-colors"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {brokerages.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-gray-400">No brokerages found</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
