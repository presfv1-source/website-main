"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { AlertTriangle, Plus, Pencil, Trash2, Check, Globe, Copy, CheckCircle2, Circle, Wifi, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import {
  OUTBOUND_NOTIFICATIONS_TITLE,
  OUTBOUND_NO_ENDPOINTS,
  OUTBOUND_EMPTY_DESC,
  OUTBOUND_ADD_ENDPOINT,
  OUTBOUND_DEST_URL_LABEL,
  OUTBOUND_CREATED_TOAST,
  OUTBOUND_UPDATED_TOAST,
  OUTBOUND_DELETED_TOAST,
  OUTBOUND_ENABLED_TOAST,
  OUTBOUND_PAUSED_TOAST,
  SECURE_INTAKE_KEY,
} from "@/lib/brokerCopy";

const WEBHOOK_EVENT_LABELS: Record<string, string> = {
  "lead.created": "Lead Created",
  "lead.updated": "Lead Updated",
  "lead.assigned": "Lead Assigned",
  "message.received": "Message Received",
  "message.sent": "Message Sent",
  "lead.qualified": "Lead Qualified",
};

interface OutboundWebhook {
  id: string;
  url: string;
  events: string[];
  secret?: string | null;
  isActive: boolean;
}

export function WebhooksSection() {
  const [webhooks, setWebhooks] = useState<OutboundWebhook[]>([]);
  const [eventTypes, setEventTypes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [addingNew, setAddingNew] = useState(false);
  const [newUrl, setNewUrl] = useState("");
  const [newEvents, setNewEvents] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState("");
  const [editEvents, setEditEvents] = useState<string[]>([]);

  useEffect(() => {
    fetch("/api/v2/webhooks/outbound", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d.data) setWebhooks(d.data);
        if (d.eventTypes) setEventTypes(d.eventTypes);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  function toggleEvent(list: string[], event: string): string[] {
    return list.includes(event) ? list.filter((e) => e !== event) : [...list, event];
  }

  const isValidUrl = (url: string) => {
    try { new URL(url); return true; } catch { return false; }
  };

  async function handleCreate() {
    if (!newUrl.trim()) { toast.error("URL is required"); return; }
    if (newEvents.length === 0) { toast.error("Select at least one event"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/v2/webhooks/outbound", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ url: newUrl.trim(), events: newEvents }),
      });
      const d = await res.json();
      if (d.success) {
        setWebhooks((w) => [...w, d.data]);
        setNewUrl(""); setNewEvents([]); setAddingNew(false);
        toast.success(OUTBOUND_CREATED_TOAST);
      } else {
        toast.error(d.error ?? "Failed to create");
      }
    } catch { toast.error("Failed to create"); }
    finally { setSaving(false); }
  }

  async function handleUpdate(id: string) {
    if (!editUrl.trim()) { toast.error("URL is required"); return; }
    if (editEvents.length === 0) { toast.error("Select at least one event"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/v2/webhooks/outbound", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id, url: editUrl.trim(), events: editEvents }),
      });
      const d = await res.json();
      if (d.success) {
        setWebhooks((w) => w.map((wh) => wh.id === id ? d.data : wh));
        setEditingId(null);
        toast.success(OUTBOUND_UPDATED_TOAST);
      } else {
        toast.error(d.error ?? "Failed to update");
      }
    } catch { toast.error("Failed to update"); }
    finally { setSaving(false); }
  }

  async function handleToggle(id: string, isActive: boolean) {
    try {
      const res = await fetch("/api/v2/webhooks/outbound", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id, isActive }),
      });
      const d = await res.json();
      if (d.success) {
        setWebhooks((w) => w.map((wh) => wh.id === id ? { ...wh, isActive } : wh));
        toast.success(isActive ? OUTBOUND_ENABLED_TOAST : OUTBOUND_PAUSED_TOAST);
      }
    } catch { toast.error("Failed to update"); }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch("/api/v2/webhooks/outbound", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id }),
      });
      const d = await res.json();
      if (d.success) {
        setWebhooks((w) => w.filter((wh) => wh.id !== id));
        toast.success(OUTBOUND_DELETED_TOAST);
      }
    } catch { toast.error("Failed to delete"); }
  }

  const allEvents = eventTypes.length > 0 ? eventTypes : Object.keys(WEBHOOK_EVENT_LABELS);

  function renderEventPills(selected: string[], onToggle: (event: string) => void) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {allEvents.map((event) => {
          const isSelected = selected.includes(event);
          return (
            <button
              key={event}
              type="button"
              onClick={() => onToggle(event)}
              className={cn(
                "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition-all",
                isSelected
                  ? "bg-[#111] text-white border-[#111]"
                  : "bg-white text-[#888] border-[#e2e2e2] hover:border-[#ccc]"
              )}
            >
              {isSelected ? <CheckCircle2 className="h-3 w-3" /> : <Circle className="h-3 w-3" />}
              {WEBHOOK_EVENT_LABELS[event] ?? event}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <section id="webhooks" className="scroll-mt-24">
      <div className="bg-white rounded-xl border border-[#e8e8e8] overflow-hidden">
        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-[#111] text-[15px]">{OUTBOUND_NOTIFICATIONS_TITLE}</h3>
              <p className="text-xs text-[#999] mt-0.5">Send lead events to your CRM, Zapier, or other tools</p>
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
                  <div className="rounded-lg border border-dashed border-[#d0d0d0] p-4 space-y-3 bg-[#fafafa]">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium">{OUTBOUND_DEST_URL_LABEL}</Label>
                      <div className="relative">
                        <Input placeholder="https://example.com/webhook" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} className={cn("bg-white pr-8 h-9 text-sm rounded-lg", newUrl && (isValidUrl(newUrl) ? "border-emerald-300" : "border-red-300"))} />
                        {newUrl && (
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2">
                            {isValidUrl(newUrl) ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <AlertTriangle className="h-4 w-4 text-red-400" />}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium">Events</Label>
                      {renderEventPills(newEvents, (event) => setNewEvents(toggleEvent(newEvents, event)))}
                    </div>
                    <div className="flex gap-2">
                      <Button onClick={handleCreate} disabled={saving} size="sm" className="bg-[#111] text-white gap-1.5 rounded-lg h-8 text-xs">
                        <Check className="h-3 w-3" /> {saving ? "Saving..." : "Create"}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => { setAddingNew(false); setNewUrl(""); setNewEvents([]); }} className="text-[#888] h-8 text-xs rounded-lg">Cancel</Button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {webhooks.map((wh) => (
              <div key={wh.id} className="group rounded-lg border border-[#eee] bg-white p-3.5 hover:border-[#ddd][0.1] transition-colors">
                {editingId === wh.id ? (
                  <div className="space-y-3">
                    <Input value={editUrl} onChange={(e) => setEditUrl(e.target.value)} className={cn("h-9 text-sm rounded-lg", editUrl && (isValidUrl(editUrl) ? "border-emerald-300" : "border-red-300"))} />
                    {renderEventPills(editEvents, (event) => setEditEvents(toggleEvent(editEvents, event)))}
                    <div className="flex gap-2">
                      <Button onClick={() => handleUpdate(wh.id)} disabled={saving} size="sm" className="bg-[#111] text-white h-8 text-xs rounded-lg">{saving ? "Saving..." : "Save"}</Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditingId(null)} className="text-[#888] h-8 text-xs rounded-lg">Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1.5">
                          {wh.isActive ? <Wifi className="h-3.5 w-3.5 text-emerald-500 shrink-0" /> : <WifiOff className="h-3.5 w-3.5 text-[#ccc] shrink-0" />}
                          <p className="font-medium text-[13px] text-[#111] truncate">{wh.url}</p>
                          <span className={cn("text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded", wh.isActive ? "bg-emerald-50 text-emerald-600" : "bg-gray-100 text-[#999]")}>
                            {wh.isActive ? "Live" : "Off"}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1 ml-5">
                          {(wh.events as string[]).map((event) => (
                            <span key={event} className="px-2 py-0.5 rounded bg-[#f5f5f5] text-[#888] text-[11px]">
                              {WEBHOOK_EVENT_LABELS[event] ?? event}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Switch checked={wh.isActive} onCheckedChange={(checked) => handleToggle(wh.id, checked)} />
                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                          <Button variant="ghost" size="sm" className="h-11 w-11 sm:h-7 sm:w-7 p-0 text-[#bbb] hover:text-[#666]" onClick={() => { setEditingId(wh.id); setEditUrl(wh.url); setEditEvents(wh.events as string[]); }}>
                            <Pencil className="h-3 w-3" />
                          </Button>
                          <Button variant="ghost" size="sm" className="h-11 w-11 sm:h-7 sm:w-7 p-0 text-[#bbb] hover:text-red-500" onClick={() => handleDelete(wh.id)}>
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    </div>
                    {wh.secret && (
                      <div className="flex items-center gap-2 ml-5 px-2.5 py-1 rounded bg-[#fafafa]">
                        <p className="text-[11px] text-[#999] font-mono">{SECURE_INTAKE_KEY}: {wh.secret.slice(0, 8)}...</p>
                        <button type="button" className="text-[#bbb] hover:text-[#666] transition-colors" onClick={() => { navigator.clipboard.writeText(wh.secret!); toast.success("Copied"); }}>
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {!loading && webhooks.length === 0 && !addingNew && (
              <div className="text-center py-8">
                <Globe className="h-8 w-8 text-[#ddd] mx-auto mb-2" />
                <p className="text-sm text-[#888]">{OUTBOUND_NO_ENDPOINTS}</p>
                <p className="text-xs text-[#bbb] mt-1">{OUTBOUND_EMPTY_DESC}</p>
                <Button variant="outline" size="sm" onClick={() => setAddingNew(true)} className="mt-3 gap-1.5 text-xs rounded-lg h-8">
                  <Plus className="h-3 w-3" /> {OUTBOUND_ADD_ENDPOINT}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
