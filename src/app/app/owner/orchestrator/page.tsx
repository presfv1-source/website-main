"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Bot,
  Brain,
  Check,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Workflow,
} from "lucide-react";
import { PROVIDER_MODELS } from "@/lib/ai/provider-models";

interface BrokerageRow {
  id: string;
  name: string;
  subscriptionStatus: string | null;
  twilioFromNumber: string | null;
}

interface BrokerageDetail extends BrokerageRow {
  aiProvider: string | null;
  aiModel: string | null;
  aiSystemPrompt: string | null;
  conversationStyle: string | null;
  qualificationPrompt: string | null;
  firstMessageTemplate: string | null;
  followUpTemplate: string | null;
  updatedAt: string;
}

const STYLES = [
  { value: "direct", label: "Direct", description: "Short, decisive, lowest fluff." },
  { value: "conversational", label: "Conversational", description: "Balanced default for most brokerages." },
  { value: "concierge", label: "Concierge", description: "Premium, warmer, more guided." },
];

function formFromBrokerage(brokerage: BrokerageDetail | null) {
  return {
    aiProvider: brokerage?.aiProvider ?? "openai",
    aiModel: brokerage?.aiModel ?? "gpt-4o",
    conversationStyle: brokerage?.conversationStyle ?? "conversational",
    aiSystemPrompt: brokerage?.aiSystemPrompt ?? "",
    qualificationPrompt: brokerage?.qualificationPrompt ?? "",
    firstMessageTemplate: brokerage?.firstMessageTemplate ?? "",
    followUpTemplate: brokerage?.followUpTemplate ?? "",
  };
}

