"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Bot,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  Flag,
  Gauge,
  Loader2,
  MessageSquareWarning,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  TestTubeDiagonal,
  UserPlus,
  Workflow,
  XCircle,
} from "lucide-react";
import { SEAT_PRICING } from "@/lib/marketingContent";

interface OverviewData {
  totalMrr: number;
  payingAccounts: number;
  proCount: number;
  activeBrokerages: number;
  trialingBrokerages: number;
  inactiveBrokerages: number;
  totalLeadsAllTime: number;
  leadsThisWeek: number;
  qualifiedThisWeek: number;
  qualificationRate: number;
}

interface BrokerageRow {
  id: string;
  name: string;
  plan: string;
  subscriptionStatus: string | null;
  twilioFromNumber: string | null;
  stripeCustomerId: string | null;
  trialEndDate: string | null;
  createdAt: string;
  ownerEmail: string | null;
  leadsTotal: number;
  leads7d: number;
  qualified7d: number;
}

interface SignupRow {
  id: string;
  name: string;
  plan: string;
  subscriptionStatus: string | null;
  createdAt: string;
  ownerEmail: string | null;
  hasActivity: boolean;
}

interface NotificationRow {
  id: number;
  leadId: string;
  recipientUserId: string | null;
  channel: string;
  status: string;
  errorMessage: string | null;
  subject: string | null;
  body: string | null;
  sentAt: string;
  leadName: string | null;
  leadPhone: string | null;
  recipientEmail: string | null;
  brokerageName: string | null;
}

interface HealthData {
  smsSentMonth: number;
  smsFailedDay: number;
  emailsSentMonth: number;
  emailsFailedDay: number;
  totalMessages: number;
  totalLeads: number;
  totalNotificationLogs: number;
}

interface DashboardData {
  overview: OverviewData;
  brokerages: BrokerageRow[];
  recentSignups: SignupRow[];
  notificationLogs: NotificationRow[];
  health: HealthData;
}

const EMPTY_DATA: DashboardData = {
  overview: {
    totalMrr: 0,
    payingAccounts: 0,
    proCount: 0,
    activeBrokerages: 0,
    trialingBrokerages: 0,
    inactiveBrokerages: 0,
    totalLeadsAllTime: 0,
    leadsThisWeek: 0,
    qualifiedThisWeek: 0,
    qualificationRate: 0,
  },
  brokerages: [],
  recentSignups: [],
  notificationLogs: [],
  health: {
    smsSentMonth: 0,
    smsFailedDay: 0,
    emailsSentMonth: 0,
    emailsFailedDay: 0,
    totalMessages: 0,
    totalLeads: 0,
    totalNotificationLogs: 0,
  },
};

const adminTools = [
  {
    title: "Brokerage Controls",
    description: "Manage accounts, impersonate, pause messaging, and tune each brokerage.",
    href: "/app/owner/brokerages",
    icon: <Building2 className="h-4 w-4" />,
    tone: "blue",
  },
  {
    title: "Orchestrator Settings",
    description: "Edit AI provider, model, prompts, tone, qualification copy, and first-message behavior.",
    href: "/app/owner/orchestrator",
    icon: <Workflow className="h-4 w-4" />,
    tone: "emerald",
  },
  {
    title: "Voice And Phone",
    description: "Review assigned numbers, voice webhooks, and Retell voice runtime setup.",
    href: "/app/owner/numbers",
    icon: <Phone className="h-4 w-4" />,
    tone: "amber",
  },
  {
    title: "Business Texting",
    description: "Check Messaging Services, A2P setup, credentials, test sends, and failures.",
    href: "/app/owner/twilio",
    icon: <ShieldCheck className="h-4 w-4" />,
    tone: "rose",
  },
  {
    title: "QA Lab",
    description: "Simulate leads, test conversation logic, and verify launch-critical flows.",
    href: "/app/owner/qa",
    icon: <TestTubeDiagonal className="h-4 w-4" />,
    tone: "blue",
  },
  {
    title: "Feature Flags",
    description: "Enable controlled rollout behavior by brokerage.",
    href: "/app/owner/flags",
    icon: <Flag className="h-4 w-4" />,
    tone: "gray",
  },
];

