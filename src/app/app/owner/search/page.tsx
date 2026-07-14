"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Search,
  Phone,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  XCircle,
  User,
  Building2,
} from "lucide-react";

interface LeadResult {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  status: string;
  source: string | null;
  optedOut: boolean;
  brokerageId: string;
  brokerageName: string;
  aiScore: number | null;
  aiSummary: string | null;
  budget: string | null;
  timeline: string | null;
  propertyInterest: string | null;
  createdAt: string;
  messages: {
    id: string;
    direction: string;
    body: string;
    fromNumber: string | null;
    toNumber: string | null;
    createdAt: string;
  }[];
}

function formatTime(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function OwnerSearchPage() {
  const [phone, setPhone] = useState("");
  const [results, setResults] = useState<LeadResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [expandedLead, setExpandedLead] = useState<string | null>(null);

  const handleSearch = async () => {
    if (!phone.trim()) return;
    setLoading(true);
    setSearched(true);
    try {
      const res = await fetch(`/api/owner/search?phone=${encodeURIComponent(phone.trim())}`, {
        credentials: "include",
      });
      const json = await res.json();
      if (json?.success) {
        setResults(json.data);
        if (json.data.length === 1) setExpandedLead(json.data[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (leadId: string, action: "optOut" | "close") => {
    const body = action === "optOut" ? { optedOut: true } : { status: "dead" };
    await fetch(`/api/owner/leads/${leadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    });
    handleSearch();
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <Link
          href="/app/owner"
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Admin Console
        </Link>
        <h1 className="text-2xl font-semibold tracking-normal text-gray-950 flex items-center gap-2">
          <Search className="w-6 h-6 text-gray-400" />
          Lead Search
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          Search any lead by phone number across all brokerages
        </p>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <div className="flex gap-3">
          <div className="relative flex-1">
            <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              placeholder="Enter phone number..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>
          <button
            onClick={handleSearch}
            disabled={loading}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {loading ? "Searching..." : "Search"}
          </button>
        </div>
      </div>

      {searched && (
        <div className="space-y-4">
          {results.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">
              No leads found for this phone number
            </div>
          ) : (
            results.map((lead) => (
              <div
                key={lead.id}
                className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden"
              >
                <button
                  onClick={() => setExpandedLead(expandedLead === lead.id ? null : lead.id)}
                  className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-50/50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-blue-500/10 flex items-center justify-center">
                      <User className="w-4 h-4 text-blue-600" />
                    </div>
                    <div className="text-left">
                      <p className="text-sm font-medium text-gray-900">
                        {lead.name || lead.phone}
                      </p>
                      <p className="text-xs text-gray-500">{lead.phone}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1 text-xs text-gray-500">
                      <Building2 className="w-3 h-3" />
                      {lead.brokerageName}
                    </span>
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                      lead.optedOut
                        ? "bg-red-500/10 text-red-600"
                        : lead.status === "qualified"
                        ? "bg-emerald-500/10 text-emerald-600"
                        : "bg-gray-500/10 text-gray-600"
                    }`}>
                      {lead.optedOut ? "Opted Out" : lead.status}
                    </span>
                  </div>
                </button>

                {expandedLead === lead.id && (
                  <div className="border-t border-gray-100">
                    <div className="px-4 py-3 bg-gray-50/50 flex items-center gap-4 flex-wrap">
                      {lead.aiScore != null && (
                        <span className="text-xs text-gray-500">
                          Score: <strong className="text-gray-900">{lead.aiScore}</strong>
                        </span>
                      )}
                      {lead.budget && (
                        <span className="text-xs text-gray-500">
                          Budget: <strong className="text-gray-900">{lead.budget}</strong>
                        </span>
                      )}
                      {lead.timeline && (
                        <span className="text-xs text-gray-500">
                          Timeline: <strong className="text-gray-900">{lead.timeline}</strong>
                        </span>
                      )}
                      {lead.propertyInterest && (
                        <span className="text-xs text-gray-500">
                          Area: <strong className="text-gray-900">{lead.propertyInterest}</strong>
                        </span>
                      )}
                      <div className="ml-auto flex gap-2">
                        {!lead.optedOut && (
                          <button
                            onClick={() => handleAction(lead.id, "optOut")}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-red-500/10 text-red-600 hover:bg-red-500/20 transition-colors"
                          >
                            <Ban className="w-3 h-3" />
                            Mark Opted Out
                          </button>
                        )}
                        {lead.status !== "dead" && (
                          <button
                            onClick={() => handleAction(lead.id, "close")}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-gray-500/10 text-gray-600 hover:bg-gray-500/20 transition-colors"
                          >
                            <XCircle className="w-3 h-3" />
                            Close Lead
                          </button>
                        )}
                      </div>
                    </div>

                    {lead.aiSummary && (
                      <div className="px-4 py-2 border-t border-gray-50">
                        <p className="text-xs text-gray-500 mb-0.5 font-medium">AI Summary</p>
                        <p className="text-sm text-gray-700">{lead.aiSummary}</p>
                      </div>
                    )}

                    <div className="border-t border-gray-100 max-h-[400px] overflow-y-auto">
                      {lead.messages.length === 0 ? (
                        <div className="p-4 text-center text-sm text-gray-500">No messages</div>
                      ) : (
                        <div className="divide-y divide-gray-50">
                          {lead.messages.map((msg) => (
                            <div key={msg.id} className="px-4 py-2.5">
                              <div className="flex items-center justify-between mb-0.5">
                                <span className={`inline-flex items-center gap-1 text-xs font-medium ${
                                  msg.direction === "inbound"
                                    ? "text-blue-600"
                                    : "text-emerald-600"
                                }`}>
                                  {msg.direction === "inbound" ? (
                                    <ArrowDownLeft className="w-3 h-3" />
                                  ) : (
                                    <ArrowUpRight className="w-3 h-3" />
                                  )}
                                  {msg.direction === "inbound" ? "Inbound" : "Outbound"}
                                </span>
                                <span className="text-xs text-gray-400">{formatTime(msg.createdAt)}</span>
                              </div>
                              <p className="text-sm text-gray-700">{msg.body}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
