"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Bot,
  Brain,
  Building2,
  CalendarClock,
  Check,
  CreditCard,
  Eye,
  FileText,
  Gauge,
  Loader2,
  MessageSquare,
  Mic2,
  Pause,
  Phone,
  Play,
  RefreshCw,
  Route,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  UserRoundCog,
  Wand2,
  XCircle,
} from "lucide-react";
import { PROVIDER_MODELS } from "@/lib/ai/provider-models";

type SaveSection =
  | "identity"
  | "orchestrator"
  | "operations"
  | "compliance"
  | "notifications"
  | "billing"
  | "switches";

interface BrokerageDetail {
  id: string;
  name: string;
  plan: string;
  subscriptionStatus: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  twilioFromNumber: string | null;
  twilioMessagingServiceSid: string | null;
  messagingPaused: boolean;
  routingPaused: boolean;
  timezone: string | null;
  aiProvider: string | null;
  aiModel: string | null;
  aiSystemPrompt: string | null;
  conversationStyle: string | null;
  qualificationPrompt: string | null;
  firstMessageTemplate: string | null;
  followUpTemplate: string | null;
  routingMode: string | null;
  routingFallbackMode: string | null;
  notifyEmailNewLead: boolean | null;
  notifySmsHotLead: boolean | null;
  notifyDailyDigest: boolean | null;
  notifyWeeklyReport: boolean | null;
  notifyEscalationAlerts: boolean | null;
  escalationTarget: string | null;
  escalationMinutes: number | null;
  escalationNextAgentEnabled: boolean;
  escalationBusinessHoursOnly: boolean;
  reEngagementEnabled: boolean | null;
  reEngagementDays: number | null;
  messagingHoursStart: number | null;
  messagingHoursEnd: number | null;
  marketArea: string | null;
  cta: string | null;
  businessHours: string | null;
  specialties: string | null;
  assumeConsentForCrmImports: boolean;
  importConsentSource: string | null;
  importConsentOverride: boolean;
  commitmentSystemEnabled: boolean | null;
  claimTimeoutMinutes: number | null;
  agentCount: number | null;
  launchedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface RecentMessage {
  id: string;
  leadId: string;
  direction: string;
  body: string;
  fromNumber: string | null;
  toNumber: string | null;
  createdAt: string;
  leadPhone: string;
  leadName: string | null;
}

const STYLE_OPTIONS = [
  { value: "direct", label: "Direct", description: "Short, decisive, low fluff." },
  { value: "conversational", label: "Conversational", description: "Natural, friendly, balanced." },
  { value: "concierge", label: "Concierge", description: "Premium, high-touch, more guided." },
];

function identityFromBrokerage(b: BrokerageDetail | null) {
  return {
    name: b?.name ?? "",
    timezone: b?.timezone ?? "America/Chicago",
    marketArea: b?.marketArea ?? "",
    businessHours: b?.businessHours ?? "",
    specialties: b?.specialties ?? "",
    cta: b?.cta ?? "",
  };
}

function orchestratorFromBrokerage(b: BrokerageDetail | null) {
  return {
    aiProvider: b?.aiProvider ?? "openai",
    aiModel: b?.aiModel ?? "gpt-4o",
    conversationStyle: b?.conversationStyle ?? "conversational",
    aiSystemPrompt: b?.aiSystemPrompt ?? "",
    qualificationPrompt: b?.qualificationPrompt ?? "",
    firstMessageTemplate: b?.firstMessageTemplate ?? "",
    followUpTemplate: b?.followUpTemplate ?? "",
  };
}

function operationsFromBrokerage(b: BrokerageDetail | null) {
  return {
    routingMode: b?.routingMode ?? "round-robin",
    routingFallbackMode: b?.routingFallbackMode ?? "round-robin",
    escalationTarget: b?.escalationTarget ?? "",
    escalationMinutes: b?.escalationMinutes ?? 10,
    escalationNextAgentEnabled: b?.escalationNextAgentEnabled ?? false,
    escalationBusinessHoursOnly: b?.escalationBusinessHoursOnly ?? false,
    commitmentSystemEnabled: b?.commitmentSystemEnabled ?? true,
    claimTimeoutMinutes: b?.claimTimeoutMinutes ?? 10,
    reEngagementEnabled: b?.reEngagementEnabled ?? false,
    reEngagementDays: b?.reEngagementDays ?? 14,
    messagingHoursStart: b?.messagingHoursStart ?? 8,
    messagingHoursEnd: b?.messagingHoursEnd ?? 20,
  };
}

function complianceFromBrokerage(b: BrokerageDetail | null) {
  return {
    twilioMessagingServiceSid: b?.twilioMessagingServiceSid ?? "",
    assumeConsentForCrmImports: b?.assumeConsentForCrmImports ?? false,
    importConsentOverride: b?.importConsentOverride ?? false,
    importConsentSource: b?.importConsentSource ?? "",
  };
}

function notificationsFromBrokerage(b: BrokerageDetail | null) {
  return {
    notifyEmailNewLead: b?.notifyEmailNewLead ?? true,
    notifySmsHotLead: b?.notifySmsHotLead ?? true,
    notifyDailyDigest: b?.notifyDailyDigest ?? false,
    notifyWeeklyReport: b?.notifyWeeklyReport ?? false,
    notifyEscalationAlerts: b?.notifyEscalationAlerts ?? true,
  };
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "Never";
  return new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function statusTone(status: string | null) {
  if (status === "active") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (status === "trialing") return "bg-blue-50 text-blue-700 border-blue-200";
  if (status === "past_due") return "bg-amber-50 text-amber-700 border-amber-200";
  if (status === "canceled" || status === "inactive") return "bg-rose-50 text-rose-700 border-rose-200";
  return "bg-gray-50 text-gray-600 border-gray-200";
}

export default function BrokerageDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [brokerage, setBrokerage] = useState<BrokerageDetail | null>(null);
  const [messages, setMessages] = useState<RecentMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState<SaveSection | null>(null);
  const [saved, setSaved] = useState<SaveSection | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [identityForm, setIdentityForm] = useState(() => identityFromBrokerage(null));
  const [orchestratorForm, setOrchestratorForm] = useState(() => orchestratorFromBrokerage(null));
  const [operationsForm, setOperationsForm] = useState(() => operationsFromBrokerage(null));
  const [complianceForm, setComplianceForm] = useState(() => complianceFromBrokerage(null));
  const [notificationsForm, setNotificationsForm] = useState(() => notificationsFromBrokerage(null));

  const syncForms = useCallback((next: BrokerageDetail) => {
    setBrokerage(next);
    setIdentityForm(identityFromBrokerage(next));
    setOrchestratorForm(orchestratorFromBrokerage(next));
    setOperationsForm(operationsFromBrokerage(next));
    setComplianceForm(complianceFromBrokerage(next));
    setNotificationsForm(notificationsFromBrokerage(next));
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/owner/brokerages/${id}`, { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setLoadError(json?.error?.message ?? "Failed to load brokerage.");
        return;
      }
      syncForms(json.data.brokerage);
      setMessages(json.data.messages ?? []);
    } catch {
      setLoadError("Failed to connect to admin data.");
    } finally {
      setLoading(false);
    }
  }, [id, syncForms]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const savePatch = async (payload: Record<string, unknown>, section: SaveSection) => {
    setSaving(section);
    setSaved(null);
    setSaveError(null);
    try {
      const res = await fetch(`/api/owner/brokerages/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setSaveError(json?.error?.message ?? "Save failed.");
        return;
      }
      syncForms(json.data);
      setSaved(section);
      window.setTimeout(() => setSaved(null), 2000);
    } catch {
      setSaveError("Save failed.");
    } finally {
      setSaving(null);
    }
  };