export default function AdminDashboard() {
  const [data, setData] = useState<DashboardData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createModal, setCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({ name: "", ownerEmail: "", plan: "pro", twilioFromNumber: "" });
  const [creating, setCreating] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [bootstrapResult, setBootstrapResult] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/owner/dashboard", { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success) {
        setData(json.data);
      } else {
        setData(EMPTY_DATA);
        setError(json?.error?.message ?? "Admin data is unavailable.");
      }
    } catch {
      setData(EMPTY_DATA);
      setError("Admin data is unavailable.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const failedNotifications = useMemo(
    () => data.notificationLogs.filter((log) => log.status === "failed").slice(0, 5),
    [data.notificationLogs],
  );

  const handleBootstrap = async () => {
    setBootstrapping(true);
    setBootstrapResult(null);
    try {
      const res = await fetch("/api/owner/bootstrap", { method: "POST", credentials: "include" });
      const json = await res.json().catch(() => ({}));
      setBootstrapResult(json.message ?? json.error ?? "Done");
      if (json.success) setTimeout(fetchData, 1000);
    } finally {
      setBootstrapping(false);
    }
  };

  const handleCreateBrokerage = async () => {
    if (!createForm.name.trim() || !createForm.ownerEmail.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/owner/brokerages/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(createForm),
      });
      const json = await res.json().catch(() => ({}));
      if (json.success) {
        setCreateModal(false);
        setCreateForm({ name: "", ownerEmail: "", plan: "pro", twilioFromNumber: "" });
        fetchData();
      } else {
        setError(json?.error?.message ?? json?.error ?? "Failed to create brokerage.");
      }
    } catch {
      setError("Failed to create brokerage.");
    } finally {
      setCreating(false);
    }
  };

  const handleImpersonate = async (brokerageId: string) => {
    const res = await fetch("/api/owner/impersonate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ brokerageId }),
    });
    if (res.ok) window.location.href = "/app/dashboard";
  };

  const handleExportCsv = () => {
    const headers = ["Name", "Owner Email", "Plan", "Status", "MRR", "Leads Total", "Leads 7d", "Qualified 7d", "Joined"];
    const rows = data.brokerages.map((b) => [
      b.name,
      b.ownerEmail ?? "",
      b.plan === "pro" ? "Pro" : "Legacy",
      b.subscriptionStatus ?? "inactive",
      getMrr(b.plan, b.subscriptionStatus),
      b.leadsTotal,
      b.leads7d,
      b.qualified7d,
      formatDate(b.createdAt),
    ]);
    const csv = [headers, ...rows].map((row) => row.map((cell) => `"${cell}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `leadhandler-brokerages-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const { overview, health } = data;

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 lg:px-6">
      <header className="rounded-lg border border-gray-200 bg-white">
        <div className="flex flex-col gap-4 border-b border-gray-100 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-600">
              <Activity className="h-3.5 w-3.5" />
              Platform operator console
            </div>
            <h1 className="text-2xl font-semibold tracking-normal text-gray-950">Admin Console</h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-gray-500">
              Manage brokerages, orchestration, voice, business texting, QA, launch controls, and platform health from one place.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={fetchData}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Download className="h-4 w-4" />
              Export
            </button>
            <button
              type="button"
              onClick={() => setCreateModal(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-gray-950 px-3 py-2 text-sm font-medium text-white hover:bg-gray-800"
            >
              <Plus className="h-4 w-4" />
              New brokerage
            </button>
          </div>
        </div>

        <div className="grid border-b border-gray-100 sm:grid-cols-2 lg:grid-cols-5">
          <Metric label="Monthly revenue" value={`$${overview.totalMrr.toLocaleString()}`} />
          <Metric label="Active accounts" value={String(overview.activeBrokerages)} />
          <Metric label="Trialing" value={String(overview.trialingBrokerages)} />
          <Metric label="Leads this week" value={String(overview.leadsThisWeek)} />
          <Metric label="Qualified rate" value={`${overview.qualificationRate}%`} />
        </div>

        {error && (
          <div className="border-b border-amber-100 bg-amber-50 px-5 py-3 text-sm text-amber-800">
            {error} The interface is still available, but live counts may be empty.
          </div>
        )}

        {overview.totalMrr === 0 && overview.activeBrokerages === 0 && !loading && (
          <div className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-gray-950">Admin access setup</p>
              <p className="text-xs text-gray-500">Activate the super-admin bootstrap if owner tools are blocked in this environment.</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleBootstrap}
                disabled={bootstrapping}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {bootstrapping ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                Activate admin
              </button>
              {bootstrapResult && <span className="text-xs text-amber-700">{bootstrapResult}</span>}
            </div>
          </div>
        )}
      </header>

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {adminTools.map((tool) => (
          <ToolCard key={tool.title} {...tool} />
        ))}
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="rounded-lg border border-gray-200 bg-white">
          <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-gray-950">Brokerage Control Queue</h2>
              <p className="text-xs text-gray-500">Open a brokerage to tune orchestrator, voice, routing, messaging, and compliance.</p>
            </div>
            <Link href="/app/owner/brokerages" className="text-xs font-semibold text-gray-700 hover:text-gray-950">
              View all
            </Link>
          </div>
          <div className="divide-y divide-gray-100">
            {loading ? (
              <div className="p-6 text-center text-sm text-gray-500">
                <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                Loading brokerages
              </div>
            ) : data.brokerages.length === 0 ? (
              <div className="p-8 text-center">
                <Building2 className="mx-auto h-7 w-7 text-gray-300" />
                <p className="mt-2 text-sm font-semibold text-gray-950">No brokerages yet</p>
                <p className="mt-1 text-xs text-gray-500">Create the first brokerage to start configuring LeadHandler.</p>
              </div>
            ) : (
              data.brokerages.slice(0, 8).map((brokerage) => (
                <BrokerageQueueRow
                  key={brokerage.id}
                  brokerage={brokerage}
                  onImpersonate={() => handleImpersonate(brokerage.id)}
                />
              ))
            )}
          </div>
        </section>

        <aside className="space-y-5">
          <section className="rounded-lg border border-gray-200 bg-white">
            <div className="border-b border-gray-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-gray-950">Platform Signals</h2>
              <p className="text-xs text-gray-500">Operational health that affects launch trust.</p>
            </div>
            <div className="space-y-2 p-4">
              <SignalRow
                icon={<CheckCircle2 className="h-4 w-4" />}
                label="Messages this month"
                value={health.smsSentMonth.toLocaleString()}
                tone="emerald"
              />
              <SignalRow
                icon={health.smsFailedDay > 0 ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                label="SMS failures today"
                value={String(health.smsFailedDay)}
                tone={health.smsFailedDay > 0 ? "rose" : "emerald"}
              />
              <SignalRow
                icon={<MessageSquareWarning className="h-4 w-4" />}
                label="Email failures today"
                value={String(health.emailsFailedDay)}
                tone={health.emailsFailedDay > 0 ? "amber" : "emerald"}
              />
              <SignalRow
                icon={<Bot className="h-4 w-4" />}
                label="All-time leads"
                value={health.totalLeads.toLocaleString()}
                tone="blue"
              />
            </div>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white">
            <div className="border-b border-gray-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-gray-950">Recent Failures</h2>
              <p className="text-xs text-gray-500">Delivery problems to inspect first.</p>
            </div>
            <div className="divide-y divide-gray-100">
              {failedNotifications.length === 0 ? (
                <div className="p-4 text-sm text-gray-500">No recent failed notifications.</div>
              ) : (
                failedNotifications.map((log) => (
                  <div key={log.id} className="p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-gray-950">{log.brokerageName ?? "Unknown brokerage"}</p>
                      <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700">
                        {log.channel}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-gray-500">{log.errorMessage ?? log.body ?? "Failed notification"}</p>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white">
            <div className="border-b border-gray-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-gray-950">Owner Tools</h2>
              <p className="text-xs text-gray-500">Utilities for search, testing, and controlled reset work.</p>
            </div>
            <div className="grid gap-2 p-4">
              <AdminLink href="/app/owner/search" icon={<Search className="h-4 w-4" />} label="Search leads" />
              <AdminLink href="/app/owner/testing" icon={<TestTubeDiagonal className="h-4 w-4" />} label="Testing console" />
              <AdminLink href="/app/owner/factory-reset" icon={<Gauge className="h-4 w-4" />} label="Factory reset" />
              <AdminLink href="/app/owner/brokerages" icon={<CreditCard className="h-4 w-4" />} label="Billing and brokerage list" />
            </div>
          </section>
        </aside>
      </div>

      {createModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-md rounded-lg border border-gray-200 bg-white shadow-xl">
            <div className="border-b border-gray-100 px-5 py-4">
              <h3 className="text-base font-semibold text-gray-950">Create Brokerage</h3>
              <p className="mt-1 text-xs text-gray-500">Provision a brokerage, owner, plan, and optional sending number.</p>
            </div>
            <div className="space-y-3 p-5">
              <Field label="Brokerage name">
                <input
                  value={createForm.name}
                  onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Premier Realty Group"
                  className={inputClass}
                />
              </Field>
              <Field label="Owner email">
                <input
                  type="email"
                  value={createForm.ownerEmail}
                  onChange={(e) => setCreateForm((p) => ({ ...p, ownerEmail: e.target.value }))}
                  placeholder="owner@example.com"
                  className={inputClass}
                />
              </Field>
              <Field label="Plan">
                <select
                  value={createForm.plan}
                  onChange={(e) => setCreateForm((p) => ({ ...p, plan: e.target.value }))}
                  className={inputClass}
                >
                  <option value="pro">LeadHandler Pro (${SEAT_PRICING.baseFee.toLocaleString()}/mo base)</option>
                </select>
              </Field>
              <Field label="Sending number (optional)">
                <input
                  value={createForm.twilioFromNumber}
                  onChange={(e) => setCreateForm((p) => ({ ...p, twilioFromNumber: e.target.value }))}
                  placeholder="+15555555555"
                  className={inputClass}
                />
              </Field>
            </div>
            <div className="flex gap-2 border-t border-gray-100 px-5 py-4">
              <button
                type="button"
                onClick={() => setCreateModal(false)}
                className="flex-1 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateBrokerage}
                disabled={creating || !createForm.name.trim() || !createForm.ownerEmail.trim()}
                className="flex-1 rounded-md bg-gray-950 px-3 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
              >
                {creating ? "Creating" : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BrokerageQueueRow({
  brokerage,
  onImpersonate,
}: {
  brokerage: BrokerageRow;
  onImpersonate: () => void;
}) {
  const qualifiedRate = brokerage.leads7d > 0 ? Math.round((brokerage.qualified7d / brokerage.leads7d) * 100) : 0;

  return (
    <div className="grid gap-3 px-4 py-3 hover:bg-gray-50/70 lg:grid-cols-[minmax(220px,1fr)_120px_120px_170px] lg:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-semibold text-gray-950">{brokerage.name}</p>
          <StatusBadge status={brokerage.subscriptionStatus} />
        </div>
        <p className="mt-1 truncate text-xs text-gray-500">
          {brokerage.ownerEmail ?? "No owner email"} · joined {formatDate(brokerage.createdAt)}
        </p>
      </div>
      <div>
        <p className="text-xs font-medium text-gray-500">7d leads</p>
        <p className="text-sm font-semibold text-gray-950">{brokerage.leads7d}</p>
      </div>
      <div>
        <p className="text-xs font-medium text-gray-500">Qualified</p>
        <p className="text-sm font-semibold text-gray-950">{qualifiedRate}%</p>
      </div>
      <div className="flex gap-2 lg:justify-end">
        <button
          type="button"
          onClick={onImpersonate}
          className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
        >
          <Eye className="h-3.5 w-3.5" />
          View
        </button>
        <Link
          href={`/app/owner/brokerages/${brokerage.id}`}
          className="inline-flex items-center gap-1.5 rounded-md bg-gray-950 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-gray-800"
        >
          Controls
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}

function ToolCard({
  title,
  description,
  href,
  icon,
  tone,
}: {
  title: string;
  description: string;
  href: string;
  icon: ReactNode;
  tone: string;
}) {
  return (
    <Link href={href} className="group rounded-lg border border-gray-200 bg-white p-4 transition hover:border-gray-300 hover:bg-gray-50/60">
      <div className="flex items-start justify-between gap-3">
        <div className={`flex h-8 w-8 items-center justify-center rounded-md ${toolTone(tone)}`}>
          {icon}
        </div>
        <ArrowUpRight className="h-4 w-4 text-gray-300 transition group-hover:text-gray-600" />
      </div>
      <h2 className="mt-3 text-sm font-semibold text-gray-950">{title}</h2>
      <p className="mt-1 text-xs leading-5 text-gray-500">{description}</p>
    </Link>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-t border-gray-100 px-5 py-3 sm:border-r sm:last:border-r-0 lg:border-t-0">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-gray-950">{value}</p>
    </div>
  );
}

function SignalRow({
  icon,
  label,
  value,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  tone: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-gray-100 bg-gray-50 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <span className={signalTone(tone)}>{icon}</span>
        <span className="truncate text-sm font-medium text-gray-700">{label}</span>
      </div>
      <span className="text-sm font-semibold text-gray-950">{value}</span>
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

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-gray-600">{label}</span>
      {children}
    </label>
  );
}

function StatusBadge({ status }: { status: string | null }) {
  const tone =
    status === "active"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : status === "trialing"
        ? "border-blue-200 bg-blue-50 text-blue-700"
        : status === "past_due"
          ? "border-amber-200 bg-amber-50 text-amber-700"
          : "border-rose-200 bg-rose-50 text-rose-700";

  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`}>
      {status ?? "inactive"}
    </span>
  );
}

function getMrr(plan: string, status: string | null) {
  if (plan === "pro" && status === "active") return SEAT_PRICING.baseFee;
  return 0;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function toolTone(tone: string) {
  if (tone === "emerald") return "bg-emerald-50 text-emerald-700";
  if (tone === "amber") return "bg-amber-50 text-amber-700";
  if (tone === "rose") return "bg-rose-50 text-rose-700";
  if (tone === "blue") return "bg-blue-50 text-blue-700";
  return "bg-gray-100 text-gray-700";
}

function signalTone(tone: string) {
  if (tone === "emerald") return "text-emerald-600";
  if (tone === "amber") return "text-amber-600";
  if (tone === "rose") return "text-rose-600";
  return "text-blue-600";
}

const inputClass =
  "w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-gray-400 focus:ring-2 focus:ring-gray-200";