export default function OwnerOrchestratorPage() {
  const [brokerages, setBrokerages] = useState<BrokerageRow[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [selectedBrokerage, setSelectedBrokerage] = useState<BrokerageDetail | null>(null);
  const [form, setForm] = useState(() => formFromBrokerage(null));
  const [search, setSearch] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBrokerages = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const res = await fetch("/api/owner/brokerages", { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setError(json?.error?.message ?? "Failed to load brokerages.");
        setBrokerages([]);
        return;
      }
      setBrokerages(json.data);
      setSelectedId((current) => current || json.data?.[0]?.id || "");
    } catch {
      setError("Failed to load brokerages.");
      setBrokerages([]);
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setSelectedBrokerage(null);
      setForm(formFromBrokerage(null));
      return;
    }
    setLoadingDetail(true);
    setError(null);
    try {
      const res = await fetch(`/api/owner/brokerages/${id}`, { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setError(json?.error?.message ?? "Failed to load orchestrator settings.");
        return;
      }
      setSelectedBrokerage(json.data.brokerage);
      setForm(formFromBrokerage(json.data.brokerage));
    } catch {
      setError("Failed to load orchestrator settings.");
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    loadBrokerages();
  }, [loadBrokerages]);

  useEffect(() => {
    loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const filteredBrokerages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return brokerages;
    return brokerages.filter((brokerage) =>
      brokerage.name.toLowerCase().includes(q) ||
      (brokerage.twilioFromNumber ?? "").includes(q),
    );
  }, [brokerages, search]);

  const save = async () => {
    if (!selectedId) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await fetch(`/api/owner/brokerages/${selectedId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(form),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setError(json?.error?.message ?? "Failed to save orchestrator settings.");
        return;
      }
      setSelectedBrokerage(json.data);
      setForm(formFromBrokerage(json.data));
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
    } catch {
      setError("Failed to save orchestrator settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 lg:px-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link href="/app/owner" className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-900">
            <ArrowLeft className="h-3.5 w-3.5" />
            Admin Console
          </Link>
          <h1 className="text-2xl font-semibold tracking-normal text-gray-950">Orchestrator Settings</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-gray-500">
            Tune the shared conversation engine used by SMS and voice. The orchestrator still owns qualification gates and callback eligibility.
          </p>
        </div>
        <button
          type="button"
          onClick={loadBrokerages}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          {loadingList ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Refresh
        </button>
      </header>

      {error && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {error}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="rounded-lg border border-gray-200 bg-white">
          <div className="border-b border-gray-100 p-3">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find brokerage"
                className="h-9 w-full rounded-md border border-gray-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-gray-400 focus:ring-2 focus:ring-gray-200"
              />
            </label>
          </div>
          <div className="max-h-[620px] divide-y divide-gray-100 overflow-y-auto">
            {loadingList ? (
              <div className="p-6 text-center text-sm text-gray-500">
                <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                Loading
              </div>
            ) : filteredBrokerages.length === 0 ? (
              <div className="p-6 text-center text-sm text-gray-500">No brokerages found.</div>
            ) : (
              filteredBrokerages.map((brokerage) => (
                <button
                  key={brokerage.id}
                  type="button"
                  onClick={() => setSelectedId(brokerage.id)}
                  className={`block w-full px-4 py-3 text-left transition ${
                    selectedId === brokerage.id ? "bg-gray-950 text-white" : "hover:bg-gray-50"
                  }`}
                >
                  <p className="truncate text-sm font-semibold">{brokerage.name}</p>
                  <p className={`mt-1 text-xs ${selectedId === brokerage.id ? "text-gray-300" : "text-gray-500"}`}>
                    {brokerage.subscriptionStatus ?? "inactive"} · {brokerage.twilioFromNumber ?? "no number"}
                  </p>
                </button>
              ))
            )}
          </div>
        </aside>

        <main className="rounded-lg border border-gray-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-gray-100 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700">
                <Workflow className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-gray-950">
                  {selectedBrokerage?.name ?? "Select a brokerage"}
                </h2>
                <p className="mt-0.5 text-xs leading-5 text-gray-500">
                  Provider, model, style, and prompt controls for conversation drafting and fact extraction.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={save}
              disabled={!selectedId || saving || loadingDetail}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-gray-950 px-3 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
              {saving ? "Saving" : saved ? "Saved" : "Save"}
            </button>
          </div>

          {loadingDetail ? (
            <div className="p-8 text-center text-sm text-gray-500">
              <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
              Loading orchestrator controls
            </div>
          ) : !selectedId ? (
            <div className="p-10 text-center">
              <Brain className="mx-auto h-8 w-8 text-gray-300" />
              <p className="mt-2 text-sm font-semibold text-gray-950">No brokerage selected</p>
              <p className="mt-1 text-xs text-gray-500">Select a brokerage to edit its orchestrator.</p>
            </div>
          ) : (
            <div className="space-y-5 p-4">
              <div className="grid gap-3 md:grid-cols-[220px_minmax(0,1fr)]">
                <Field label="AI provider">
                  <select
                    value={form.aiProvider}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        aiProvider: e.target.value,
                        aiModel: PROVIDER_MODELS[e.target.value]?.[0] ?? p.aiModel,
                      }))
                    }
                    className={inputClass}
                  >
                    <option value="openai">OpenAI</option>
                    <option value="groq">Groq</option>
                  </select>
                </Field>
                <Field label="Model">
                  <input
                    list="owner-orchestrator-models"
                    value={form.aiModel}
                    onChange={(e) => setForm((p) => ({ ...p, aiModel: e.target.value }))}
                    className={inputClass}
                  />
                  <datalist id="owner-orchestrator-models">
                    {(PROVIDER_MODELS[form.aiProvider] ?? []).map((model) => (
                      <option key={model} value={model} />
                    ))}
                  </datalist>
                </Field>
              </div>

              <div className="grid gap-2 md:grid-cols-3">
                {STYLES.map((style) => (
                  <button
                    key={style.value}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, conversationStyle: style.value }))}
                    className={`rounded-lg border p-3 text-left transition ${
                      form.conversationStyle === style.value
                        ? "border-gray-950 bg-gray-950 text-white"
                        : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
                    }`}
                  >
                    <p className="text-sm font-semibold">{style.label}</p>
                    <p className={`mt-1 text-xs ${form.conversationStyle === style.value ? "text-gray-300" : "text-gray-500"}`}>
                      {style.description}
                    </p>
                  </button>
                ))}
              </div>

              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs leading-5 text-blue-800">
                <Bot className="mr-1 inline h-3.5 w-3.5" />
                These settings shape extraction and drafting. They do not override hard gates: buyer/seller required facts must still be complete before callback or appointment offers.
              </div>

              <Field label="System prompt">
                <textarea
                  value={form.aiSystemPrompt}
                  onChange={(e) => setForm((p) => ({ ...p, aiSystemPrompt: e.target.value }))}
                  placeholder="Optional assistant behavior for this brokerage."
                  className={`${inputClass} min-h-32 resize-y`}
                />
              </Field>

              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Qualification prompt">
                  <textarea
                    value={form.qualificationPrompt}
                    onChange={(e) => setForm((p) => ({ ...p, qualificationPrompt: e.target.value }))}
                    placeholder="Optional qualification guidance."
                    className={`${inputClass} min-h-28 resize-y`}
                  />
                </Field>
                <Field label="First message template">
                  <textarea
                    value={form.firstMessageTemplate}
                    onChange={(e) => setForm((p) => ({ ...p, firstMessageTemplate: e.target.value }))}
                    placeholder="Optional first outbound SMS template."
                    className={`${inputClass} min-h-28 resize-y`}
                  />
                </Field>
              </div>

              <Field label="Follow-up template">
                <textarea
                  value={form.followUpTemplate}
                  onChange={(e) => setForm((p) => ({ ...p, followUpTemplate: e.target.value }))}
                  placeholder="Optional follow-up template."
                  className={`${inputClass} min-h-28 resize-y`}
                />
              </Field>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1">
      <span className="text-xs font-medium text-gray-600">{label}</span>
      {children}
    </label>
  );
}

const inputClass =
  "w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-gray-400 focus:ring-2 focus:ring-gray-200";