  const togglePause = async (field: "messagingPaused" | "routingPaused") => {
    if (!brokerage) return;
    await savePatch({ [field]: !brokerage[field] }, "switches");
  };

  const setSubscriptionStatus = async (subscriptionStatus: string) => {
    await savePatch({ subscriptionStatus }, "billing");
  };

  const handleImpersonate = async () => {
    await fetch("/api/owner/impersonate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ brokerageId: id }),
    });
    router.push("/app/dashboard");
  };

  const healthItems = useMemo(() => {
    if (!brokerage) return [];
    return [
      {
        label: "Messaging",
        value: brokerage.messagingPaused ? "Paused" : "Active",
        tone: brokerage.messagingPaused ? "rose" : "emerald",
      },
      {
        label: "Routing",
        value: brokerage.routingPaused ? "Paused" : "Active",
        tone: brokerage.routingPaused ? "rose" : "emerald",
      },
      {
        label: "Commitments",
        value: operationsForm.commitmentSystemEnabled ? "On" : "Off",
        tone: operationsForm.commitmentSystemEnabled ? "emerald" : "amber",
      },
      {
        label: "SMS setup",
        value: brokerage.twilioMessagingServiceSid || brokerage.twilioFromNumber ? "Configured" : "Missing",
        tone: brokerage.twilioMessagingServiceSid || brokerage.twilioFromNumber ? "emerald" : "amber",
      },
    ];
  }, [brokerage, operationsForm.commitmentSystemEnabled]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8">
        <div className="rounded-lg border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
          <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
          Loading brokerage controls
        </div>
      </div>
    );
  }

  if (loadError || !brokerage) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8">
        <button
          onClick={() => router.push("/app/owner/brokerages")}
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Brokerages
        </button>
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
          {loadError ?? "Brokerage not found."}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 lg:px-6">
      <div className="rounded-lg border border-gray-200 bg-white">
        <div className="flex flex-col gap-4 border-b border-gray-100 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <button
              onClick={() => router.push("/app/owner/brokerages")}
              className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Brokerages
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-normal text-gray-950">
                {brokerage.name}
              </h1>
              <Badge className={statusTone(brokerage.subscriptionStatus)}>
                {brokerage.subscriptionStatus ?? "inactive"}
              </Badge>
              <Badge className="border-blue-200 bg-blue-50 text-blue-700">
                {brokerage.aiProvider ?? "openai"} / {brokerage.aiModel ?? "gpt-4o"}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-gray-500">
              Admin control room for orchestration, voice, messaging, routing, billing, and broker launch state.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={fetchData}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <RefreshCw className="h-4 w-4" />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleImpersonate}
              className="inline-flex items-center gap-1.5 rounded-md bg-gray-950 px-3 py-2 text-sm font-medium text-white hover:bg-gray-800"
            >
              <Eye className="h-4 w-4" />
              View as broker
            </button>
          </div>
        </div>

        <div className="grid gap-0 border-b border-gray-100 sm:grid-cols-2 lg:grid-cols-4">
          {healthItems.map((item) => (
            <div key={item.label} className="border-t border-gray-100 px-5 py-3 lg:border-t-0 lg:border-r last:lg:border-r-0">
              <p className="text-xs font-medium text-gray-500">{item.label}</p>
              <div className="mt-1 flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${dotTone(item.tone)}`} />
                <p className="text-sm font-semibold text-gray-950">{item.value}</p>
              </div>
            </div>
          ))}
        </div>

        {saveError && (
          <div className="border-b border-rose-100 bg-rose-50 px-5 py-3 text-sm text-rose-700">
            {saveError}
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <main className="space-y-5">
          <AdminSection
            icon={<Building2 className="h-4 w-4" />}
            title="Brokerage Profile"
            description="Market context that shapes lead copy, routing context, and admin reporting."
            action={
              <SaveButton
                saving={saving === "identity"}
                saved={saved === "identity"}
                onClick={() => savePatch(identityForm, "identity")}
              />
            }
          >
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Brokerage name">
                <input
                  value={identityForm.name}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, name: e.target.value }))}
                  className={inputClass}
                />
              </Field>
              <Field label="Timezone">
                <input
                  value={identityForm.timezone}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, timezone: e.target.value }))}
                  className={inputClass}
                />
              </Field>
              <Field label="Market area">
                <input
                  value={identityForm.marketArea}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, marketArea: e.target.value }))}
                  placeholder="Austin, Round Rock, Cedar Park"
                  className={inputClass}
                />
              </Field>
              <Field label="Business hours">
                <input
                  value={identityForm.businessHours}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, businessHours: e.target.value }))}
                  placeholder="Mon-Fri 8a-7p, Sat 9a-4p"
                  className={inputClass}
                />
              </Field>
              <Field label="Specialties">
                <input
                  value={identityForm.specialties}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, specialties: e.target.value }))}
                  placeholder="Luxury, relocation, first-time buyers"
                  className={inputClass}
                />
              </Field>
              <Field label="Default next-step CTA">
                <input
                  value={identityForm.cta}
                  onChange={(e) => setIdentityForm((p) => ({ ...p, cta: e.target.value }))}
                  placeholder="Book a quick callback with the right agent"
                  className={inputClass}
                />
              </Field>
            </div>
          </AdminSection>

          <AdminSection
            icon={<Brain className="h-4 w-4" />}
            title="Conversation Orchestrator"
            description="Controls the model, tone, prompts, and deterministic qualification behavior used by SMS and voice."
            action={
              <SaveButton
                saving={saving === "orchestrator"}
                saved={saved === "orchestrator"}
                onClick={() => savePatch(orchestratorForm, "orchestrator")}
              />
            }
          >
            <div className="grid gap-3 md:grid-cols-[220px_minmax(0,1fr)]">
              <Field label="AI provider">
                <select
                  value={orchestratorForm.aiProvider}
                  onChange={(e) =>
                    setOrchestratorForm((p) => ({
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
                  list="admin-model-options"
                  value={orchestratorForm.aiModel}
                  onChange={(e) => setOrchestratorForm((p) => ({ ...p, aiModel: e.target.value }))}
                  className={inputClass}
                />
                <datalist id="admin-model-options">
                  {(PROVIDER_MODELS[orchestratorForm.aiProvider] ?? []).map((model) => (
                    <option key={model} value={model} />
                  ))}
                </datalist>
              </Field>
            </div>

            <div className="grid gap-2 md:grid-cols-3">
              {STYLE_OPTIONS.map((style) => (
                <button
                  key={style.value}
                  type="button"
                  onClick={() => setOrchestratorForm((p) => ({ ...p, conversationStyle: style.value }))}
                  className={`rounded-lg border p-3 text-left transition ${
                    orchestratorForm.conversationStyle === style.value
                      ? "border-gray-950 bg-gray-950 text-white"
                      : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
                  }`}
                >
                  <p className="text-sm font-semibold">{style.label}</p>
                  <p className={`mt-1 text-xs ${orchestratorForm.conversationStyle === style.value ? "text-gray-300" : "text-gray-500"}`}>
                    {style.description}
                  </p>
                </button>
              ))}
            </div>

            <Field label="System prompt">
              <textarea
                value={orchestratorForm.aiSystemPrompt}
                onChange={(e) => setOrchestratorForm((p) => ({ ...p, aiSystemPrompt: e.target.value }))}
                placeholder="Optional system instructions for the AI assistant. The orchestrator still enforces required gates."
                className={`${inputClass} min-h-28 resize-y`}
              />
            </Field>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Qualification prompt">
                <textarea
                  value={orchestratorForm.qualificationPrompt}
                  onChange={(e) => setOrchestratorForm((p) => ({ ...p, qualificationPrompt: e.target.value }))}
                  placeholder="Extra qualification guidance for this brokerage."
                  className={`${inputClass} min-h-24 resize-y`}
                />
              </Field>
              <Field label="First message template">
                <textarea
                  value={orchestratorForm.firstMessageTemplate}
                  onChange={(e) => setOrchestratorForm((p) => ({ ...p, firstMessageTemplate: e.target.value }))}
                  placeholder="Optional first outbound SMS template."
                  className={`${inputClass} min-h-24 resize-y`}
                />
              </Field>
              <Field label="Follow-up template">
                <textarea
                  value={orchestratorForm.followUpTemplate}
                  onChange={(e) => setOrchestratorForm((p) => ({ ...p, followUpTemplate: e.target.value }))}
                  placeholder="Optional follow-up template."
                  className={`${inputClass} min-h-24 resize-y md:col-span-2`}
                />
              </Field>
            </div>
          </AdminSection>

          <AdminSection
            icon={<Mic2 className="h-4 w-4" />}
            title="Voice Runtime"
            description="The voice runtime is platform-wide — one Retell agent serves every brokerage, so it is managed at the platform level, not per brokerage."
          >
            <Link
              href="/app/owner/numbers"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-700 underline-offset-2 hover:text-gray-950 hover:underline"
            >
              Manage the platform voice in Voice And Phone
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </AdminSection>

          <AdminSection
            icon={<Route className="h-4 w-4" />}
            title="Routing, Commitments, And Nurture"
            description="Controls what happens after a qualified or committed lead needs an agent."
            action={
              <SaveButton
                saving={saving === "operations"}
                saved={saved === "operations"}
                onClick={() => savePatch(operationsForm, "operations")}
              />
            }
          >
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Routing mode">
                <select
                  value={operationsForm.routingMode}
                  onChange={(e) => setOperationsForm((p) => ({ ...p, routingMode: e.target.value }))}
                  className={inputClass}
                >
                  <option value="round-robin">Round robin</option>
                  <option value="broker-only">Broker only</option>
                  <option value="rules-based">Rules based</option>
                </select>
              </Field>
              <Field label="Fallback routing">
                <select
                  value={operationsForm.routingFallbackMode}
                  onChange={(e) => setOperationsForm((p) => ({ ...p, routingFallbackMode: e.target.value }))}
                  className={inputClass}
                >
                  <option value="round-robin">Round robin</option>
                  <option value="broker-only">Broker only</option>
                  <option value="rules-based">Rules based</option>
                </select>
              </Field>
              <Field label="Claim timeout minutes">
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={operationsForm.claimTimeoutMinutes}
                  onChange={(e) => setOperationsForm((p) => ({ ...p, claimTimeoutMinutes: Number(e.target.value) }))}
                  className={inputClass}
                />
              </Field>
              <Field label="Escalation target">
                <input
                  value={operationsForm.escalationTarget}
                  onChange={(e) => setOperationsForm((p) => ({ ...p, escalationTarget: e.target.value }))}
                  placeholder="owner@brokerage.com or +15555555555"
                  className={inputClass}
                />
              </Field>
              <Field label="Escalate after minutes">
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={operationsForm.escalationMinutes}
                  onChange={(e) => setOperationsForm((p) => ({ ...p, escalationMinutes: Number(e.target.value) }))}
                  className={inputClass}
                />
              </Field>
              <Field label="Re-engage after days">
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={operationsForm.reEngagementDays}
                  onChange={(e) => setOperationsForm((p) => ({ ...p, reEngagementDays: Number(e.target.value) }))}
                  className={inputClass}
                />
              </Field>
            </div>

            <div className="grid gap-2 md:grid-cols-2">
              <ToggleRow
                label="Commitment system"
                description="Create next-step tasks and proof when a lead commits."
                checked={operationsForm.commitmentSystemEnabled}
                onChange={(value) => setOperationsForm((p) => ({ ...p, commitmentSystemEnabled: value }))}
              />
              <ToggleRow
                label="Stale lead nurture"
                description="Resume follow-up when a lead goes quiet."
                checked={operationsForm.reEngagementEnabled}
                onChange={(value) => setOperationsForm((p) => ({ ...p, reEngagementEnabled: value }))}
              />
              <ToggleRow
                label="Escalate to next agent"
                description="Move accountability if the first agent does not respond."
                checked={operationsForm.escalationNextAgentEnabled}
                onChange={(value) => setOperationsForm((p) => ({ ...p, escalationNextAgentEnabled: value }))}
              />
              <ToggleRow
                label="Business-hours escalation"
                description="Only count escalation timers during working hours."
                checked={operationsForm.escalationBusinessHoursOnly}
                onChange={(value) => setOperationsForm((p) => ({ ...p, escalationBusinessHoursOnly: value }))}
              />
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Messaging start hour">
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={operationsForm.messagingHoursStart}
                  onChange={(e) => setOperationsForm((p) => ({ ...p, messagingHoursStart: Number(e.target.value) }))}
                  className={inputClass}
                />
              </Field>
              <Field label="Messaging end hour">
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={operationsForm.messagingHoursEnd}
                  onChange={(e) => setOperationsForm((p) => ({ ...p, messagingHoursEnd: Number(e.target.value) }))}
                  className={inputClass}
                />
              </Field>
            </div>
          </AdminSection>

          <AdminSection
            icon={<ShieldCheck className="h-4 w-4" />}
            title="Messaging And Compliance"
            description="A2P sending setup, CRM import consent posture, and outbound safety controls."
            action={
              <SaveButton
                saving={saving === "compliance"}
                saved={saved === "compliance"}
                onClick={() => savePatch(complianceForm, "compliance")}
              />
            }
          >
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_220px]">
              <Field label="Messaging Service SID">
                <input
                  value={complianceForm.twilioMessagingServiceSid}
                  onChange={(e) => setComplianceForm((p) => ({ ...p, twilioMessagingServiceSid: e.target.value }))}
                  placeholder="MGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                  className={`${inputClass} font-mono`}
                />
              </Field>
              <Field label="Imported consent source">
                <select
                  value={complianceForm.importConsentSource}
                  onChange={(e) => setComplianceForm((p) => ({ ...p, importConsentSource: e.target.value }))}
                  className={inputClass}
                >
                  <option value="">Not documented</option>
                  <option value="crm_legacy">CRM legacy</option>
                  <option value="broker_attestation">Broker attestation</option>
                  <option value="captured_at_signup">Captured at signup</option>
                  <option value="double_opt_in">Double opt-in</option>
                  <option value="other">Other</option>
                </select>
              </Field>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <ToggleRow
                label="Assume consent for CRM imports"
                description="Treat imported CRM leads as having prior consent."
                checked={complianceForm.assumeConsentForCrmImports}
                onChange={(value) => setComplianceForm((p) => ({ ...p, assumeConsentForCrmImports: value }))}
              />
              <ToggleRow
                label="Allow AI auto-engagement on imports"
                description="Requires a documented imported lead consent source."
                checked={complianceForm.importConsentOverride}
                onChange={(value) => setComplianceForm((p) => ({ ...p, importConsentOverride: value }))}
              />
            </div>
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              First SMS copy must still identify the AI assistant and include STOP opt-out language. This panel only controls whether imported leads can enter automation.
            </div>
          </AdminSection>
        </main>

        <aside className="space-y-5">
          <AdminSection
            icon={<SlidersHorizontal className="h-4 w-4" />}
            title="Live Switches"
            description="Immediate safety controls for this brokerage."
          >
            <button
              type="button"
              onClick={() => togglePause("messagingPaused")}
              className={`flex w-full items-center justify-between rounded-lg border px-3 py-3 text-sm font-semibold ${
                brokerage.messagingPaused
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700"
              }`}
            >
              <span className="inline-flex items-center gap-2">
                {brokerage.messagingPaused ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                Messaging {brokerage.messagingPaused ? "paused" : "active"}
              </span>
              {saving === "switches" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            </button>
            <button
              type="button"
              onClick={() => togglePause("routingPaused")}
              className={`flex w-full items-center justify-between rounded-lg border px-3 py-3 text-sm font-semibold ${
                brokerage.routingPaused
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700"
              }`}
            >
              <span className="inline-flex items-center gap-2">
                {brokerage.routingPaused ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                Routing {brokerage.routingPaused ? "paused" : "active"}
              </span>
              {saving === "switches" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            </button>
          </AdminSection>

          <AdminSection
            icon={<CreditCard className="h-4 w-4" />}
            title="Billing And Launch"
            description="Subscription state and launch readiness."
          >
            <div className="grid grid-cols-2 gap-2">
              <MiniMetric label="Plan" value={brokerage.plan === "pro" ? "Pro" : "Legacy"} />
              <MiniMetric label="Agents" value={String(brokerage.agentCount ?? 0)} />
              <MiniMetric label="Created" value={new Date(brokerage.createdAt).toLocaleDateString()} />
              <MiniMetric label="Launched" value={brokerage.launchedAt ? "Yes" : "No"} />
            </div>
            <Field label="Subscription status">
              <select
                value={brokerage.subscriptionStatus ?? "inactive"}
                onChange={(e) => setSubscriptionStatus(e.target.value)}
                className={inputClass}
              >
                <option value="active">active</option>
                <option value="trialing">trialing</option>
                <option value="past_due">past_due</option>
                <option value="inactive">inactive</option>
                <option value="canceled">canceled</option>
              </select>
            </Field>
            <div className="space-y-2 text-xs text-gray-500">
              <p>Stripe customer: {brokerage.stripeCustomerId ?? "none"}</p>
              <p>Stripe subscription: {brokerage.stripeSubscriptionId ?? "none"}</p>
              <p>Last updated: {formatDateTime(brokerage.updatedAt)}</p>
            </div>
          </AdminSection>

          <AdminSection
            icon={<Phone className="h-4 w-4" />}
            title="Phone And Tools"
            description="Operational tools for setup and QA."
          >
            <div className="space-y-2 text-sm">
              <InfoRow label="Assigned number" value={brokerage.twilioFromNumber ?? "Not assigned"} />
              <InfoRow label="Messaging SID" value={brokerage.twilioMessagingServiceSid ?? "Not set"} mono />
            </div>
            <div className="grid gap-2">
              <AdminLink href="/app/owner/numbers" icon={<Phone className="h-4 w-4" />} label="Manage numbers" />
              <AdminLink href="/app/owner/twilio" icon={<Gauge className="h-4 w-4" />} label="Business texting diagnostics" />
              <AdminLink href="/app/owner/qa" icon={<Wand2 className="h-4 w-4" />} label="Run QA simulation" />
              <AdminLink href="/app/owner/flags" icon={<UserRoundCog className="h-4 w-4" />} label="Feature flags" />
            </div>
          </AdminSection>

          <AdminSection
            icon={<MessageSquare className="h-4 w-4" />}
            title="Recent Message Trace"
            description="Last 20 messages for quick debugging."
          >
            <div className="max-h-[520px] divide-y divide-gray-100 overflow-y-auto rounded-md border border-gray-100">
              {messages.length === 0 ? (
                <div className="p-4 text-sm text-gray-500">No messages yet.</div>
              ) : (
                messages.map((message) => (
                  <div key={message.id} className="p-3">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        message.direction === "inbound" ? "text-blue-700" : "text-emerald-700"
                      }`}>
                        {message.direction === "inbound" ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                        {message.direction}
                      </span>
                      <span className="shrink-0 text-[11px] text-gray-400">{formatDateTime(message.createdAt)}</span>
                    </div>
                    <p className="text-xs font-medium text-gray-600">{message.leadName || message.leadPhone}</p>
                    <p className="mt-1 line-clamp-3 text-sm text-gray-700">{message.body}</p>
                  </div>
                ))
              )}
            </div>
          </AdminSection>
        </aside>
      </div>

      <AdminSection
        icon={<CalendarClock className="h-4 w-4" />}
        title="Notification Policy"
        description="Admin-level delivery controls for broker visibility and accountability."
        action={
          <SaveButton
            saving={saving === "notifications"}
            saved={saved === "notifications"}
            onClick={() => savePatch(notificationsForm, "notifications")}
          />
        }
      >
        <div className="grid gap-2 md:grid-cols-3">
          <ToggleRow
            label="Email on new lead"
            description="Notify owner when new leads arrive."
            checked={notificationsForm.notifyEmailNewLead}
            onChange={(value) => setNotificationsForm((p) => ({ ...p, notifyEmailNewLead: value }))}
          />
          <ToggleRow
            label="SMS for hot lead"
            description="Text agents or owner for high-priority opportunities."
            checked={notificationsForm.notifySmsHotLead}
            onChange={(value) => setNotificationsForm((p) => ({ ...p, notifySmsHotLead: value }))}
          />
          <ToggleRow
            label="Escalation alerts"
            description="Send alerts when agent follow-up is missed."
            checked={notificationsForm.notifyEscalationAlerts}
            onChange={(value) => setNotificationsForm((p) => ({ ...p, notifyEscalationAlerts: value }))}
          />
          <ToggleRow
            label="Daily digest"
            description="Daily proof summary."
            checked={notificationsForm.notifyDailyDigest}
            onChange={(value) => setNotificationsForm((p) => ({ ...p, notifyDailyDigest: value }))}
          />
          <ToggleRow
            label="Weekly report"
            description="Weekly conversion proof report."
            checked={notificationsForm.notifyWeeklyReport}
            onChange={(value) => setNotificationsForm((p) => ({ ...p, notifyWeeklyReport: value }))}
          />
        </div>
      </AdminSection>
    </div>
  );
}

function AdminSection({
  icon,
  title,
  description,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-gray-100 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-gray-50 text-gray-600">
            {icon}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-gray-950">{title}</h2>
            <p className="mt-0.5 text-xs leading-5 text-gray-500">{description}</p>
          </div>
        </div>
        {action}
      </div>
      <div className="space-y-4 p-4">{children}</div>
    </section>
  );
}

function SaveButton({
  onClick,
  saving,
  saved,
  disabled,
}: {
  onClick: () => void;
  saving: boolean;
  saved: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={saving || disabled}
      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-gray-950 px-3 text-sm font-medium text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
      {saving ? "Saving" : saved ? "Saved" : "Save"}
    </button>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1">
      <span className="text-xs font-medium text-gray-600">{label}</span>
      {children}
    </label>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`flex min-h-20 items-start justify-between gap-3 rounded-lg border p-3 text-left transition ${
        checked ? "border-emerald-200 bg-emerald-50/60" : "border-gray-200 bg-white hover:border-gray-300"
      }`}
    >
      <span>
        <span className="block text-sm font-semibold text-gray-950">{label}</span>
        <span className="mt-1 block text-xs leading-5 text-gray-500">{description}</span>
      </span>
      <span className={`mt-0.5 h-5 w-9 rounded-full p-0.5 transition ${checked ? "bg-emerald-600" : "bg-gray-300"}`}>
        <span className={`block h-4 w-4 rounded-full bg-white transition ${checked ? "translate-x-4" : "translate-x-0"}`} />
      </span>
    </button>
  );
}

function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2">
      <p className="text-[11px] font-medium text-gray-500">{label}</p>
      <p className="mt-1 truncate text-sm font-semibold text-gray-950">{value}</p>
    </div>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-gray-100 bg-gray-50 px-3 py-2">
      <span className="text-xs font-medium text-gray-500">{label}</span>
      <span className={`min-w-0 truncate text-right text-xs font-semibold text-gray-900 ${mono ? "font-mono" : ""}`}>
        {value}
      </span>
    </div>
  );
}

function AdminLink({ href, icon, label }: { href: string; icon: ReactNode; label: string }) {
  return (
    <Link
      href={href}
      className="flex items-center justify-between rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
    >
      <span className="inline-flex items-center gap-2">
        {icon}
        {label}
      </span>
      <ArrowUpRight className="h-3.5 w-3.5 text-gray-400" />
    </Link>
  );
}

function Badge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${className}`}>
      {children}
    </span>
  );
}

function dotTone(tone: string) {
  if (tone === "emerald") return "bg-emerald-500";
  if (tone === "rose") return "bg-rose-500";
  if (tone === "amber") return "bg-amber-500";
  return "bg-blue-500";
}

const inputClass =
  "w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-gray-400 focus:ring-2 focus:ring-gray-200";
