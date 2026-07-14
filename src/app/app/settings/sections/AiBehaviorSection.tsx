"use client";

import { useEffect, useRef, useState } from "react";
import { Label } from "@/components/ui/label";
import { Check, ClipboardList, Loader2, Mic, Pause, Play, Target } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";

const QUALITY_TIERS = [
  { key: "direct", label: "Direct", desc: "Gets to the point. Qualifies efficiently in as few messages as possible. Best for leads who respond with short answers and want to move fast.", recommended: false, models: { openai: "gpt-4o-mini", anthropic: "claude-3-5-haiku-20241022" } },
  { key: "conversational", label: "Conversational", desc: "Friendly and natural — feels like texting a knowledgeable friend. Builds light rapport without wasting time. Best for the majority of leads.", recommended: true, models: { openai: "gpt-4o", anthropic: "claude-3-5-sonnet-20241022" } },
  { key: "concierge", label: "Concierge", desc: "Premium, warm, high-touch. Makes leads feel personally taken care of. Thoughtful responses that build real rapport. Best for luxury and high-budget leads.", recommended: false, models: { openai: "gpt-4-turbo", anthropic: "claude-3-opus-20240229" } },
];

const DEMO_CONVERSATIONS = {
  direct: [
    { from: "assistant", text: "hi Sarah, thanks for reaching out. i'm with Hometown Realty — are you looking to buy or sell?" },
    { from: "lead", text: "Buy" },
    { from: "assistant", text: "what area are you looking in?" },
    { from: "lead", text: "Cedar Park" },
    { from: "assistant", text: "when are you hoping to move?" },
    { from: "lead", text: "Pretty soon, next couple months" },
    { from: "assistant", text: "what's your rough budget?" },
    { from: "lead", text: "Around 500k" },
    { from: "assistant", text: "have you talked to a lender yet, or paying cash?" },
  ],
  conversational: [
    { from: "assistant", text: "hey Sarah, thanks for reaching out to Hometown Realty. i help match people with the right agent on our team — are you looking to buy or sell?" },
    { from: "lead", text: "Looking to buy, saw a listing on Zillow" },
    { from: "assistant", text: "got it — what area are you focused on?" },
    { from: "lead", text: "Cedar Park area, we need good schools" },
    { from: "assistant", text: "that's a great area for families. how soon are you looking to make a move?" },
    { from: "lead", text: "Hoping to be in by summer" },
    { from: "assistant", text: "makes sense. what budget range are you working with? even a ballpark helps." },
    { from: "lead", text: "Around $450k" },
    { from: "assistant", text: "sounds good — have you had a chance to talk with a lender yet, or is that still on the to-do list?" },
  ],
  concierge: [
    { from: "assistant", text: "hi Sarah, thanks for getting in touch with Hometown Realty. i'm on the team here and i help match people with the right agent — do you mind if i ask a couple quick questions so i can find you the best fit?" },
    { from: "lead", text: "Sure! I'm looking to buy, saw a 3-bed in Cedar Park on Zillow" },
    { from: "assistant", text: "cedar park is a fantastic choice — leander ISD is one of the highest-rated districts in the area, especially for families. are you focused on cedar park specifically, or open to nearby spots like leander or round rock?" },
    { from: "lead", text: "Mostly Cedar Park, we need good schools for the kids" },
    { from: "assistant", text: "you're looking in the right place. how soon are you hoping to make a move? some of our clients want to be in before the school year starts, others are a few months out." },
    { from: "lead", text: "Before summer ideally" },
    { from: "assistant", text: "that's a great timeline to work with. what budget range feels comfortable? even a rough number helps me make sure i'm pointing you toward the right neighborhoods." },
    { from: "lead", text: "Probably around $450k" },
    { from: "assistant", text: "that opens up some great options in cedar park. have you had a chance to connect with a lender yet, or would an intro be helpful?" },
  ],
};

function getQualityTier(model: string): string {
  for (const tier of QUALITY_TIERS) {
    if (Object.values(tier.models).includes(model)) return tier.key;
  }
  return "direct";
}

interface AiBehaviorSectionProps {
  brokerage: {
    aiProvider?: string;
    aiModel?: string;
    conversationStyle?: string;
    qualificationPrompt?: string | null;
    specialties?: string | null;
    cta?: string | null;
  };
}

