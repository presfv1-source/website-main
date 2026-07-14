"use client";

import { useEffect, useState, useCallback } from "react";
import { Clock, Calendar, Globe, Unplug, CheckCircle2, Loader2 } from "lucide-react";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => {
  const ampm = i < 12 ? "AM" : "PM";
  const h = i === 0 ? 12 : i > 12 ? i - 12 : i;
  return { value: i, label: `${h}:00 ${ampm}` };
});

const TIMEZONES = [
  { value: "America/New_York", label: "Eastern (ET)" },
  { value: "America/Chicago", label: "Central (CT)" },
  { value: "America/Denver", label: "Mountain (MT)" },
  { value: "America/Los_Angeles", label: "Pacific (PT)" },
  { value: "America/Anchorage", label: "Alaska (AKT)" },
  { value: "Pacific/Honolulu", label: "Hawaii (HT)" },
];

interface AvailabilityData {
  workingDays: number[] | null;
  workingHoursStart: number | null;
  workingHoursEnd: number | null;
  timezone: string | null;
  calendarConnected: boolean | null;
  calendarProvider: string | null;
  calendarEmail: string | null;
}

export function AvailabilitySection() {
  const [data, setData] = useState<AvailabilityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const fetchData = useCallback(async () => {
    const res = await fetch("/api/v2/agent/availability");
    if (res.ok) {
      const json = await res.json();
      setData(json.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const save = async (updates: Partial<AvailabilityData>) => {
    setSaving(true);
    setSaved(false);
    await fetch("/api/v2/agent/availability", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    });
    setData((prev) => prev ? { ...prev, ...updates } : prev);
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const toggleDay = (day: number) => {
    const current = data?.workingDays ?? [1, 2, 3, 4, 5];
    const next = current.includes(day)
      ? current.filter((d) => d !== day)
      : [...current, day].sort();
    save({ workingDays: next });
  };

  const disconnectCalendar = async () => {
    setDisconnecting(true);
    await fetch("/api/integrations/google-calendar/disconnect", { method: "POST" });
    setData((prev) => prev ? { ...prev, calendarConnected: false, calendarEmail: null, calendarProvider: null } : prev);
    setDisconnecting(false);
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6">
        <div className="flex items-center gap-2 text-[#999]">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="text-sm">Loading availability...</span>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const days = data.workingDays ?? [1, 2, 3, 4, 5];
  const hasLegacyAllDayWindow =
    data.workingHoursStart === 0 &&
    (data.workingHoursEnd === 24 || data.workingHoursEnd === 23);
  const startHour = hasLegacyAllDayWindow ? 8 : data.workingHoursStart ?? 8;
  const endHour = hasLegacyAllDayWindow ? 14 : data.workingHoursEnd ?? 14;
  const tz = data.timezone ?? "America/New_York";

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50">
              <Calendar className="h-4 w-4 text-blue-600" />
            </div>
            <h3 className="text-[15px] font-semibold text-[#111]">Your Availability</h3>
          </div>
          {saving && <Loader2 className="h-4 w-4 animate-spin text-blue-600" />}
          {saved && <CheckCircle2 className="h-4 w-4 text-green-500" />}
        </div>

        <div className="space-y-5">
          <div>
            <label className="text-xs font-medium text-[#888] uppercase tracking-wide mb-2 block">Working Days</label>
            <div className="flex gap-1.5">
              {DAY_LABELS.map((label, i) => (
                <button
                  key={i}
                  onClick={() => toggleDay(i)}
                  className={`flex-1 py-2 rounded-lg text-xs font-medium transition-all ${
                    days.includes(i)
                      ? "bg-blue-600 text-white shadow-sm"
                      : "bg-[#f5f5f5] text-[#999] hover:bg-[#eee]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-[#888] uppercase tracking-wide mb-2 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                Start Time
              </label>
              <select
                value={startHour}
                onChange={(e) => save({ workingHoursStart: Number(e.target.value) })}
                className="w-full rounded-xl border border-[#e8e8e8] bg-[#fafafa] px-3 py-2.5 text-sm text-[#333] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
              >
                {HOUR_OPTIONS.map((h) => (
                  <option key={h.value} value={h.value}>{h.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-[#888] uppercase tracking-wide mb-2 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                End Time
              </label>
              <select
                value={endHour}
                onChange={(e) => save({ workingHoursEnd: Number(e.target.value) })}
                className="w-full rounded-xl border border-[#e8e8e8] bg-[#fafafa] px-3 py-2.5 text-sm text-[#333] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
              >
                {HOUR_OPTIONS.map((h) => (
                  <option key={h.value} value={h.value}>{h.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-[#888] uppercase tracking-wide mb-2 flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5" />
              Timezone
            </label>
            <select
              value={tz}
              onChange={(e) => save({ timezone: e.target.value })}
              className="w-full rounded-xl border border-[#e8e8e8] bg-[#fafafa] px-3 py-2.5 text-sm text-[#333] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
            >
              {TIMEZONES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="flex items-center gap-2.5 mb-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-green-50">
            <Calendar className="h-4 w-4 text-green-600" />
          </div>
          <h3 className="text-[15px] font-semibold text-[#111]">Google Calendar</h3>
        </div>

        {data.calendarConnected ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-green-700 bg-green-50 rounded-xl px-3.5 py-2.5 border border-green-100">
              <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
              <span>Connected as <strong>{data.calendarEmail}</strong></span>
            </div>
            <p className="text-xs text-[#999]">
              Consultation appointments will automatically appear on your Google Calendar with 15-minute and 1-hour reminders.
            </p>
            <button
              onClick={disconnectCalendar}
              disabled={disconnecting}
              className="flex items-center gap-1.5 text-xs text-red-500 hover:text-red-600 transition"
            >
              <Unplug className="h-3.5 w-3.5" />
              {disconnecting ? "Disconnecting..." : "Disconnect Calendar"}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-[#666] leading-relaxed">
              Connect your Google Calendar to automatically add consultation appointments when leads are booked. You&apos;ll get reminders before each call.
            </p>
            <a
              href="/api/integrations/google-calendar/start"
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition shadow-sm"
            >
              <Calendar className="h-4 w-4" />
              Connect Google Calendar
            </a>
            <p className="text-xs text-[#aaa]">
              Even without Google Calendar connected, you&apos;ll receive a calendar invite (.ics file) in every handoff email.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
