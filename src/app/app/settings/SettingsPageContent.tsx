"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { Agent, Brokerage } from "@/lib/types";
import { DemoToggle } from "@/components/app/DemoToggle";
import { AiBehaviorSection } from "./sections/AiBehaviorSection";
import { NotificationPreferencesSection } from "./sections/NotificationPreferencesSection";
import { EscalationPolicySection } from "./sections/EscalationPolicySection";
import { CrmPickerGrid } from "@/components/shared/CrmPickerGrid";
import {
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Pencil,
  RefreshCw,
  Shield,
  Smartphone,
  Sparkles,
  Trash2,
  Unplug,
} from "lucide-react";

interface SettingsPageContentProps {
  session: { name?: string; email?: string; role?: string; platformRole?: string | null } | null;
  brokerage: Brokerage;
  agents: Agent[];
  demoEnabled?: boolean;
  devToolsPhone: string;
  integrationStatus?: { twilio: boolean; stripe?: boolean };
}

const TIMEZONES = [
  { value: "America/New_York", label: "Eastern", short: "ET" },
  { value: "America/Chicago", label: "Central", short: "CT" },
  { value: "America/Denver", label: "Mountain", short: "MT" },
  { value: "America/Los_Angeles", label: "Pacific", short: "PT" },
  { value: "America/Anchorage", label: "Alaska", short: "AKT" },
  { value: "Pacific/Honolulu", label: "Hawaii", short: "HT" },
];

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => {
  const ampm = i < 12 ? "AM" : "PM";
  const h = i === 0 ? 12 : i > 12 ? i - 12 : i;
  return { value: i, label: `${h}:00 ${ampm}` };
});

function tzLabel(tz?: string | null): string {
  const match = TIMEZONES.find((t) => t.value === tz);
  return match ? match.label : tz ?? "Local";
}

function tzShort(tz?: string | null): string {
  const match = TIMEZONES.find((t) => t.value === tz);
  return match ? match.short : "";
}

function summarizeDays(days: number[]): string {
  if (days.length === 7) return "Every day";
  const sorted = [...days].sort((a, b) => a - b);
  const isWeekdays = sorted.length === 5 && sorted.every((d, i) => d === i + 1);
  if (isWeekdays) return "Mon–Fri";
  return sorted.map((d) => DAY_LABELS[d]).join(", ");
}

function summarizeHours(start: number, end: number): string {
  if (start === 0 && end >= 23) return "24 hours";
  const fmt = (h: number) => {
    const ampm = h < 12 ? "AM" : "PM";
    const display = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return `${display} ${ampm}`;
  };
  return `${fmt(start)} – ${fmt(end)}`;
}

