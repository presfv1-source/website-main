"use client";

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { BookOpen, Plus, ChevronLeft, Trash2, Sparkles } from "lucide-react";
import type { Playbook } from "@/lib/types";

interface PlaybooksSectionProps {
  brokerageId: string;
}

const TONE_OPTIONS = [
  { value: "direct", label: "Direct", desc: "Efficient, to-the-point" },
  { value: "conversational", label: "Conversational", desc: "Warm, natural flow" },
  { value: "concierge", label: "Concierge", desc: "Premium, attentive" },
];

const URGENCY_OPTIONS = [
  { value: "low", label: "Low", desc: "Browsing leads, no rush" },
  { value: "medium", label: "Medium", desc: "Standard engagement" },
  { value: "high", label: "High", desc: "Strong intent, move fast" },
  { value: "critical", label: "Critical", desc: "Ready to act now" },
];

const CTA_OPTIONS = [
  { value: "soft", label: "Soft", desc: "Suggest rather than push" },
  { value: "balanced", label: "Balanced", desc: "Clear but not aggressive" },
  { value: "direct", label: "Direct", desc: "Clear about next steps" },
];

const FOCUS_FIELDS = [
  "intent", "location", "timeline", "budget", "financing",
  "property_address", "listing_timeline", "motivation", "price_expectation",
];

function BehaviorPreview({ playbook }: { playbook: Partial<Playbook> }) {
  const parts: string[] = [];

  if (playbook.tone) {
    const desc = TONE_OPTIONS.find(t => t.value === playbook.tone)?.desc ?? playbook.tone;
    parts.push(`Tone: ${desc}`);
  }
  if (playbook.urgency) {
    const desc = URGENCY_OPTIONS.find(u => u.value === playbook.urgency)?.desc ?? playbook.urgency;
    parts.push(`Urgency: ${desc}`);
  }
  if (playbook.ctaStyle) {
    const desc = CTA_OPTIONS.find(c => c.value === playbook.ctaStyle)?.desc ?? playbook.ctaStyle;
    parts.push(`CTA: ${desc}`);
  }
  if (playbook.handoffThreshold) {
    parts.push(`Handoff at score ${playbook.handoffThreshold}+`);
  }
  if (playbook.maxFollowUps) {
    parts.push(`Up to ${playbook.maxFollowUps} follow-ups`);
  }

  if (parts.length === 0) return null;

  return (
    <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3 mt-4">
      <p className="text-[11px] font-semibold text-blue-600 mb-1.5 flex items-center gap-1">
        <Sparkles className="h-3 w-3" />
        AI Behavior Preview
      </p>
      <ul className="space-y-0.5">
        {parts.map((p, i) => (
          <li key={i} className="text-[11px] text-blue-700">{p}</li>
        ))}
      </ul>
    </div>
  );
}