export function AiBehaviorSection({ brokerage }: AiBehaviorSectionProps) {
  const aiProvider = brokerage.aiProvider ?? "openai";
  const aiModel = brokerage.aiModel ?? "gpt-4o";
  const [qualityTier, setQualityTier] = useState((brokerage as any).conversationStyle ?? getQualityTier(aiModel));

  async function handleQualityTierChange(tier: string) {
    setQualityTier(tier);
    const t = QUALITY_TIERS.find((q) => q.key === tier);
    if (t) {
      const model = t.models[aiProvider as keyof typeof t.models] ?? t.models.openai;
      try {
        const res = await fetch("/api/v2/brokerage", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ aiProvider, aiModel: model, conversationStyle: tier }),
        });
        const data = await res.json();
        if (data.success) toast.success("Saved");
        else toast.error(data.error ?? "Failed to save");
      } catch { toast.error("Failed to save"); }
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-[15px] font-semibold text-[#111]">Assistant Settings</h3>
        <p className="text-xs text-[#999] mt-1">Choose how your assistant handles conversations with leads. The preview shows how each style sounds.</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="space-y-3">
          <Label className="text-xs font-medium text-[#555]">Conversation style</Label>
          <div className="grid gap-3">
            {QUALITY_TIERS.map((tier) => {
              const isRec = "recommended" in tier && tier.recommended;
              return (
                <div key={tier.key} className={cn("relative", isRec && "pt-3")}>
                  {isRec && (
                    <div className="absolute -top-0 left-4 z-10 px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-semibold tracking-wide uppercase shadow-sm">Recommended</div>
                  )}
                  <button
                    type="button"
                    onClick={() => handleQualityTierChange(tier.key)}
                    className={cn(
                      "w-full text-left rounded-xl border-2 p-4 transition-all duration-150",
                      isRec && qualityTier !== tier.key && "ring-1 ring-blue-200",
                      qualityTier === tier.key
                        ? "border-blue-500 bg-blue-50/50"
                        : isRec
                          ? "border-blue-300 hover:border-blue-400 bg-blue-50/20"
                          : "border-[#eee] hover:border-[#ddd]"
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className={cn("text-sm font-semibold", qualityTier === tier.key ? "text-blue-600" : "text-[#111]")}>{tier.label}</span>
                        </div>
                        <p className="text-[12px] text-[#666] mt-1 leading-relaxed">{tier.desc}</p>
                      </div>
                      <div className={cn(
                        "w-5 h-5 rounded-full border-2 shrink-0 mt-0.5 flex items-center justify-center transition-colors",
                        qualityTier === tier.key
                          ? "border-blue-500 bg-blue-500"
                          : "border-[#ccc]"
                      )}>
                        {qualityTier === tier.key && <Check className="h-3 w-3 text-white" />}
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <Label className="text-xs font-medium text-[#555] mb-3 block">Preview</Label>
          <div className="rounded-xl border border-[#eee] overflow-hidden">
            <div className="bg-[#f8f8f8] px-4 py-2.5 border-b border-[#eee] flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="text-[11px] font-medium text-[#888]">Demo conversation &middot; {QUALITY_TIERS.find(t => t.key === qualityTier)?.label ?? "Direct"} mode</span>
            </div>
            <div className="p-4 space-y-3 bg-white min-h-[280px]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={qualityTier}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-3"
                >
                  {DEMO_CONVERSATIONS[qualityTier as keyof typeof DEMO_CONVERSATIONS]?.map((msg, i) => (
                    <div key={i} className={cn("flex", msg.from === "lead" ? "justify-start" : "justify-end")}>
                      <div className={cn(
                        "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed",
                        msg.from === "lead"
                          ? "bg-[#f0f0f0] text-[#333] rounded-bl-md"
                          : "bg-[#111] text-white rounded-br-md"
                      )}>
                        {msg.text}
                      </div>
                    </div>
                  ))}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 border-t border-[#eee] pt-6">
        <VoicePicker />
      </div>

      <div className="mt-6 border-t border-[#eee] pt-6">
        <QualificationPlaybook
          qualificationPrompt={brokerage.qualificationPrompt ?? ""}
          specialties={brokerage.specialties ?? ""}
          cta={brokerage.cta ?? ""}
        />
      </div>
    </div>
  );
}

function QualificationPlaybook({
  qualificationPrompt,
  specialties,
  cta,
}: {
  qualificationPrompt: string;
  specialties: string;
  cta: string;
}) {
  const [notes, setNotes] = useState(qualificationPrompt);
  const [saving, setSaving] = useState(false);

  async function saveNotes() {
    setSaving(true);
    try {
      const res = await fetch("/api/v2/brokerage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ qualificationPrompt: notes.trim() }),
      });
      const data = await res.json();
      if (data.success) toast.success("Qualification playbook saved");
      else toast.error(data.error ?? "Failed to save");
    } catch {
      toast.error("Failed to save");
    } finally {
      setSaving(false);
    }
  }

  const questions = [
    { label: "Intent", text: "Buying, selling, or both?" },
    { label: "Area", text: "Preferred market, neighborhood, or property type" },
    { label: "Timing", text: "Move timeline and urgency" },
    { label: "Budget", text: "Budget, price range, or target sale price" },
    { label: "Financing", text: "Cash, lender status, or pre-approval" },
    { label: "Next step", text: cta || "Book a committed callback or showing" },
  ];

  return (
    <div>
      <div className="mb-4">
        <h4 className="text-sm font-semibold text-[#111] flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-[#666]" />
          Qualification playbook
        </h4>
        <p className="text-xs text-[#999] mt-0.5">
          The assistant uses this path to qualify leads and move them to a real next step.
        </p>
      </div>

      <div className="rounded-xl border border-[#eee] bg-[#fafafa] p-4">
        <div className="grid gap-2 sm:grid-cols-2">
          {questions.map((q, i) => (
            <div key={q.label} className="rounded-lg border border-[#e8e8e8] bg-white px-3 py-3">
              <div className="mb-1 flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-50 text-[11px] font-bold text-blue-700">
                  {i + 1}
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#888]">{q.label}</span>
              </div>
              <p className="text-xs font-medium leading-relaxed text-[#333]">{q.text}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2.5">
          <div className="flex items-start gap-2">
            <Target className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <p className="text-xs leading-relaxed text-blue-950">
              Context in use: {specialties ? specialties : "general residential real estate"}
              {cta ? `; preferred next step: ${cta}` : "; preferred next step: committed callback or showing"}.
            </p>
          </div>
        </div>

        <div className="mt-4">
          <Label htmlFor="qualification-notes" className="mb-1 block text-xs font-medium text-[#555]">
            Extra instructions
          </Label>
          <textarea
            id="qualification-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Example: Always ask whether they are already working with an agent. For sellers, ask timing and expected price before offering a valuation."
            className="min-h-24 w-full resize-y rounded-lg border border-[#e8e8e8] bg-white px-3 py-2 text-sm leading-relaxed outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
          />
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={saveNotes}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[#111] px-3.5 py-2 text-sm font-medium text-white transition hover:bg-[#222] disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? "Saving..." : "Save playbook"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface RetellVoice {
  voice_id: string;
  voice_name: string;
  gender: "male" | "female";
  provider: string;
  accent: string | null;
  age: string | null;
  preview_audio_url: string | null;
}

function parseApiError(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === "string") return err;
  if (typeof err === "object") {
    const e = err as { message?: unknown; code?: unknown };
    if (typeof e.message === "string") return e.message;
    if (typeof e.code === "string") return e.code;
  }
  return fallback;
}

function VoicePicker() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [voices, setVoices] = useState<RetellVoice[]>([]);
  const [currentVoiceId, setCurrentVoiceId] = useState<string | null>(null);
  const [agentName, setAgentName] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [genderFilter, setGenderFilter] = useState<"all" | "female" | "male">("all");
  const [savingVoiceId, setSavingVoiceId] = useState<string | null>(null);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/v2/retell/voice", { credentials: "include" });
        const data = await res.json();
        if (cancelled) return;
        if (!data.success) {
          setError(parseApiError(data.error, "Failed to load voices"));
        } else {
          setVoices(data.data.voices);
          setCurrentVoiceId(data.data.currentVoiceId);
          setAgentName(data.data.agentName);
          setCanEdit(!!data.data.canEdit);
        }
      } catch {
        if (!cancelled) setError("Failed to load voices");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  function togglePreview(voice: RetellVoice) {
    if (!voice.preview_audio_url) return;
    if (playingVoiceId === voice.voice_id) {
      audioRef.current?.pause();
      audioRef.current = null;
      setPlayingVoiceId(null);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(voice.preview_audio_url);
    audioRef.current = audio;
    const isStale = () => audioRef.current !== audio;
    audio.onended = () => {
      if (isStale()) return;
      setPlayingVoiceId(null);
    };
    audio.onerror = () => {
      if (isStale()) return;
      setPlayingVoiceId(null);
      toast.error("Couldn't play preview");
    };
    audio.play().catch(() => {
      if (isStale()) return;
      setPlayingVoiceId(null);
      toast.error("Couldn't play preview");
    });
    setPlayingVoiceId(voice.voice_id);
  }

  async function selectVoice(voice: RetellVoice) {
    if (!canEdit || voice.voice_id === currentVoiceId || savingVoiceId) return;
    setSavingVoiceId(voice.voice_id);
    try {
      const res = await fetch("/api/v2/retell/voice", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ voice_id: voice.voice_id }),
      });
      const data = await res.json();
      if (data.success) {
        setCurrentVoiceId(data.data.currentVoiceId);
        toast.success(
          data.data.unchanged
            ? `Voice already set to ${voice.voice_name}`
            : `Voice updated to ${voice.voice_name}`
        );
      } else {
        toast.error(parseApiError(data.error, "Failed to update voice"));
      }
    } catch {
      toast.error("Failed to update voice");
    } finally {
      setSavingVoiceId(null);
    }
  }

  const filtered = voices.filter((v) => genderFilter === "all" || v.gender === genderFilter);

  return (
    <div>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h4 className="text-sm font-semibold text-[#111] flex items-center gap-2">
            <Mic className="h-4 w-4 text-[#666]" />
            Voice
          </h4>
          <p className="text-xs text-[#999] mt-0.5">
            How your assistant sounds on inbound and outbound calls
            {agentName ? ` (agent: ${agentName})` : ""}
          </p>
        </div>
        {!loading && !error && (
          <div className="flex gap-1 rounded-lg border border-[#eee] p-0.5 shrink-0">
            {(["all", "female", "male"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGenderFilter(g)}
                className={cn(
                  "px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors capitalize",
                  genderFilter === g ? "bg-[#111] text-white" : "text-[#666] hover:text-[#111]"
                )}
              >
                {g}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-xs text-[#999] py-6">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading available voices…
        </div>
      )}

      {!loading && error && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
          {error}
        </div>
      )}

      {!loading && !error && !canEdit && (
        <div className="rounded-lg border border-[#eee] bg-[#fafafa] px-3 py-2.5 text-xs text-[#666] mb-3">
          Read-only — voice changes are managed by your platform administrator.
        </div>
      )}

      {!loading && !error && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-[420px] overflow-y-auto pr-1">
          {filtered.map((v) => {
            const isSelected = v.voice_id === currentVoiceId;
            const isSaving = savingVoiceId === v.voice_id;
            const isPlaying = playingVoiceId === v.voice_id;
            return (
              <div
                key={v.voice_id}
                className={cn(
                  "rounded-xl border-2 p-3 transition-all",
                  isSelected ? "border-blue-500 bg-blue-50/50" : "border-[#eee] hover:border-[#ddd]"
                )}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className={cn("text-sm font-semibold truncate", isSelected ? "text-blue-600" : "text-[#111]")}>
                        {v.voice_name}
                      </span>
                      {isSelected && <Check className="h-3.5 w-3.5 text-blue-600 shrink-0" />}
                    </div>
                    <div className="text-[10px] text-[#999] mt-0.5 capitalize truncate">
                      {v.gender}
                      {v.accent ? ` · ${v.accent}` : ""}
                      {v.age ? ` · ${v.age}` : ""}
                    </div>
                  </div>
                  {v.preview_audio_url && (
                    <button
                      type="button"
                      onClick={() => togglePreview(v)}
                      aria-label={isPlaying ? "Pause preview" : "Play preview"}
                      className="shrink-0 h-11 w-11 sm:h-7 sm:w-7 rounded-full border border-[#ddd] flex items-center justify-center hover:bg-[#f5f5f5] transition-colors"
                    >
                      {isPlaying ? <Pause className="h-3 w-3 text-[#555]" /> : <Play className="h-3 w-3 text-[#555] ml-0.5" />}
                    </button>
                  )}
                </div>
                {canEdit ? (
                  <button
                    type="button"
                    disabled={isSelected || isSaving}
                    onClick={() => selectVoice(v)}
                    className={cn(
                      "w-full text-[11px] font-medium rounded-md py-1.5 transition-colors",
                      isSelected
                        ? "bg-blue-100 text-blue-700 cursor-default"
                        : isSaving
                          ? "bg-[#f0f0f0] text-[#888]"
                          : "bg-[#111] text-white hover:bg-[#000]"
                    )}
                  >
                    {isSelected ? "Current voice" : isSaving ? "Saving…" : "Use this voice"}
                  </button>
                ) : (
                  <div
                    className={cn(
                      "w-full text-[11px] font-medium rounded-md py-1.5 text-center",
                      isSelected ? "bg-blue-100 text-blue-700" : "bg-[#f5f5f5] text-[#999]"
                    )}
                  >
                    {isSelected ? "Current voice" : "Preview only"}
                  </div>
                )}
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="col-span-full text-xs text-[#999] py-6 text-center">
              No voices match this filter.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
