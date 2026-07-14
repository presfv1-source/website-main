"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Pencil, Trash2, Check, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";

interface ReplyTemplate {
  id: string;
  label: string;
  body: string;
  sortOrder?: number;
}

export function ReplyTemplatesSection() {
  const [templates, setTemplates] = useState<ReplyTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editBody, setEditBody] = useState("");
  const [addingNew, setAddingNew] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newBody, setNewBody] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/v2/reply-templates", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => { if (d.data) setTemplates(d.data); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function handleCreate() {
    if (!newLabel.trim() || !newBody.trim()) { toast.error("Label and body are required"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/v2/reply-templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ label: newLabel.trim(), body: newBody.trim() }),
      });
      const d = await res.json();
      if (d.success) {
        setTemplates((t) => [...t, d.data]);
        setNewLabel(""); setNewBody(""); setAddingNew(false);
        toast.success("Template created");
      }
    } catch { toast.error("Failed to create"); }
    finally { setSaving(false); }
  }

  async function handleUpdate(id: string) {
    if (!editLabel.trim() || !editBody.trim()) { toast.error("Label and body are required"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/v2/reply-templates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id, label: editLabel.trim(), body: editBody.trim() }),
      });
      const d = await res.json();
      if (d.success) {
        setTemplates((t) => t.map((tmpl) => tmpl.id === id ? { ...tmpl, label: editLabel.trim(), body: editBody.trim() } : tmpl));
        setEditingId(null);
        toast.success("Template updated");
      }
    } catch { toast.error("Failed to update"); }
    finally { setSaving(false); }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch("/api/v2/reply-templates", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id }),
      });
      const d = await res.json();
      if (d.success) {
        setTemplates((t) => t.filter((tmpl) => tmpl.id !== id));
        toast.success("Template deleted");
      }
    } catch { toast.error("Failed to delete"); }
  }

  return (
    <section id="reply-templates" className="scroll-mt-24">
      <div className="bg-white rounded-xl border border-[#e8e8e8] overflow-hidden">
        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-[#111] text-[15px]">Quick Replies</h3>
              <p className="text-xs text-[#999] mt-0.5">Saved messages your agents can send with one click</p>
            </div>
            {!addingNew && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setAddingNew(true)}
                className="gap-1.5 text-xs rounded-lg border-[#e2e2e2] h-8"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </Button>
            )}
          </div>
          <div className="space-y-2.5">
            {loading && (
              <div className="flex items-center gap-2 py-6 justify-center">
                <div className="w-4 h-4 border-2 border-[#ccc] border-t-[#333] rounded-full animate-spin" />
                <p className="text-sm text-[#888]">Loading...</p>
              </div>
            )}

            <AnimatePresence>
              {addingNew && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="rounded-lg border border-dashed border-[#d0d0d0] p-4 space-y-3 bg-[#fafafa]">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium">Template name</Label>
                      <Input placeholder="e.g. Ask about timeline" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} className="bg-white h-9 text-sm rounded-lg" />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium">Message</Label>
                      <Textarea placeholder="Type the message content..." value={newBody} onChange={(e) => setNewBody(e.target.value)} rows={3} className="bg-white text-sm rounded-lg" />
                    </div>
                    <div className="flex gap-2">
                      <Button onClick={handleCreate} disabled={saving} size="sm" className="bg-[#111] text-white gap-1.5 rounded-lg h-8 text-xs">
                        <Check className="h-3 w-3" /> {saving ? "Saving..." : "Save"}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => { setAddingNew(false); setNewLabel(""); setNewBody(""); }} className="text-[#888] h-8 text-xs rounded-lg">
                        Cancel
                      </Button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {templates.map((tmpl) => (
              <div
                key={tmpl.id}
                className="group rounded-lg border border-[#eee] bg-white p-3.5 hover:border-[#ddd][0.1] transition-colors"
              >
                {editingId === tmpl.id ? (
                  <div className="space-y-3">
                    <Input value={editLabel} onChange={(e) => setEditLabel(e.target.value)} className="h-9 text-sm rounded-lg" />
                    <Textarea value={editBody} onChange={(e) => setEditBody(e.target.value)} rows={3} className="text-sm rounded-lg" />
                    <div className="flex gap-2">
                      <Button onClick={() => handleUpdate(tmpl.id)} disabled={saving} size="sm" className="bg-[#111] text-white h-8 text-xs rounded-lg">
                        {saving ? "Saving..." : "Save"}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditingId(null)} className="text-[#888] h-8 text-xs rounded-lg">Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-[13px] text-[#111]">{tmpl.label}</p>
                      <p className="text-xs text-[#888] mt-1 line-clamp-2">{tmpl.body}</p>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Button variant="ghost" size="sm" className="h-11 w-11 sm:h-7 sm:w-7 p-0 text-[#bbb] hover:text-[#666]" onClick={() => { setEditingId(tmpl.id); setEditLabel(tmpl.label); setEditBody(tmpl.body); }}>
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button variant="ghost" size="sm" className="h-11 w-11 sm:h-7 sm:w-7 p-0 text-[#bbb] hover:text-red-500" onClick={() => handleDelete(tmpl.id)}>
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {!loading && templates.length === 0 && !addingNew && (
              <div className="text-center py-8">
                <MessageSquare className="h-8 w-8 text-[#ddd] mx-auto mb-2" />
                <p className="text-sm text-[#888]">No quick replies yet</p>
                <p className="text-xs text-[#bbb] mt-1">Create templates to help agents respond faster</p>
                <Button variant="outline" size="sm" onClick={() => setAddingNew(true)} className="mt-3 gap-1.5 text-xs rounded-lg h-8">
                  <Plus className="h-3 w-3" /> Create Template
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
