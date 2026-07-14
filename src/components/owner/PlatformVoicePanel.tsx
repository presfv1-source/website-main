"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, Mic2, Save } from "lucide-react";

interface RetellVoice {
  voice_id: string;
  voice_name: string | null;
  gender: string | null;
  provider: string | null;
  accent: string | null;
  age: string | null;
  preview_audio_url: string | null;
}

interface RetellVoiceData {
  currentVoiceId: string | null;
  agentName: string | null;
  voices: RetellVoice[];
}

/**
 * Admin control for the Retell voice runtime. There is exactly ONE Retell
 * agent for the whole platform (`/api/v2/retell/voice` edits the agent from
 * env config, not a per-brokerage setting), so this panel lives on the
 * platform-level Voice And Phone page — never inside a single brokerage's
 * control room, where it would look brokerage-scoped.
 */
export function PlatformVoicePanel() {
  const [data, setData] = useState<RetellVoiceData | null>(null);
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v2/retell/voice", { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setError(json?.error ?? "Voice provider is not configured.");
        return;
      }
      setData(json.data);
      setSelectedVoiceId(json.data.currentVoiceId ?? "");
    } catch {
      setError("Failed to load voice provider.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!selectedVoiceId) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await fetch("/api/v2/retell/voice", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ voice_id: selectedVoiceId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setError(json?.error ?? "Failed to update voice.");
        return;
      }
      setData((prev) => (prev ? { ...prev, currentVoiceId: json.data.currentVoiceId ?? selectedVoiceId } : prev));
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
    } catch {
      setError("Failed to update voice.");
    } finally {
      setSaving(false);
    }
  };

  const currentVoice = data?.voices.find((voice) => voice.voice_id === data.currentVoiceId) ?? null;

  return (
    <section className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-gray-100 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-gray-50 text-gray-600">
            <Mic2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-gray-950">Platform Voice Runtime</h2>
            <p className="mt-0.5 text-xs leading-5 text-gray-500">
              One Retell voice agent serves every brokerage — changing the voice here changes calls platform-wide.
              OpenAI Realtime can sit behind this boundary later without changing brokerage logic.
            </p>
          </div>
        </div>
        {data ? (
          <button
            type="button"
            onClick={save}
            disabled={saving || !selectedVoiceId || selectedVoiceId === data.currentVoiceId}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md bg-gray-950 px-3 text-sm font-medium text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : saved ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {saved ? "Saved" : "Save"}
          </button>
        ) : null}
      </div>
      <div className="p-4">
        {loading ? (
          <div className="rounded-md border border-gray-100 bg-gray-50 p-4 text-sm text-gray-500">
            <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
            Loading voice settings
          </div>
        ) : error ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            {error}
          </div>
        ) : data ? (
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_260px]">
            <label className="block">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">Voice</span>
              <select
                value={selectedVoiceId}
                onChange={(e) => setSelectedVoiceId(e.target.value)}
                className="h-9 w-full rounded-md border border-gray-200 bg-white px-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-900/10"
              >
                <option value="">Select voice</option>
                {data.voices.map((voice) => (
                  <option key={voice.voice_id} value={voice.voice_id}>
                    {voice.voice_name ?? voice.voice_id} {voice.accent ? `(${voice.accent})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Active agent</p>
              <p className="mt-1 text-sm font-semibold text-gray-950">{data.agentName ?? "Retell custom LLM agent"}</p>
              <p className="mt-1 text-xs text-gray-500">
                {currentVoice?.voice_name ?? data.currentVoiceId ?? "No voice selected"}
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
