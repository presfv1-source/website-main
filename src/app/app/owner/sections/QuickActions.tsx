"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Phone, Send, Eye, Download } from "lucide-react";

interface QuickActionsProps {
  onCreateBrokerage: () => void;
  onExportCsv: () => void;
}

export function QuickActions({ onCreateBrokerage, onExportCsv }: QuickActionsProps) {
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const handleSendTestNotification = async () => {
    setSendingTest(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/owner/test-notification", {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json();
      setTestResult(json.success ? "Test notification sent successfully" : `Failed: ${json.error ?? "Unknown error"}`);
    } catch {
      setTestResult("Failed to send test notification");
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="flex flex-wrap gap-3">
      <button
        onClick={onCreateBrokerage}
        className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors shadow-sm"
      >
        <Plus className="w-4 h-4" />
        Create Brokerage
      </button>
      <Link
        href="/app/owner/numbers"
        className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors shadow-sm"
      >
        <Phone className="w-4 h-4" />
        Assign Number
      </Link>
      <button
        onClick={handleSendTestNotification}
        disabled={sendingTest}
        className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors shadow-sm disabled:opacity-50"
      >
        <Send className="w-4 h-4" />
        {sendingTest ? "Sending..." : "Send Test Notification"}
      </button>
      <Link
        href="/app/leads?view=all"
        className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors shadow-sm"
      >
        <Eye className="w-4 h-4" />
        View All Leads
      </Link>
      <button
        onClick={onExportCsv}
        className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors shadow-sm"
      >
        <Download className="w-4 h-4" />
        Export CSV
      </button>
      {testResult && (
        <span className={`text-sm self-center ${testResult.includes("success") ? "text-emerald-600" : "text-red-600"}`}>
          {testResult}
        </span>
      )}
    </div>
  );
}
