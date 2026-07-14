"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ElementType } from "react";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { Bell, ChevronDown, Mail, Smartphone, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

interface Prefs {
  smsNewLead: boolean;
  smsQualifiedLead: boolean;
  smsEscalation: boolean;
  smsClaim: boolean;
  smsDailyDigest: boolean;
  smsWeeklyReport: boolean;
  smsAppointmentBooked: boolean;
  emailNewLead: boolean;
  emailQualifiedLead: boolean;
  emailEscalation: boolean;
  emailClaim: boolean;
  emailDailyDigest: boolean;
  emailWeeklyReport: boolean;
  emailAppointmentBooked: boolean;
  inAppNewLead: boolean;
  inAppQualifiedLead: boolean;
  inAppEscalation: boolean;
  inAppClaim: boolean;
  inAppDailyDigest: boolean;
  inAppWeeklyReport: boolean;
  inAppAppointmentBooked: boolean;
}

type PrefKey = keyof Prefs;
type DeliveryMode = "both" | "sms" | "email" | "in_app";
type PresetId = "critical" | "balanced" | "everything";

const EVENTS: { key: string; label: string; description: string; priority: "critical" | "normal" | "summary" }[] = [
  { key: "NewLead", label: "New leads", description: "A new lead enters LeadHandler.", priority: "normal" },
  { key: "QualifiedLead", label: "Qualified leads", description: "A lead is ready for agent follow-up.", priority: "critical" },
  { key: "AppointmentBooked", label: "Appointments booked", description: "A lead commits to a callback or meeting.", priority: "critical" },
  { key: "Escalation", label: "Escalations", description: "A lead is stuck or follow-up is overdue.", priority: "critical" },
  { key: "Claim", label: "Lead claims", description: "A lead is available for an agent to claim.", priority: "normal" },
  { key: "DailyDigest", label: "Daily digest", description: "End-of-day operating summary.", priority: "summary" },
  { key: "WeeklyReport", label: "Weekly report", description: "Weekly performance summary.", priority: "summary" },
];

const PRESETS: Record<PresetId, { title: string; description: string; enabled: Set<string> }> = {
  critical: {
    title: "Critical only",
    description: "Only appointments, qualified leads, and escalations.",
    enabled: new Set(["QualifiedLead", "AppointmentBooked", "Escalation"]),
  },
  balanced: {
    title: "Balanced",
    description: "Recommended for founders and broker owners.",
    enabled: new Set(["NewLead", "QualifiedLead", "AppointmentBooked", "Escalation", "DailyDigest", "WeeklyReport"]),
  },
  everything: {
    title: "Everything",
    description: "Every event across the lead conversion workflow.",
    enabled: new Set(EVENTS.map((e) => e.key)),
  },
};

function keyFor(channel: "sms" | "email" | "inApp", eventKey: string): PrefKey {
  return `${channel}${eventKey}` as PrefKey;
}

function inferDeliveryMode(prefs: Prefs): DeliveryMode {
  const smsOn = EVENTS.some((e) => prefs[keyFor("sms", e.key)]);
  const emailOn = EVENTS.some((e) => prefs[keyFor("email", e.key)]);
  if (smsOn && emailOn) return "both";
  if (smsOn) return "sms";
  if (emailOn) return "email";
  return "in_app";
}

function presetUpdates(presetId: PresetId, mode: DeliveryMode): Partial<Prefs> {
  const preset = PRESETS[presetId];
  const updates: Partial<Prefs> = {};
  for (const event of EVENTS) {
    const enabled = preset.enabled.has(event.key);
    updates[keyFor("sms", event.key)] = enabled && (mode === "both" || mode === "sms");
    updates[keyFor("email", event.key)] = enabled && (mode === "both" || mode === "email");
    updates[keyFor("inApp", event.key)] = enabled;
  }
  return updates;
}

function deliveryUpdates(mode: DeliveryMode, prefs: Prefs): Partial<Prefs> {
  const updates: Partial<Prefs> = {};
  for (const event of EVENTS) {
    const currentlyEnabled =
      prefs[keyFor("sms", event.key)] ||
      prefs[keyFor("email", event.key)] ||
      prefs[keyFor("inApp", event.key)];
    updates[keyFor("sms", event.key)] = currentlyEnabled && (mode === "both" || mode === "sms");
    updates[keyFor("email", event.key)] = currentlyEnabled && (mode === "both" || mode === "email");
    updates[keyFor("inApp", event.key)] = currentlyEnabled;
  }
  return updates;
}

function inferPreset(prefs: Prefs): PresetId | null {
  const enabledEvents = new Set(
    EVENTS
      .filter((event) =>
        prefs[keyFor("sms", event.key)] ||
        prefs[keyFor("email", event.key)] ||
        prefs[keyFor("inApp", event.key)],
      )
      .map((event) => event.key),
  );
  for (const [id, preset] of Object.entries(PRESETS) as [PresetId, typeof PRESETS[PresetId]][]) {
    if (
      enabledEvents.size === preset.enabled.size &&
      [...enabledEvents].every((eventKey) => preset.enabled.has(eventKey))
    ) {
      return id;
    }
  }
  return null;
}

