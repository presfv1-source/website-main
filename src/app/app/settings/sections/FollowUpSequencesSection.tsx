"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Pencil, Trash2, Check, Zap } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";

interface SequenceStep {
  delayMinutes: number;
  messageTemplate: string;
}

interface FollowUpSequence {
  id: string;
  name: string;
  steps: SequenceStep[];
  isActive: boolean;
}

function delayLabel(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / 1440)}d`;
}

export function FollowUpSequencesSection() {
  const [sequences, setSequences] = useState<FollowUpSequence[]>([]);
  const [loading, setLoading] = useState(true);
  const [addingNew, setAddingNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSteps, setNewSteps] = useState<SequenceStep[]>([{ delayMinutes: 1440, messageTemplate: "" }]);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editSteps, setEditSteps] = useState<SequenceStep[]>([]);

  useEffect(() => {
    fetch("/api/v2/sequences", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => { if (d.data) setSequences(d.data); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  function updateStep(steps: SequenceStep[], index: number, field: keyof SequenceStep, value: string | number): SequenceStep[] {
    return steps.map((s, i) => i === index ? { ...s, [field]: value } : s);
  }

  function removeStep(steps: SequenceStep[], index: number): SequenceStep[] {
    return steps.filter((_, i) => i !== index);
  }

  function addStep(steps: SequenceStep[]): SequenceStep[] {
    const lastDelay = steps.length > 0 ? steps[steps.length - 1].delayMinutes : 0;
    return [...steps, { delayMinutes: lastDelay + 1440, messageTemplate: "" }];
  }

  async function handleCreate() {
    if (!newName.trim()) { toast.error("Name is required"); return; }
    if (newSteps.length === 0 || newSteps.some(s => !s.messageTemplate.trim())) { toast.error("All steps need a message"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/v2/sequences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: newName.trim(), steps: newSteps }),
      });
      const d = await res.json();
      if (d.success) {
        setSequences((s) => [...s, d.data]);
        setNewName(""); setNewSteps([{ delayMinutes: 1440, messageTemplate: "" }]); setAddingNew(false);
        toast.success("Sequence created");
      } else {
        toast.error(d.error ?? "Failed to create");
      }
    } catch { toast.error("Failed to create"); }
    finally { setSaving(false); }
  }

  async function handleUpdate(id: string) {
    if (!editName.trim()) { toast.error("Name is required"); return; }
    if (editSteps.length === 0 || editSteps.some(s => !s.messageTemplate.trim())) { toast.error("All steps need a message"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/v2/sequences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id, name: editName.trim(), steps: editSteps }),
      });
      const d = await res.json();
      if (d.success) {
        setSequences((s) => s.map((seq) => seq.id === id ? d.data : seq));
        setEditingId(null);
        toast.success("Sequence updated");
      } else {
        toast.error(d.error ?? "Failed to update");
      }
    } catch { toast.error("Failed to update"); }
    finally { setSaving(false); }
  }

  async function handleToggle(id: string, isActive: boolean) {
    try {
      const res = await fetch("/api/v2/sequences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id, isActive }),
      });
      const d = await res.json();
      if (d.success) {
        setSequences((s) => s.map((seq) => seq.id === id ? { ...seq, isActive } : seq));
        toast.success(isActive ? "Sequence enabled" : "Sequence paused");
      }
    } catch { toast.error("Failed to update"); }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/v2/sequences?id=${id}`, { method: "DELETE", credentials: "include" });
      const d = await res.json();
      if (d.success) {
        setSequences((s) => s.filter((seq) => seq.id !== id));
        toast.success("Sequence deleted");
      }
    } catch { toast.error("Failed to delete"); }
  }

  function renderStepBuilder(steps: SequenceStep[], setSteps: (s: SequenceStep[]) => void) {
    return (
      <div className="space-y-3">
        {steps.map((step, i) => (
          <div key={i} className="flex gap-3 items-start">
            <div className="shrink-0 mt-2">
              <div className={cn(
                "w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold border-2",
                i === 0 ? "bg-blue-500 border-blue-500 text-white" : "bg-white border-[#ddd] text-[#555]"
              )}>
                {i + 1}
              </div>
            </div>
            <div className="flex-1 rounded-lg border border-[#eee] bg-white p-3 space-y-2">
              <div className="flex items-center gap-2">
                <Select value={String(step.delayMinutes)} onValueChange={(v) => setSteps(updateStep(steps, i, "delayMinutes", Number(v)))}>
                  <SelectTrigger className="w-[100px] text-xs h-8 rounded-lg"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="60">1 hour</SelectItem>
                    <SelectItem value="360">6 hours</SelectItem>
                    <SelectItem value="720">12 hours</SelectItem>
                    <SelectItem value="1440">1 day</SelectItem>
                    <SelectItem value="2880">2 days</SelectItem>
                    <SelectItem value="4320">3 days</SelectItem>
                    <SelectItem value="10080">7 days</SelectItem>
                    <SelectItem value="20160">14 days</SelectItem>
                    <SelectItem value="43200">30 days</SelectItem>
                  </SelectContent>
                </Select>
                <span className="text-[11px] text-[#bbb]">after previous</span>
                <div className="flex-1" />
                {steps.length > 1 && (
                  <Button variant="ghost" size="sm" className="h-11 w-11 sm:h-7 sm:w-7 p-0 text-[#ccc] hover:text-red-500" onClick={() => setSteps(removeStep(steps, i))}>
                    <Trash2 className="h-3 w-3" />
                  </Button>
                )}
              </div>
              <Textarea value={step.messageTemplate} onChange={(e) => setSteps(updateStep(steps, i, "messageTemplate", e.target.value))} className="text-xs rounded-lg" rows={2} placeholder="Hi {{leadName}}, just checking in..." />
            </div>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => setSteps(addStep(steps))} className="ml-10 gap-1 text-xs border-dashed h-8 rounded-lg">
          <Plus className="h-3 w-3" /> Add Step
        </Button>
      </div>
    );
  }

  return (
    <section id="sequences" className="scroll-mt-24">
      <div className="bg-white rounded-xl border border-[#e8e8e8] overflow-hidden">
        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-[#111] text-[15px]">Follow-Up Sequences</h3>
              <p className="text-xs text-[#999] mt-0.5">Automated texts sent to leads on a schedule when they go quiet</p>
            </div>
            {!addingNew && (
              <Button variant="outline" size="sm" onClick={() => setAddingNew(true)} className="gap-1.5 text-xs rounded-lg border-[#e2e2e2] h-8">
                <Plus className="h-3.5 w-3.5" /> Add
              </Button>
            )}
          </div>
          <div className="space-y-2.5">
            {loading && (
              <div className="flex items-center gap-2 py-6 justify-center">
                <div className="w-4 h-4 border-2 border-[#ccc] border-t-[#333] rounded-full animate-spin" />
              </div>
            )}

            <AnimatePresence>
              {addingNew && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                  <div className="rounded-lg border border-dashed border-[#d0d0d0] p-4 space-y-4 bg-[#fafafa]">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium">Sequence name</Label>
                      <Input placeholder="e.g. New Lead Follow-Up" value={newName} onChange={(e) => setNewName(e.target.value)} className="bg-white h-9 text-sm rounded-lg" />
                    </div>
                    {renderStepBuilder(newSteps, setNewSteps)}
                    <div className="flex gap-2">
                      <Button onClick={handleCreate} disabled={saving} size="sm" className="bg-[#111] text-white gap-1.5 rounded-lg h-8 text-xs">
                        <Check className="h-3 w-3" /> {saving ? "Saving..." : "Create"}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => { setAddingNew(false); setNewName(""); setNewSteps([{ delayMinutes: 1440, messageTemplate: "" }]); }} className="text-[#888] h-8 text-xs rounded-lg">Cancel</Button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {sequences.map((seq) => (
              <div key={seq.id} className="group rounded-lg border border-[#eee] bg-white p-3.5 hover:border-[#ddd][0.1] transition-colors">
                {editingId === seq.id ? (
                  <div className="space-y-4">
                    <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="h-9 text-sm rounded-lg" />
                    {renderStepBuilder(editSteps, setEditSteps)}
                    <div className="flex gap-2">
                      <Button onClick={() => handleUpdate(seq.id)} disabled={saving} size="sm" className="bg-[#111] text-white h-8 text-xs rounded-lg">{saving ? "Saving..." : "Save"}</Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditingId(null)} className="text-[#888] h-8 text-xs rounded-lg">Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={cn("text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded", seq.isActive ? "bg-emerald-50 text-emerald-600" : "bg-gray-100 text-[#999]")}>
                          {seq.isActive ? "Active" : "Paused"}
                        </span>
                        <p className="font-medium text-[13px] text-[#111]">{seq.name}</p>
                      </div>
                      <div className="flex items-center gap-1.5 ml-1">
                        {(seq.steps as SequenceStep[]).map((step, i) => (
                          <div key={i} className="flex items-center gap-1">
                            {i > 0 && <div className="w-3 h-px bg-[#e0e0e0]" />}
                            <span className="text-[11px] px-2 py-0.5 rounded bg-[#f5f5f5] text-[#888] font-medium">
                              {delayLabel(step.delayMinutes)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Switch checked={seq.isActive} onCheckedChange={(checked) => handleToggle(seq.id, checked)} />
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Button variant="ghost" size="sm" className="h-11 w-11 sm:h-7 sm:w-7 p-0 text-[#bbb] hover:text-[#666]" onClick={() => { setEditingId(seq.id); setEditName(seq.name); setEditSteps([...(seq.steps as SequenceStep[])]); }}>
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button variant="ghost" size="sm" className="h-11 w-11 sm:h-7 sm:w-7 p-0 text-[#bbb] hover:text-red-500" onClick={() => handleDelete(seq.id)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {!loading && sequences.length === 0 && !addingNew && (
              <div className="text-center py-8">
                <Zap className="h-8 w-8 text-[#ddd] mx-auto mb-2" />
                <p className="text-sm text-[#888]">No follow-up sequences</p>
                <p className="text-xs text-[#bbb] mt-1">Automatically follow up with leads who go quiet</p>
                <Button variant="outline" size="sm" onClick={() => setAddingNew(true)} className="mt-3 gap-1.5 text-xs rounded-lg h-8">
                  <Plus className="h-3 w-3" /> Create Sequence
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