export function SettingsPageContent({
  session,
  brokerage,
  demoEnabled = false,
  devToolsPhone,
  integrationStatus = { twilio: false },
}: SettingsPageContentProps) {
  const router = useRouter();
  const isOwner = session?.role === "owner";
  const isBrokerProOrAbove = session?.role === "owner" || session?.role === "broker";
  const isSuperAdmin = session?.platformRole === "super_admin";

  return (
    <div className="-m-4 sm:-m-6 lg:-m-8 min-h-screen bg-[#fafafa]">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-16">
        <header className="mb-8">
          <h1 className="text-[22px] font-display font-semibold tracking-tight text-[#111111]">Settings</h1>
          <p className="text-[13px] text-[#999] font-sans mt-1">
            Manage your brokerage, connections, and AI assistant.
          </p>
        </header>

        <IdentityRow brokerage={brokerage} isOwner={isOwner} />

        {isBrokerProOrAbove && (
          <ConnectionsSection
            brokerage={brokerage}
            isOwner={isOwner}
            canCreateVerification={isSuperAdmin}
            showManualIntegration={isSuperAdmin}
          />
        )}

        <ScheduleAndNotificationsSection brokerage={brokerage} showEscalation={isBrokerProOrAbove} />

        {isBrokerProOrAbove && (
          <AiAssistantSection brokerage={brokerage} />
        )}

        {isSuperAdmin && (
          <AdminToolsFooter
            brokerage={brokerage}
            isOwner={!!isOwner}
            isSuperAdmin={!!isSuperAdmin}
            demoEnabled={demoEnabled}
            devToolsPhone={devToolsPhone}
            integrationStatus={integrationStatus}
            onRefresh={() => router.refresh()}
          />
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- *
 * Identity row — brokerage name, market area, timezone, SMS number *
 * ---------------------------------------------------------------- */

function IdentityRow({
  brokerage,
  isOwner,
}: {
  brokerage: Brokerage;
  isOwner: boolean;
}) {
  const [name, setName] = useState(brokerage.name ?? "");
  const [marketArea, setMarketArea] = useState(brokerage.marketArea ?? "");
  const [timezone, setTimezone] = useState(brokerage.timezone ?? "America/Chicago");
  const twilioNumber = brokerage.twilioFromNumber ?? "";

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<{ name: string; marketArea: string; timezone: string }>({
    name: brokerage.name ?? "",
    marketArea: brokerage.marketArea ?? "",
    timezone: brokerage.timezone ?? "America/Chicago",
  });

  const save = useCallback((overrides: Partial<{ name: string; marketArea: string; timezone: string }>) => {
    pendingRef.current = { ...pendingRef.current, ...overrides };
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const payload = {
        name: pendingRef.current.name.trim(),
        marketArea: pendingRef.current.marketArea.trim(),
        timezone: pendingRef.current.timezone.trim() || "America/Chicago",
      };
      if (!payload.name) return;
      try {
        const res = await fetch("/api/v2/brokerage", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!data.success) toast.error(data.error ?? "Failed to save");
      } catch {
        toast.error("Failed to save");
      }
    }, 600);
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);

  return (
    <div className="rounded-xl border border-[#eee] bg-white p-4 sm:p-5 mb-12 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
      <div className="flex items-center gap-2 mb-3">
        <Building2 className="h-4 w-4 text-[#999]" />
        <span className="text-xs font-medium text-[#888] uppercase tracking-wide">Brokerage</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="b-name" className="text-xs text-[#888]">Name</Label>
          <Input
            id="b-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              save({ name: e.target.value });
            }}
            className="h-10 text-sm rounded-lg"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="b-market" className="text-xs text-[#888]">Market area</Label>
          <Input
            id="b-market"
            value={marketArea}
            placeholder="e.g. Houston, TX"
            onChange={(e) => {
              setMarketArea(e.target.value);
              save({ marketArea: e.target.value });
            }}
            className="h-10 text-sm rounded-lg"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="b-tz" className="text-xs text-[#888]">Timezone</Label>
          <select
            id="b-tz"
            value={timezone}
            onChange={(e) => {
              setTimezone(e.target.value);
              save({ timezone: e.target.value });
            }}
            className="w-full h-10 text-sm rounded-lg border border-[#e8e8e8] bg-white px-3 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
          >
            {TIMEZONES.map((t) => (
              <option key={t.value} value={t.value}>{t.label} ({t.short})</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
            <Label htmlFor="b-twilio" className="text-xs text-[#888]">Business texting number</Label>
            <div className="flex gap-2">
              <Input
                id="b-twilio"
                value={twilioNumber || "Not provisioned"}
                readOnly
                className="flex-1 h-10 text-sm rounded-lg bg-[#fafafa] cursor-default font-mono"
              />
              {twilioNumber && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 h-10 w-10 p-0 rounded-lg"
                  onClick={() => {
                    navigator.clipboard.writeText(twilioNumber);
                    toast.success("Copied");
                  }}
                  aria-label="Copy texting number"
                >
                  <Copy className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- *
 * Section 1 — Connections (CRM grid, Google Calendar, Manual API) *
 * ------------------------------------------------------------- */

function ConnectionsSection({
  brokerage,
  isOwner,
  canCreateVerification,
  showManualIntegration,
}: {
  brokerage: Brokerage;
  isOwner: boolean;
  canCreateVerification: boolean;
  showManualIntegration: boolean;
}) {
  const [crmAutoWriteback, setCrmAutoWriteback] = useState(brokerage.crmAutoWriteback ?? true);
  const [savingWriteback, setSavingWriteback] = useState(false);

  async function handleCrmAutoWriteback(next: boolean) {
    setCrmAutoWriteback(next);
    setSavingWriteback(true);
    try {
      const res = await fetch("/api/v2/brokerage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ crmAutoWriteback: next }),
      });
      const data = await res.json();
      if (!data.success) {
        setCrmAutoWriteback(!next);
        toast.error(data.error?.message ?? data.error ?? "Failed to save CRM setting");
      } else {
        toast.success(next ? "CRM auto-updates enabled" : "CRM auto-updates paused");
      }
    } catch {
      setCrmAutoWriteback(!next);
      toast.error("Failed to save CRM setting");
    } finally {
      setSavingWriteback(false);
    }
  }

  return (
    <section className="mb-12">
      <SectionHeader
        title="Connections"
        subtitle="Connect your CRM and calendar so leads flow in and appointments sync automatically."
      />

      <div className="space-y-4">
        <CrmPickerGrid variant="settings" />

        {isOwner && (
          <div className="rounded-lg border border-[#e8e8e8] bg-white p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#111]">Keep your CRM updated automatically</h3>
                <p className="mt-1 text-xs text-[#777]">
                  When a qualified lead moves to a callback, assignment, or claim, LeadHandler writes the summary and next step back to your connected CRM.
                </p>
              </div>
              <Switch checked={crmAutoWriteback} onCheckedChange={handleCrmAutoWriteback} disabled={savingWriteback} />
            </div>
          </div>
        )}

        <GoogleCalendarCard canCreateVerification={canCreateVerification} />

        {isOwner && showManualIntegration && (
          <ManualApiAccordion brokerageId={brokerage.id} initialSecret={brokerage.webhookSecret ?? ""} />
        )}
      </div>
    </section>
  );
}

interface AvailabilityData {
  workingDays: number[] | null;
  workingHoursStart: number | null;
  workingHoursEnd: number | null;
  timezone: string | null;
  calendarConnected: boolean | null;
  calendarProvider: string | null;
  calendarEmail: string | null;
}

function GoogleCalendarCard({ canCreateVerification }: { canCreateVerification: boolean }) {
  const [data, setData] = useState<AvailabilityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [disconnecting, setDisconnecting] = useState(false);
  const [creatingVerification, setCreatingVerification] = useState(false);
  const [verificationLink, setVerificationLink] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/v2/agent/availability");
      if (res.ok) {
        const json = await res.json();
        if (json?.data) setData(json.data);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // React to the OAuth callback redirect (?calendar=connected): refetch the
  // connection state and confirm to the user, then strip the query param.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const status = params.get("calendar");
    if (!status) return;
    if (status === "connected") {
      toast.success("Calendar connected");
      fetchData();
    } else if (status === "error") {
      toast.error("Calendar connection failed. Please try again.");
    }
    params.delete("calendar");
    params.delete("reason");
    const query = params.toString();
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`,
    );
  }, [fetchData]);

  const disconnect = async () => {
    setDisconnecting(true);
    try {
      await fetch("/api/integrations/google-calendar/disconnect", { method: "POST" });
      setData((prev) => (prev ? { ...prev, calendarConnected: false, calendarEmail: null, calendarProvider: null } : prev));
      setVerificationLink(null);
      toast.success("Calendar disconnected");
    } catch {
      toast.error("Could not disconnect the calendar");
    } finally {
      setDisconnecting(false);
    }
  };

  const createVerificationAppointment = async () => {
    setCreatingVerification(true);
    try {
      const res = await fetch("/api/owner/qa/calendar-verification-appointment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "CREATE_CALENDAR_TEST_APPOINTMENT" }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        const link = json?.data?.calendarEvent?.htmlLink ?? null;
        setVerificationLink(link);
        toast.success("Test event added to your calendar");
      } else {
        toast.error(json?.error?.message ?? "Could not add the test event");
      }
    } catch {
      toast.error("Could not add the test event");
    } finally {
      setCreatingVerification(false);
    }
  };

  const connected = !!data?.calendarConnected;

  return (
    <div className="rounded-xl border border-[#eee] bg-white p-5">
      <div className="flex items-start gap-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 shrink-0">
          <Calendar className="h-5 w-5 text-blue-600" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <p className="text-[15px] font-semibold text-[#111]">Calendar</p>
              <p className="text-sm text-[#888] mt-0.5">
                Add callbacks to your calendar when a lead picks a time.
              </p>
              {connected && data?.calendarEmail && (
                <p className="text-xs text-emerald-700 mt-1.5 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Connected as <strong className="font-semibold">{data.calendarEmail}</strong>
                </p>
              )}
            </div>
            <div className="shrink-0">
              {loading ? (
                <span className="text-xs text-[#aaa] inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
                </span>
              ) : connected ? (
                <button
                  type="button"
                  onClick={disconnect}
                  disabled={disconnecting}
                  className="inline-flex items-center gap-1.5 text-xs text-red-500 hover:text-red-600 transition"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  {disconnecting ? "Disconnecting…" : "Disconnect"}
                </button>
              ) : (
                <a
                  href="/api/integrations/google-calendar/start"
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 transition"
                >
                  Connect calendar
                </a>
              )}
            </div>
          </div>

          {connected && canCreateVerification && (
            <div className="mt-4 pt-4 border-t border-[#f0f0f0]">
              <p className="text-xs text-[#888] mb-2">
                Add a test event to make sure scheduled callbacks appear correctly.
              </p>
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={createVerificationAppointment}
                  disabled={creatingVerification}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#ddd] bg-white px-3.5 py-2 text-sm font-medium text-[#333] hover:bg-[#fafafa] transition disabled:opacity-60"
                >
                  {creatingVerification ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Creating…
                    </>
                  ) : (
                    <>
                      <Calendar className="h-4 w-4" /> Add test event
                    </>
                  )}
                </button>
                {verificationLink && (
                  <a
                    href={verificationLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700 transition"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Open calendar
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ManualApiAccordion({
  brokerageId: _brokerageId,
  initialSecret,
}: {
  brokerageId: string;
  initialSecret: string;
}) {
  const [open, setOpen] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState(
    typeof window !== "undefined" ? `${window.location.origin}/api/webhooks/lead` : "/api/webhooks/lead",
  );
  const [secret, setSecret] = useState(initialSecret);
  const [secretVisible, setSecretVisible] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  useEffect(() => {
    fetch("/api/v2/settings/webhook-info", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.webhookUrl) setWebhookUrl(d.webhookUrl);
        if (d?.webhookSecret && !secret) setSecret(d.webhookSecret);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function regenerate() {
    setRegenerating(true);
    try {
      const res = await fetch("/api/v2/settings/webhook-secret", { method: "POST", credentials: "include" });
      const d = await res.json();
      if (d.success && d.webhookSecret) {
        setSecret(d.webhookSecret);
        setSecretVisible(true);
        setConfirmRegen(false);
        toast.success("Key regenerated");
      } else {
        toast.error(d.error ?? "Failed to regenerate");
      }
    } catch {
      toast.error("Failed to regenerate");
    } finally {
      setRegenerating(false);
    }
  }

  function copy(value: string, label: string) {
    navigator.clipboard.writeText(value);
    toast.success(`${label} copied`);
  }

  return (
    <div className="rounded-xl border border-[#eee] bg-white overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between p-4 text-left hover:bg-[#fafafa] transition-colors"
      >
        <div>
          <p className="text-sm font-medium text-[#111]">Manual API integration</p>
          <p className="text-xs text-[#999] mt-0.5">For Zapier or custom integrations</p>
        </div>
        {open ? <ChevronUp className="h-4 w-4 text-[#999]" /> : <ChevronDown className="h-4 w-4 text-[#999]" />}
      </button>
      {open && (
        <div className="border-t border-[#eee] p-4 space-y-4">
          <div className="space-y-2">
            <Label className="text-xs font-medium text-[#555]">Webhook URL</Label>
            <div className="flex gap-2">
              <Input
                value={webhookUrl}
                readOnly
                className="flex-1 h-9 text-sm rounded-lg bg-[#fafafa] font-mono text-[12px] cursor-default"
              />
              <Button type="button" variant="outline" size="sm" className="shrink-0 h-9 w-9 p-0 rounded-lg" onClick={() => copy(webhookUrl, "Webhook URL")}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            <Label className="text-xs font-medium text-[#555]">Secret key</Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  value={secretVisible ? secret : secret ? "•".repeat(Math.min(secret.length, 36)) : "Not configured"}
                  readOnly
                  className="flex-1 h-9 text-sm rounded-lg bg-[#fafafa] font-mono text-[12px] cursor-default pr-10"
                />
                {secret && (
                  <button
                    type="button"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#bbb] hover:text-[#666]"
                    onClick={() => setSecretVisible(!secretVisible)}
                    aria-label={secretVisible ? "Hide secret" : "Show secret"}
                  >
                    {secretVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                )}
              </div>
              <Button type="button" variant="outline" size="sm" className="shrink-0 h-9 w-9 p-0 rounded-lg" onClick={() => secret && copy(secret, "Secret")}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
            <p className="text-[11px] text-[#aaa]">Send this in the <code className="bg-[#f0f0f0] px-1 rounded">x-leadhandler-secret</code> header.</p>
            {!confirmRegen ? (
              <Button variant="outline" size="sm" onClick={() => setConfirmRegen(true)} className="gap-1.5 text-xs rounded-lg h-8 mt-1">
                <RefreshCw className="h-3 w-3" /> Regenerate key
              </Button>
            ) : (
              <div className="flex items-center gap-2 mt-1">
                <p className="text-xs text-amber-600">This invalidates the current key. Continue?</p>
                <Button variant="outline" size="sm" onClick={regenerate} disabled={regenerating} className="gap-1 text-xs rounded-lg h-7 border-amber-300 text-amber-600 hover:bg-amber-50">
                  {regenerating ? "Regenerating…" : "Confirm"}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmRegen(false)} className="text-xs h-7 rounded-lg text-[#888]">
                  Cancel
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------- *
 * Section 2 — Schedule & notifications                                 *
 * ------------------------------------------------------------------- */

function ScheduleAndNotificationsSection({
  brokerage,
  showEscalation = false,
}: {
  brokerage: Brokerage;
  showEscalation?: boolean;
}) {
  return (
    <section id="schedule-section" className="mb-12 space-y-4">
      <SectionHeader
        title="Schedule & notifications"
        subtitle="Set your hours and choose what to be notified about."
      />
      <ScheduleCard brokerage={brokerage} />
      <div className="rounded-xl border border-[#eee] bg-white p-5">
        <NotificationPreferencesSection />
      </div>
      {showEscalation && (
        <EscalationPolicySection
          initialTarget={brokerage.escalationTarget}
          initialMinutes={brokerage.escalationMinutes}
          initialNextAgentEnabled={brokerage.escalationNextAgentEnabled}
          initialBusinessHoursOnly={brokerage.escalationBusinessHoursOnly}
        />
      )}
    </section>
  );
}

function ScheduleCard({ brokerage }: { brokerage: Brokerage }) {
  const [data, setData] = useState<AvailabilityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/v2/agent/availability")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.data) setData(j.data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const save = async (updates: Partial<AvailabilityData>) => {
    setSaving(true);
    setData((prev) => (prev ? { ...prev, ...updates } : prev));
    try {
      await fetch("/api/v2/agent/availability", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
    } catch {
      toast.error("Failed to save schedule");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#eee] bg-white p-6">
        <div className="flex items-center gap-2 text-[#999]">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="text-sm">Loading schedule…</span>
        </div>
      </div>
    );
  }

  const days = data?.workingDays ?? [1, 2, 3, 4, 5];
  const hasLegacyAllDayWindow =
    (data?.workingHoursStart ?? null) === 0 &&
    ((data?.workingHoursEnd ?? null) === 24 || (data?.workingHoursEnd ?? null) === 23);
  const startHour = hasLegacyAllDayWindow ? 8 : data?.workingHoursStart ?? 8;
  const endHour = hasLegacyAllDayWindow ? 14 : data?.workingHoursEnd ?? 14;
  const tz = brokerage.timezone ?? "America/Chicago";

  const toggleDay = (d: number) => {
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort();
    save({ workingDays: next });
  };

  return (
    <div className="rounded-xl border border-[#eee] bg-white p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-[#999]" />
          <h3 className="text-sm font-semibold text-[#111]">Schedule</h3>
        </div>
        {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />}
      </div>

      <div className="space-y-5">
        <div>
          <Label className="text-xs font-medium text-[#888] mb-2 block">Working days</Label>
          <div className="flex gap-1.5 flex-wrap">
            {DAY_LABELS.map((label, i) => (
              <button
                key={i}
                type="button"
                onClick={() => toggleDay(i)}
                className={cn(
                  "min-w-[44px] flex-1 sm:flex-initial sm:px-4 py-2 rounded-lg text-xs font-medium transition-all",
                  days.includes(i)
                    ? "bg-blue-600 text-white shadow-sm"
                    : "bg-[#f5f5f5] text-[#888] hover:bg-[#eee]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label className="text-xs font-medium text-[#888] mb-2 block">Start time</Label>
            <select
              value={startHour}
              onChange={(e) => save({ workingHoursStart: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#e8e8e8] bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
            >
              {HOUR_OPTIONS.map((h) => (
                <option key={h.value} value={h.value}>{h.label}</option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs font-medium text-[#888] mb-2 block">End time</Label>
            <select
              value={endHour}
              onChange={(e) => save({ workingHoursEnd: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#e8e8e8] bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
            >
              {HOUR_OPTIONS.map((h) => (
                <option key={h.value} value={h.value}>{h.label}</option>
              ))}
            </select>
          </div>
        </div>

        <p className="text-xs text-[#aaa]">
          LeadHandler offers callback and consultation slots in <span className="text-[#666] font-medium">{tzLabel(tz)} ({tzShort(tz)})</span>. Default window: 8 AM to 2 PM.
        </p>
      </div>
    </div>
  );
}

/* --------------------------------------- *
 * Section 3 — AI assistant                 *
 * --------------------------------------- */

function AiAssistantSection({ brokerage }: { brokerage: Brokerage }) {
  return (
    <section className="mb-12">
      <SectionHeader
        title="AI assistant"
        subtitle="Choose how the AI sounds and give it context about your brokerage."
      />
      <div className="rounded-xl border border-[#eee] bg-white p-5">
        <AiBehaviorSection
          brokerage={{
            aiProvider: brokerage.aiProvider,
            aiModel: brokerage.aiModel,
            conversationStyle: (brokerage as Brokerage & { conversationStyle?: string }).conversationStyle,
            qualificationPrompt: brokerage.qualificationPrompt ?? null,
            specialties: brokerage.specialties ?? null,
            cta: brokerage.cta ?? null,
          }}
        />
      </div>

      <div className="mt-4">
        <BrokerageContextBlock brokerage={brokerage} />
      </div>

      <BusinessHoursDisplay brokerage={brokerage} />
    </section>
  );
}

function BrokerageContextBlock({ brokerage }: { brokerage: Brokerage }) {
  const [specialties, setSpecialties] = useState(brokerage.specialties ?? "");
  const [cta, setCta] = useState(brokerage.cta ?? "");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<{ specialties: string; cta: string }>({
    specialties: brokerage.specialties ?? "",
    cta: brokerage.cta ?? "",
  });

  const save = useCallback((overrides: Partial<{ specialties: string; cta: string }>) => {
    pendingRef.current = { ...pendingRef.current, ...overrides };
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        const res = await fetch("/api/v2/brokerage", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            specialties: pendingRef.current.specialties.trim(),
            cta: pendingRef.current.cta.trim(),
          }),
        });
        const d = await res.json();
        if (!d.success) toast.error(d.error ?? "Failed to save");
      } catch {
        toast.error("Failed to save");
      }
    }, 700);
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);

  return (
    <div className="rounded-xl border border-[#eee] bg-white p-5">
      <div className="mb-4">
        <h4 className="text-sm font-semibold text-[#111]">Brokerage context</h4>
        <p className="text-xs text-[#888] mt-0.5">This helps the AI have smarter conversations.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="ctx-specialties" className="text-xs text-[#888]">Specialties</Label>
          <Input
            id="ctx-specialties"
            value={specialties}
            placeholder="e.g. Luxury homes, first-time buyers, investment"
            onChange={(e) => {
              setSpecialties(e.target.value);
              save({ specialties: e.target.value });
            }}
            className="h-10 text-sm rounded-lg"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ctx-cta" className="text-xs text-[#888]">Preferred call-to-action</Label>
          <Input
            id="ctx-cta"
            value={cta}
            placeholder="e.g. Schedule a showing, Free home valuation"
            onChange={(e) => {
              setCta(e.target.value);
              save({ cta: e.target.value });
            }}
            className="h-10 text-sm rounded-lg"
          />
        </div>
      </div>
    </div>
  );
}

function BusinessHoursDisplay({ brokerage }: { brokerage: Brokerage }) {
  const [data, setData] = useState<AvailabilityData | null>(null);

  useEffect(() => {
    fetch("/api/v2/agent/availability")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.data) setData(j.data);
      })
      .catch(() => {});
  }, []);

  const summary = useMemo(() => {
    if (!data) return null;
    const days = data.workingDays ?? [1, 2, 3, 4, 5];
    const hasLegacyAllDayWindow =
      data.workingHoursStart === 0 &&
      (data.workingHoursEnd === 24 || data.workingHoursEnd === 23);
    const start = hasLegacyAllDayWindow ? 8 : data.workingHoursStart ?? 8;
    const end = hasLegacyAllDayWindow ? 14 : data.workingHoursEnd ?? 14;
    return `${summarizeDays(days)}, ${summarizeHours(start, end)} (${tzShort(brokerage.timezone)})`;
  }, [data, brokerage.timezone]);

  if (!summary) return null;

  return (
    <div className="mt-3 px-1 flex items-center justify-between gap-4 text-xs text-[#888]">
      <span>
        Business hours: <span className="text-[#555] font-medium">{summary}</span>
      </span>
      <button
        type="button"
        onClick={() => {
          const el = document.getElementById("schedule-section");
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
        className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium"
      >
        <Pencil className="h-3 w-3" /> Edit
      </button>
    </div>
  );
}

/* --------------------------------------- *
 * Admin tools footer (owner / super_admin)  *
 * --------------------------------------- */

function AdminToolsFooter({
  brokerage,
  isOwner,
  isSuperAdmin,
  demoEnabled,
  devToolsPhone,
  integrationStatus,
  onRefresh,
}: {
  brokerage: Brokerage;
  isOwner: boolean;
  isSuperAdmin: boolean;
  demoEnabled: boolean;
  devToolsPhone: string;
  integrationStatus: { twilio: boolean; stripe?: boolean };
  onRefresh: () => void;
}) {
  const [showAdmin, setShowAdmin] = useState(false);
  const [demoLoadLoading, setDemoLoadLoading] = useState(false);
  const [demoClearLoading, setDemoClearLoading] = useState(false);
  const [demoClearConfirm, setDemoClearConfirm] = useState(false);
  const [resetDemoLoading, setResetDemoLoading] = useState(false);
  const [wipeOpen, setWipeOpen] = useState(false);
  const [wipeConfirm, setWipeConfirm] = useState("");
  const [wipeLoading, setWipeLoading] = useState(false);
  const brokerageNameForWipe = brokerage.name ?? "this brokerage";

  async function handleLoadDemoData() {
    setDemoLoadLoading(true);
    try {
      const res = await fetch("/api/admin/demo-data", { method: "POST", credentials: "include" });
      const data = await res.json();
      if (res.ok && data.success) {
        const { inserted, skipped } = data.data ?? {};
        toast.success(`${inserted} demo lead${inserted === 1 ? "" : "s"} loaded${skipped ? ` (${skipped} already existed)` : ""}`);
        onRefresh();
      } else {
        toast.error(data.error?.message ?? "Failed to load demo data");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load demo data");
    } finally {
      setDemoLoadLoading(false);
    }
  }

  async function handleClearDemoData() {
    setDemoClearLoading(true);
    try {
      const res = await fetch("/api/admin/demo-data", { method: "DELETE", credentials: "include" });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(data.data?.removed ? `${data.data.removed} demo leads cleared` : "No demo leads to clear");
        setDemoClearConfirm(false);
        onRefresh();
      } else {
        toast.error(data.error?.message ?? "Failed to clear demo data");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to clear demo data");
    } finally {
      setDemoClearLoading(false);
    }
  }

  async function handleWipeBrokerage() {
    if (wipeConfirm !== "WIPE") {
      toast.error("Type WIPE to confirm");
      return;
    }
    setWipeLoading(true);
    try {
      const res = await fetch("/api/owner/wipe-brokerage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ brokerageId: brokerage.id, confirm: "WIPE" }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(`Wiped data for ${brokerageNameForWipe}`);
        setWipeOpen(false);
        setWipeConfirm("");
        onRefresh();
      } else {
        toast.error(data.error?.message ?? "Wipe failed");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Wipe failed");
    } finally {
      setWipeLoading(false);
    }
  }

  return (
    <section className="mt-16 pt-8 border-t border-[#eee]">
      <button
        type="button"
        onClick={() => setShowAdmin(!showAdmin)}
        className="flex items-center justify-between w-full text-left"
      >
        <div>
          <h3 className="text-sm font-semibold text-[#888]">Admin tools</h3>
          <p className="text-xs text-[#aaa] mt-0.5">Trust Center, demo mode, and account controls</p>
        </div>
        {showAdmin ? <ChevronUp className="h-4 w-4 text-[#999]" /> : <ChevronDown className="h-4 w-4 text-[#999]" />}
      </button>

      {showAdmin && (
        <div className="mt-4 space-y-3">
          <Link
            href="/app/settings/trust-center"
            className="flex items-center justify-between rounded-xl border border-[#eee] bg-white p-4 hover:border-[#ddd] transition-colors"
          >
            <div className="flex items-center gap-3">
              <Shield className="h-4 w-4 text-[#888]" />
              <div>
                <p className="text-sm font-medium text-[#111]">Trust Center</p>
                <p className="text-xs text-[#888]">Compliance, A2P registration, opt-outs</p>
              </div>
            </div>
            <ChevronDown className="h-4 w-4 text-[#bbb] -rotate-90" />
          </Link>

          {(isOwner || isSuperAdmin) && (
            <div className="rounded-xl border border-blue-100 bg-blue-50/30 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <Sparkles className="h-4 w-4 text-blue-600 mt-0.5" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-[#111]">Demo data</p>
                  <p className="text-xs text-[#666] mt-0.5">
                    Load sample leads (uses reserved <span className="font-mono">+1 555-0001-XXX</span> numbers — no real SMS).
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="bg-blue-600 text-white hover:bg-blue-700 rounded-lg h-9 text-sm"
                  disabled={demoLoadLoading}
                  onClick={handleLoadDemoData}
                >
                  {demoLoadLoading ? "Loading…" : "Load demo data"}
                </Button>
                {!demoClearConfirm ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-red-200 text-red-600 hover:bg-red-50 rounded-lg h-9 text-sm"
                    disabled={demoClearLoading}
                    onClick={() => setDemoClearConfirm(true)}
                  >
                    Clear demo data…
                  </Button>
                ) : (
                  <>
                    <Button
                      size="sm"
                      className="bg-red-600 text-white hover:bg-red-700 rounded-lg h-9 text-sm"
                      disabled={demoClearLoading}
                      onClick={handleClearDemoData}
                    >
                      {demoClearLoading ? "Clearing…" : "Yes, clear demo leads"}
                    </Button>
                    <Button variant="ghost" size="sm" className="rounded-lg h-9 text-sm text-[#666]" onClick={() => setDemoClearConfirm(false)}>
                      Cancel
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}

          {isSuperAdmin && (
            <div className="rounded-xl border border-[#eee] bg-white p-4">
              <DemoToggle demoEnabled={demoEnabled} disabled={false} className="max-w-xs" />
            </div>
          )}

          {isSuperAdmin && <GoogleOAuthCredentialsSection />}

          {isOwner && (
            <div className="rounded-xl border border-red-200 bg-red-50/40 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <Trash2 className="h-4 w-4 text-red-600 mt-0.5" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-[#111]">Wipe brokerage data</p>
                  <p className="text-xs text-[#666] mt-0.5">
                    Permanently deletes every lead, message, task, and log for{" "}
                    <span className="font-semibold text-[#111]">{brokerageNameForWipe}</span>. Account, agents, templates, and billing are kept. This cannot be undone.
                  </p>
                </div>
              </div>
              {!wipeOpen ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-red-300 text-red-600 hover:bg-red-50 rounded-lg h-9 text-sm"
                  onClick={() => setWipeOpen(true)}
                >
                  Wipe brokerage data…
                </Button>
              ) : (
                <div className="space-y-2 border-t border-red-200 pt-3">
                  <Label className="text-xs text-[#111]">
                    Type <span className="font-mono font-bold text-red-600">WIPE</span> to confirm:
                  </Label>
                  <input
                    type="text"
                    value={wipeConfirm}
                    onChange={(e) => setWipeConfirm(e.target.value)}
                    placeholder="WIPE"
                    autoFocus
                    className="w-full max-w-xs rounded-lg border border-red-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-red-200"
                    disabled={wipeLoading}
                  />
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      className="bg-red-600 text-white hover:bg-red-700 rounded-lg h-9 text-sm"
                      disabled={wipeLoading || wipeConfirm !== "WIPE"}
                      onClick={handleWipeBrokerage}
                    >
                      {wipeLoading ? "Wiping…" : "Permanently delete"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="rounded-lg h-9 text-sm text-[#666]"
                      disabled={wipeLoading}
                      onClick={() => { setWipeOpen(false); setWipeConfirm(""); }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {isSuperAdmin && (
            <div className="rounded-xl border border-[#eee] bg-white p-4 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-[#111]">Reset demo state</p>
                <p className="text-xs text-[#888] mt-0.5">Clear demo cookie and exit demo mode.</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="border-red-200 text-red-600 hover:bg-red-50 rounded-lg h-9 text-sm"
                disabled={resetDemoLoading}
                onClick={async () => {
                  setResetDemoLoading(true);
                  try {
                    await fetch("/api/demo/reset", { method: "POST", credentials: "include" });
                    if (typeof window !== "undefined") sessionStorage.clear();
                    toast.success("Demo state reset");
                    onRefresh();
                  } catch {
                    if (typeof window !== "undefined") sessionStorage.clear();
                    onRefresh();
                  } finally {
                    setResetDemoLoading(false);
                  }
                }}
              >
                {resetDemoLoading ? "Resetting…" : "Reset"}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/* ----------------------------------------------- *
 * Google OAuth credentials (super-admin only)      *
 * ----------------------------------------------- */

function GoogleOAuthCredentialsSection() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<{
    clientId: { source: string; masked: string | null };
    clientSecret: { source: string; masked: string | null };
    redirectUri: { source: string; value: string | null };
  } | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [redirectUri, setRedirectUri] = useState("");
  const [showSecret, setShowSecret] = useState(false);

  const loadStatus = useCallback(async (prefillRedirect: boolean) => {
    try {
      const res = await fetch("/api/admin/platform/google-oauth", { credentials: "include" });
      const data = await res.json();
      if (res.ok && data.success) {
        setStatus(data.data);
        // On first load only, pre-populate the redirect URI in the form so
        // the super-admin doesn't retype it. We deliberately don't include
        // `redirectUri` in the deps to avoid refetching on every keystroke.
        if (prefillRedirect && data.data.redirectUri.value) {
          setRedirectUri(data.data.redirectUri.value);
        }
      }
    } catch {
      // ignore — UI shows "Unknown"
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus(true);
  }, [loadStatus]);

  async function handleSave() {
    if (!clientId.trim() || !clientSecret.trim() || !redirectUri.trim()) {
      toast.error("All three fields are required");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/platform/google-oauth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ clientId: clientId.trim(), clientSecret: clientSecret.trim(), redirectUri: redirectUri.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success("Google Calendar credentials saved");
        setClientId("");
        setClientSecret("");
        setEditing(false);
        await loadStatus(false);
      } else {
        toast.error(data.error?.message ?? "Save failed");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleClear() {
    if (!confirm("Clear stored Google OAuth credentials? The app will fall back to env vars if any are set.")) return;
    setClearing(true);
    try {
      const res = await fetch("/api/admin/platform/google-oauth", { method: "DELETE", credentials: "include" });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success("Credentials cleared");
        await loadStatus(false);
      } else {
        toast.error(data.error?.message ?? "Clear failed");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Clear failed");
    } finally {
      setClearing(false);
    }
  }

  function sourceLabel(source: string): { text: string; cls: string } {
    if (source === "database") return { text: "Saved here", cls: "text-emerald-600" };
    if (source === "env") return { text: "From env var", cls: "text-blue-600" };
    return { text: "Not configured", cls: "text-red-600" };
  }

  return (
    <div className="rounded-xl border border-[#eee] bg-white p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Calendar className="h-4 w-4 text-[#888]" />
        <p className="text-sm font-medium text-[#111]">Google Calendar OAuth</p>
      </div>
      <p className="text-xs text-[#666]">
        Platform-wide credentials from your <span className="font-mono">leadhandler-web</span> Google Cloud project. Saved values
        are encrypted at rest and take precedence over env vars. Used by every brokerage when agents connect Google Calendar.
      </p>

      {loading ? (
        <div className="text-xs text-[#888]">Loading…</div>
      ) : (
        <div className="space-y-2 text-xs">
          {(["clientId", "clientSecret", "redirectUri"] as const).map((field) => {
            const row = status?.[field];
            if (!row) return null;
            const label = field === "clientId" ? "Client ID" : field === "clientSecret" ? "Client secret" : "Redirect URI";
            const display = field === "redirectUri"
              ? (row as { value: string | null }).value ?? "—"
              : (row as { masked: string | null }).masked ?? "—";
            const src = sourceLabel(row.source);
            return (
              <div key={field} className="flex items-center justify-between gap-3 border-b border-[#f3f3f3] last:border-0 pb-2 last:pb-0">
                <div className="min-w-0">
                  <div className="text-[#888] text-[11px] uppercase tracking-wide">{label}</div>
                  <div className="font-mono text-[#111] truncate">{display}</div>
                </div>
                <span className={cn("text-[11px] font-medium whitespace-nowrap", src.cls)}>{src.text}</span>
              </div>
            );
          })}
        </div>
      )}

      {!editing ? (
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            size="sm"
            className="bg-[#111] text-white hover:bg-[#000] rounded-lg h-9 text-sm"
            onClick={() => setEditing(true)}
          >
            {status?.clientId.source === "database" ? "Update credentials" : "Paste credentials"}
          </Button>
          {status?.clientId.source === "database" && (
            <Button
              variant="outline"
              size="sm"
              className="border-red-200 text-red-600 hover:bg-red-50 rounded-lg h-9 text-sm"
              disabled={clearing}
              onClick={handleClear}
            >
              {clearing ? "Clearing…" : "Clear saved values"}
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3 pt-2 border-t border-[#f3f3f3]">
          <div className="space-y-1">
            <Label className="text-xs text-[#111]">Client ID</Label>
            <Input
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="123456789-abc...apps.googleusercontent.com"
              className="font-mono text-xs h-9"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-[#111]">Client secret</Label>
            <div className="relative">
              <Input
                type={showSecret ? "text" : "password"}
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder="GOCSPX-…"
                className="font-mono text-xs h-9 pr-9"
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                onClick={() => setShowSecret((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#888] hover:text-[#111]"
                aria-label={showSecret ? "Hide secret" : "Show secret"}
              >
                {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-[#111]">Authorized redirect URI</Label>
            <Input
              value={redirectUri}
              onChange={(e) => setRedirectUri(e.target.value)}
              placeholder="https://leadhandler.ai/api/integrations/google-calendar/callback"
              className="font-mono text-xs h-9"
              autoComplete="off"
              spellCheck={false}
            />
            <p className="text-[11px] text-[#888]">
              Must match an Authorized redirect URI in your Google OAuth client exactly.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              className="bg-[#111] text-white hover:bg-[#000] rounded-lg h-9 text-sm"
              disabled={saving}
              onClick={handleSave}
            >
              {saving ? "Saving…" : "Save credentials"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="rounded-lg h-9 text-sm text-[#666]"
              disabled={saving}
              onClick={() => {
                setEditing(false);
                setClientId("");
                setClientSecret("");
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------------------- *
 * Helpers                            *
 * --------------------------------- */

function SectionHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-xl font-semibold text-[#111]">{title}</h2>
      <p className="text-sm text-[#888] mt-1">{subtitle}</p>
    </div>
  );
}
