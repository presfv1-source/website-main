"use client";

import { Activity, Mail, MessageSquare, Database, ExternalLink, Zap, ChevronDown, ChevronUp } from "lucide-react";
import { StatusIndicator } from "./helpers";

interface HealthData {
  smsSentMonth: number;
  smsFailedDay: number;
  emailsSentMonth: number;
  emailsFailedDay: number;
  totalMessages: number;
  totalLeads: number;
  totalNotificationLogs: number;
}

interface PlatformHealthProps {
  health: HealthData;
  totalMrr: number;
  expanded: boolean;
  onToggle: () => void;
}

export function PlatformHealth({ health, totalMrr, expanded, onToggle }: PlatformHealthProps) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between px-5 py-4 hover:bg-gray-50/50 transition-colors"
      >
        <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
          <Activity className="w-5 h-5 text-emerald-600" />
          Platform Health
        </h2>
        {expanded ? <ChevronUp className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />}
      </button>
      {expanded && (
        <div className="border-t border-gray-100 p-5 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-emerald-600" />
              Twilio (SMS)
            </h3>
            <StatusIndicator ok={health.smsFailedDay === 0} label={health.smsFailedDay === 0 ? "No failures in 24h" : `${health.smsFailedDay} failed in 24h`} />
            <p className="text-sm text-gray-500">{health.smsSentMonth.toLocaleString()} outbound this month</p>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              <Mail className="w-4 h-4 text-blue-600" />
              Resend (Email)
            </h3>
            <StatusIndicator ok={health.emailsFailedDay === 0} label={health.emailsFailedDay === 0 ? "No failures in 24h" : `${health.emailsFailedDay} failed in 24h`} />
            <p className="text-sm text-gray-500">{health.emailsSentMonth.toLocaleString()} emails this month</p>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              <Database className="w-4 h-4 text-purple-600" />
              Database
            </h3>
            <p className="text-sm text-gray-500">{health.totalLeads.toLocaleString()} leads</p>
            <p className="text-sm text-gray-500">{health.totalMessages.toLocaleString()} messages</p>
            <p className="text-sm text-gray-500">{health.totalNotificationLogs.toLocaleString()} notification logs</p>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              <ExternalLink className="w-4 h-4 text-gray-600" />
              Stripe
            </h3>
            <a
              href="https://dashboard.stripe.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-blue-600 hover:text-blue-700 flex items-center gap-1"
            >
              Open Stripe Dashboard
              <ExternalLink className="w-3 h-3" />
            </a>
            <p className="text-sm text-gray-500">MRR: ${totalMrr.toLocaleString()}</p>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-600" />
              OpenAI
            </h3>
            <a
              href="https://platform.openai.com/usage"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-blue-600 hover:text-blue-700 flex items-center gap-1"
            >
              View Usage Dashboard
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
