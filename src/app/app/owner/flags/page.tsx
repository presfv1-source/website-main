"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { ArrowLeft, Flag, Plus, Trash2, ChevronDown } from "lucide-react";

interface Brokerage {
  id: string;
  name: string;
}

interface FeatureFlag {
  id: string;
  brokerageId: string;
  brokerageName: string;
  key: string;
  enabled: boolean;
  notes: string | null;
  updatedAt: string;
}

export default function OwnerFlagsPage() {
  const [brokerages, setBrokerages] = useState<Brokerage[]>([]);
  const [selectedBrokerage, setSelectedBrokerage] = useState<string>("");
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [loading, setLoading] = useState(true);
  const [newKey, setNewKey] = useState("");
  const [newNotes, setNewNotes] = useState("");

  const fetchBrokerages = useCallback(() => {
    fetch("/api/owner/brokerages", { credentials: "include" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.success) setBrokerages(json.data);
      })
      .finally(() => setLoading(false));
  }, []);

  const fetchFlags = useCallback(() => {
    const url = selectedBrokerage
      ? `/api/owner/flags?brokerageId=${selectedBrokerage}`
      : "/api/owner/flags";
    fetch(url, { credentials: "include" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.success) setFlags(json.data);
      });
  }, [selectedBrokerage]);

  useEffect(() => {
    fetchBrokerages();
  }, [fetchBrokerages]);

  useEffect(() => {
    fetchFlags();
  }, [fetchFlags]);

  const toggleFlag = async (flagId: string, enabled: boolean) => {
    await fetch(`/api/owner/flags/${flagId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ enabled: !enabled }),
    });
    fetchFlags();
  };

  const updateNotes = async (flagId: string, notes: string) => {
    await fetch(`/api/owner/flags/${flagId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ notes }),
    });
  };

  const createFlag = async () => {
    if (!selectedBrokerage || !newKey.trim()) return;
    await fetch("/api/owner/flags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        brokerageId: selectedBrokerage,
        key: newKey.trim(),
        notes: newNotes.trim() || null,
      }),
    });
    setNewKey("");
    setNewNotes("");
    fetchFlags();
  };

  const deleteFlag = async (flagId: string) => {
    await fetch(`/api/owner/flags/${flagId}`, {
      method: "DELETE",
      credentials: "include",
    });
    fetchFlags();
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
          <Flag className="w-6 h-6 text-gray-400" />
          Feature Flags
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          Enable or disable features per brokerage
        </p>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <label className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-2">
          Select Brokerage
        </label>
        <div className="relative">
          <select
            value={selectedBrokerage}
            onChange={(e) => setSelectedBrokerage(e.target.value)}
            className="w-full appearance-none px-4 py-2.5 pr-10 rounded-lg border border-gray-200 bg-gray-50 text-gray-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <option value="">All Brokerages</option>
            {brokerages.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
        </div>
      </div>

      {selectedBrokerage && (
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <h3 className="text-sm font-medium text-gray-900 mb-3">Create Flag</h3>
          <div className="flex gap-3">
            <input
              type="text"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              placeholder="Flag key (e.g., prompt_v2)"
              className="flex-1 px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-gray-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            <input
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Notes (optional)"
              className="flex-1 px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-gray-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            <button
              onClick={createFlag}
              disabled={!newKey.trim()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        {flags.length === 0 ? (
          <div className="p-8 text-center text-gray-500 text-sm">
            {selectedBrokerage ? "No flags for this brokerage" : "No flags configured yet"}
          </div>
        ) : (
          <div className="divide-y divide-gray-50">
            {flags.map((flag) => (
              <div key={flag.id} className="px-4 py-3 flex items-center gap-4 hover:bg-gray-50/50 transition-colors">
                <button
                  onClick={() => toggleFlag(flag.id, flag.enabled)}
                  className={`relative w-10 h-5 rounded-full transition-colors ${
                    flag.enabled ? "bg-blue-600" : "bg-gray-300"
                  }`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                    flag.enabled ? "translate-x-5" : ""
                  }`} />
                </button>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <code className="text-sm font-mono font-medium text-gray-900">
                      {flag.key}
                    </code>
                    {!selectedBrokerage && (
                      <span className="text-xs text-gray-400">
                        {flag.brokerageName}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    defaultValue={flag.notes || ""}
                    placeholder="Add notes..."
                    onBlur={(e) => updateNotes(flag.id, e.target.value)}
                    className="mt-1 w-full text-xs text-gray-500 bg-transparent border-none outline-none placeholder:text-gray-300:text-[#404050]"
                  />
                </div>

                <button
                  onClick={() => deleteFlag(flag.id)}
                  className="p-1.5 rounded-md text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