export function PlaybooksSection({ brokerageId }: PlaybooksSectionProps) {
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Playbook | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);

  const [formData, setFormData] = useState({
    displayName: "",
    sourceMatch: "",
    leadTypeMatch: "",
    tone: "conversational",
    urgency: "medium" as "low" | "medium" | "high" | "critical",
    maxFollowUps: 4,
    qualificationFocus: [] as string[],
    ctaStyle: "balanced" as "soft" | "balanced" | "direct",
    handoffThreshold: 60,
    isActive: true,
  });

  const fetchPlaybooks = useCallback(async () => {
    try {
      const res = await fetch("/api/v2/playbooks", { credentials: "include" });
      const data = await res.json();
      if (data.success) {
        setPlaybooks(data.data.map((p: any) => ({
          ...p,
          qualificationFocus: Array.isArray(p.qualificationFocus) ? p.qualificationFocus : [],
        })));
      }
    } catch {
      toast.error("Failed to load playbooks");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchPlaybooks(); }, [fetchPlaybooks]);

  function openEditor(pb?: Playbook) {
    if (pb) {
      setEditing(pb);
      setCreating(false);
      setFormData({
        displayName: pb.displayName,
        sourceMatch: pb.sourceMatch,
        leadTypeMatch: pb.leadTypeMatch ?? "",
        tone: pb.tone,
        urgency: pb.urgency,
        maxFollowUps: pb.maxFollowUps,
        qualificationFocus: pb.qualificationFocus ?? [],
        ctaStyle: pb.ctaStyle,
        handoffThreshold: pb.handoffThreshold,
        isActive: pb.isActive ?? true,
      });
    } else {
      setEditing(null);
      setCreating(true);
      setFormData({
        displayName: "",
        sourceMatch: "",
        leadTypeMatch: "",
        tone: "conversational",
        urgency: "medium",
        maxFollowUps: 4,
        qualificationFocus: [],
        ctaStyle: "balanced",
        handoffThreshold: 60,
        isActive: true,
      });
    }
  }

  function closeEditor() {
    setEditing(null);
    setCreating(false);
  }

  async function handleSave() {
    if (!formData.displayName || !formData.sourceMatch) {
      toast.error("Name and source match are required");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...formData,
        leadTypeMatch: formData.leadTypeMatch || null,
      };

      let res: Response;
      if (editing) {
        res = await fetch(`/api/v2/playbooks/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        });
      } else {
        res = await fetch("/api/v2/playbooks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        });
      }

      const data = await res.json();
      if (data.success) {
        toast.success(editing ? "Playbook updated" : "Playbook created");
        closeEditor();
        fetchPlaybooks();
      } else {
        toast.error(data.error ?? "Failed to save");
      }
    } catch {
      toast.error("Failed to save");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/v2/playbooks/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Playbook deleted");
        closeEditor();
        fetchPlaybooks();
      } else {
        toast.error(data.error ?? "Failed to delete");
      }
    } catch {
      toast.error("Failed to delete");
    }
  }

  async function handleToggleActive(pb: Playbook) {
    try {
      const res = await fetch(`/api/v2/playbooks/${pb.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ isActive: !pb.isActive }),
      });
      const data = await res.json();
      if (data.success) {
        fetchPlaybooks();
      }
    } catch {
      toast.error("Failed to update");
    }
  }

  async function seedDefaults() {
    try {
      const res = await fetch("/api/v2/playbooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "seed_defaults" }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Default playbooks created");
        fetchPlaybooks();
      }
    } catch {
      toast.error("Failed to seed defaults");
    }
  }

  function toggleFocusField(field: string) {
    setFormData(prev => ({
      ...prev,
      qualificationFocus: prev.qualificationFocus.includes(field)
        ? prev.qualificationFocus.filter(f => f !== field)
        : [...prev.qualificationFocus, field],
    }));
  }

  if (editing || creating) {
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-2">
          <button
            onClick={closeEditor}
            className="text-[#888] hover:text-[#111] transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <h3 className="text-sm font-semibold text-[#111]">
            {editing ? "Edit Playbook" : "New Playbook"}
          </h3>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label className="text-xs font-medium text-[#555]">Display Name</Label>
              <Input
                value={formData.displayName}
                onChange={e => setFormData(p => ({ ...p, displayName: e.target.value }))}
                placeholder="e.g. Zillow Leads"
                className="mt-1 h-9 text-sm"
              />
            </div>
            <div>
              <Label className="text-xs font-medium text-[#555]">Source Match</Label>
              <Input
                value={formData.sourceMatch}
                onChange={e => setFormData(p => ({ ...p, sourceMatch: e.target.value }))}
                placeholder="e.g. zillow, facebook, * for any"
                className="mt-1 h-9 text-sm"
              />
              <p className="text-[10px] text-[#999] mt-1">Use * or &quot;default&quot; to match all sources</p>
            </div>
          </div>

          <div>
            <Label className="text-xs font-medium text-[#555]">Lead Type Match (optional)</Label>
            <Input
              value={formData.leadTypeMatch}
              onChange={e => setFormData(p => ({ ...p, leadTypeMatch: e.target.value }))}
              placeholder="e.g. seller, buyer, renter"
              className="mt-1 h-9 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label className="text-xs font-medium text-[#555]">Tone</Label>
              <Select value={formData.tone} onValueChange={v => setFormData(p => ({ ...p, tone: v }))}>
                <SelectTrigger className="mt-1 h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TONE_OPTIONS.map(t => (
                    <SelectItem key={t.value} value={t.value}>
                      <span>{t.label}</span>
                      <span className="text-[10px] text-[#999] ml-1.5">{t.desc}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-medium text-[#555]">Urgency</Label>
              <Select value={formData.urgency} onValueChange={(v: any) => setFormData(p => ({ ...p, urgency: v }))}>
                <SelectTrigger className="mt-1 h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {URGENCY_OPTIONS.map(u => (
                    <SelectItem key={u.value} value={u.value}>
                      <span>{u.label}</span>
                      <span className="text-[10px] text-[#999] ml-1.5">{u.desc}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-medium text-[#555]">CTA Style</Label>
              <Select value={formData.ctaStyle} onValueChange={(v: any) => setFormData(p => ({ ...p, ctaStyle: v }))}>
                <SelectTrigger className="mt-1 h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CTA_OPTIONS.map(c => (
                    <SelectItem key={c.value} value={c.value}>
                      <span>{c.label}</span>
                      <span className="text-[10px] text-[#999] ml-1.5">{c.desc}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label className="text-xs font-medium text-[#555]">Max Follow-ups</Label>
              <Input
                type="number"
                min={0}
                max={20}
                value={formData.maxFollowUps}
                onChange={e => setFormData(p => ({ ...p, maxFollowUps: parseInt(e.target.value) || 4 }))}
                className="mt-1 h-9 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs font-medium text-[#555]">Handoff Score Threshold</Label>
              <Input
                type="number"
                min={0}
                max={100}
                value={formData.handoffThreshold}
                onChange={e => setFormData(p => ({ ...p, handoffThreshold: parseInt(e.target.value) || 60 }))}
                className="mt-1 h-9 text-sm"
              />
              <p className="text-[10px] text-[#999] mt-1">Lead qualifies when score reaches this threshold</p>
            </div>
          </div>

          <div>
            <Label className="text-xs font-medium text-[#555] mb-2 block">Qualification Focus</Label>
            <p className="text-[10px] text-[#999] mb-2">Select fields the AI should prioritize asking about first</p>
            <div className="flex flex-wrap gap-1.5">
              {FOCUS_FIELDS.map(field => (
                <button
                  key={field}
                  type="button"
                  onClick={() => toggleFocusField(field)}
                  className={cn(
                    "px-2.5 py-1 text-xs font-medium rounded-md border transition-colors",
                    formData.qualificationFocus.includes(field)
                      ? "border-blue-300 bg-blue-50 text-blue-700"
                      : "border-[#e0e0e0] bg-white text-[#888] hover:text-[#555] hover:border-[#ccc]"
                  )}
                >
                  {field.replace(/_/g, " ")}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-[#eee] p-3">
            <div>
              <Label className="text-xs font-medium text-[#555]">Active</Label>
              <p className="text-[10px] text-[#999]">Enable this playbook for lead matching</p>
            </div>
            <Switch
              checked={formData.isActive}
              onCheckedChange={v => setFormData(p => ({ ...p, isActive: v }))}
            />
          </div>

          <BehaviorPreview playbook={formData} />

          <div className="flex items-center gap-2 pt-2">
            <Button onClick={handleSave} disabled={saving} size="sm" className="text-xs">
              {saving ? "Saving..." : editing ? "Save Changes" : "Create Playbook"}
            </Button>
            <Button onClick={closeEditor} variant="outline" size="sm" className="text-xs">
              Cancel
            </Button>
            {editing && (
              <Button
                onClick={() => handleDelete(editing.id)}
                variant="ghost"
                size="sm"
                className="text-xs text-red-500 hover:text-red-700 ml-auto"
              >
                <Trash2 className="h-3 w-3 mr-1" />
                Delete
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[#111]">AI Playbooks</h3>
          <p className="text-[11px] text-[#888] mt-0.5">
            Configure AI behavior per lead source. Each playbook controls tone, urgency, follow-up cadence, and more.
          </p>
        </div>
        <Button onClick={() => openEditor()} size="sm" variant="outline" className="text-xs">
          <Plus className="h-3 w-3 mr-1" />
          New
        </Button>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3].map(i => (
            <div key={i} className="rounded-lg border border-[#eee] p-3.5 animate-pulse">
              <div className="h-4 bg-gray-100 rounded w-1/3 mb-2" />
              <div className="h-3 bg-gray-100 rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : playbooks.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#ddd] p-8 text-center">
          <BookOpen className="h-8 w-8 text-[#ccc] mx-auto mb-3" />
          <p className="text-sm font-medium text-[#555] mb-1">No playbooks yet</p>
          <p className="text-[11px] text-[#999] mb-4">
            Create custom playbooks or start with our recommended defaults for common lead sources.
          </p>
          <Button onClick={seedDefaults} size="sm" className="text-xs">
            <Sparkles className="h-3 w-3 mr-1" />
            Load Default Playbooks
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {playbooks.map(pb => (
            <div
              key={pb.id}
              className={cn(
                "rounded-lg border p-3.5 transition-all cursor-pointer hover:border-[#ccc]",
                pb.isActive ? "border-[#e0e0e0] bg-white" : "border-[#eee] bg-gray-50/50 opacity-70"
              )}
              onClick={() => openEditor(pb)}
            >
              <div className="flex items-center justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[13px] font-medium text-[#111] truncate">{pb.displayName}</p>
                    {pb.isDefault && (
                      <span className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-gray-100 text-[#888] uppercase">
                        Default
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="text-[11px] text-[#999]">
                      Source: <span className="text-[#666]">{pb.sourceMatch}</span>
                    </span>
                    {pb.leadTypeMatch && (
                      <span className="text-[11px] text-[#999]">
                        Type: <span className="text-[#666]">{pb.leadTypeMatch}</span>
                      </span>
                    )}
                    <span className="text-[11px] text-[#999]">
                      Tone: <span className="text-[#666]">{pb.tone}</span>
                    </span>
                    <span className="text-[11px] text-[#999]">
                      Urgency: <span className="text-[#666]">{pb.urgency}</span>
                    </span>
                  </div>
                </div>
                <Switch
                  checked={pb.isActive}
                  onCheckedChange={(e) => {
                    e.valueOf();
                    handleToggleActive(pb);
                  }}
                  onClick={e => e.stopPropagation()}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