export function NotificationPreferencesSection() {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [loading, setLoading] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    fetch("/api/user/notification-preferences", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.success) setPrefs(d.data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const updatePrefs = useCallback(
    async (updates: Partial<Prefs>) => {
      if (!prefs) return;
      const previous = prefs;
      const next = { ...prefs, ...updates };
      setPrefs(next);

      try {
        const res = await fetch("/api/user/notification-preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(updates),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) throw new Error("Failed");
      } catch {
        setPrefs(previous);
        toast.error("Failed to save notification preferences");
      }
    },
    [prefs],
  );

  const deliveryMode = useMemo(() => (prefs ? inferDeliveryMode(prefs) : "both"), [prefs]);
  const activePreset = useMemo(() => (prefs ? inferPreset(prefs) : null), [prefs]);

  if (loading) {
    return (
      <div>
        <h3 className="text-lg font-semibold text-[#111] mb-1">Notification preferences</h3>
        <p className="text-sm text-[#888] mb-5">Loading your alert settings...</p>
        <div className="animate-pulse grid gap-3 sm:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-[#f5f5f5]" />
          ))}
        </div>
      </div>
    );
  }

  if (!prefs) return null;

  return (
    <div>
      <h3 className="text-lg font-semibold text-[#111] mb-1">Notification preferences</h3>
      <p className="text-sm text-[#888] mb-5">Choose when LeadHandler should interrupt you.</p>

      <div className="grid gap-3 sm:grid-cols-3">
        {(Object.keys(PRESETS) as PresetId[]).map((id) => {
          const preset = PRESETS[id];
          const active = activePreset === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => updatePrefs(presetUpdates(id, deliveryMode))}
              className={cn(
                "rounded-xl border p-4 text-left transition-all",
                active
                  ? "border-blue-300 bg-blue-50 text-blue-950 shadow-sm"
                  : "border-[#e8e8e8] bg-white hover:border-[#d6d6d6]",
              )}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{preset.title}</span>
                {id === "balanced" && (
                  <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                    Recommended
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-[#666]">{preset.description}</p>
            </button>
          );
        })}
      </div>

      <div className="mt-4 rounded-xl border border-[#e8e8e8] bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[#111]">Delivery channel</p>
            <p className="text-xs text-[#888] mt-0.5">In-app alerts stay on for enabled events.</p>
          </div>
          <select
            value={deliveryMode}
            onChange={(e) => updatePrefs(deliveryUpdates(e.target.value as DeliveryMode, prefs))}
            className="h-10 rounded-lg border border-[#e8e8e8] bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
          >
            <option value="both">SMS & Email</option>
            <option value="sms">SMS only</option>
            <option value="email">Email only</option>
            <option value="in_app">In-app only</option>
          </select>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setAdvancedOpen((v) => !v)}
        className="mt-4 flex w-full items-center justify-between rounded-xl border border-[#e8e8e8] bg-white px-4 py-3 text-left hover:bg-[#fafafa]"
      >
        <div>
          <p className="text-sm font-semibold text-[#111]">Fine-tune event types</p>
          <p className="text-xs text-[#888] mt-0.5">Use only when you need exact control.</p>
        </div>
        <ChevronDown className={cn("h-4 w-4 text-[#999] transition-transform", advancedOpen && "rotate-180")} />
      </button>

      {advancedOpen && (
        <div className="mt-3 overflow-hidden rounded-xl border border-[#e8e8e8] bg-white">
          <div className="grid grid-cols-[1fr_72px_72px_72px] gap-0 px-4 py-3 bg-[#fafafa] border-b border-[#e8e8e8]">
            <div className="text-xs font-semibold text-[#888] uppercase tracking-wider">Event</div>
            <ChannelHeader icon={Smartphone} label="SMS" />
            <ChannelHeader icon={Mail} label="Email" />
            <ChannelHeader icon={Bell} label="App" />
          </div>

          {EVENTS.map((event, idx) => (
            <div
              key={event.key}
              className={cn(
                "grid grid-cols-[1fr_72px_72px_72px] gap-0 px-4 py-4 items-center hover:bg-[#fafafa]/60",
                idx < EVENTS.length - 1 && "border-b border-[#f0f0f0]",
              )}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {event.priority === "critical" && <Zap className="h-3.5 w-3.5 text-red-500" />}
                  <p className="text-sm font-medium text-[#111]">{event.label}</p>
                </div>
                <p className="text-xs text-[#999] mt-0.5">{event.description}</p>
              </div>
              <ChannelSwitch prefs={prefs} eventKey={event.key} channel="sms" updatePrefs={updatePrefs} />
              <ChannelSwitch prefs={prefs} eventKey={event.key} channel="email" updatePrefs={updatePrefs} />
              <ChannelSwitch prefs={prefs} eventKey={event.key} channel="inApp" updatePrefs={updatePrefs} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ChannelHeader({ icon: Icon, label }: { icon: ElementType; label: string }) {
  return (
    <div className="text-center flex flex-col items-center gap-1">
      <Icon className="h-4 w-4 text-[#888]" />
      <span className="text-[10px] font-medium text-[#aaa]">{label}</span>
    </div>
  );
}

function ChannelSwitch({
  prefs,
  eventKey,
  channel,
  updatePrefs,
}: {
  prefs: Prefs;
  eventKey: string;
  channel: "sms" | "email" | "inApp";
  updatePrefs: (updates: Partial<Prefs>) => void;
}) {
  const key = keyFor(channel, eventKey);
  return (
    <div className="flex justify-center">
      <Switch
        checked={prefs[key]}
        onCheckedChange={(value) => updatePrefs({ [key]: value } as Partial<Prefs>)}
        className="data-[state=checked]:bg-[#111]"
      />
    </div>
  );
}
