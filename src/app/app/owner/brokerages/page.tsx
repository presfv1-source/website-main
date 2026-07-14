"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Eye,
  Loader2,
  Pause,
  Phone,
  Play,
  RefreshCw,
  Search,
  TestTubeDiagonal,
  UserPlus,
  XCircle,
} from "lucide-react";

interface Brokerage {
  id: string;
  name: string;
  plan: string;
  subscriptionStatus: string | null;
  twilioFromNumber: string | null;
  messagingPaused: boolean;
  routingPaused: boolean;
  stripeCustomerId: string | null;
  createdAt: string;
  lastActivityTime: string | null;
}

function formatTimeAgo(dateStr: string | null): string {
  if (!dateStr) return "Never";
  const diff = Date.now() - new Date(dateStr).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function OwnerBrokeragesPage() {
  const [brokerages, setBrokerages] = useState<Brokerage[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [error, setError] = useState<string | null>(null);

  const fetchBrokerages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/owner/brokerages", { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success) {
        setBrokerages(json.data);
      } else {
        setError(json?.error?.message ?? "Failed to load brokerages.");
      }
    } catch {
      setError("Failed to load brokerages.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBrokerages();
  }, [fetchBrokerages]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return brokerages.filter((brokerage) => {
      const status = brokerage.subscriptionStatus ?? "inactive";
      const matchesStatus = statusFilter === "all" || status === statusFilter;
      const matchesQuery =
        q.length === 0 ||
        brokerage.name.toLowerCase().includes(q) ||
        (brokerage.twilioFromNumber ?? "").toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [brokerages, query, statusFilter]);

  const togglePause = async (id: string, field: "messagingPaused" | "routingPaused", current: boolean) => {
    await fetch(`/api/owner/brokerages/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ [field]: !current }),
    });
    fetchBrokerages();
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

  const activeCount = brokerages.filter((b) => b.subscriptionStatus === "active").length;
  const pausedMessagingCount = brokerages.filter((b) => b.messagingPaused).length;
  const pausedRoutingCount = brokerages.filter((b) => b.routingPaused).length;

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 lg:px-6">
      <header className="rounded-lg border border-gray-200 bg-white">
        <div className="flex flex-col gap-4 border-b border-gray-100 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <Link href="/app/owner" className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-900">
              <ArrowLeft className="h-3.5 w-3.5" />
              Admin Console
            </Link>
            <h1 className="text-2xl font-semibold tracking-normal text-gray-950">Brokerage Controls</h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-gray-500">
              Manage account status, live pause switches, phone setup, and per-brokerage control rooms.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={fetchBrokerages}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Refresh
            </button>
            <Link
              href="/app/owner/testing"
              className="inline-flex items-center gap-1.5 rounded-md bg-gray-950 px-3 py-2 text-sm font-medium text-white hover:bg-gray-800"
            >
              <TestTubeDiagonal className="h-4 w-4" />
              Testing console
            </Link>
          </div>
        </div>
        <div className="grid border-b border-gray-100 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="Total brokerages" value={String(brokerages.length)} />
          <Metric label="Active" value={String(activeCount)} />
          <Metric label="Messaging paused" value={String(pausedMessagingCount)} />
          <Metric label="Routing paused" value={String(pausedRoutingCount)} />
        </div>
        {error && <div className="border-b border-amber-100 bg-amber-50 px-5 py-3 text-sm text-amber-800">{error}</div>}
      </header>

      <GrantTestAccessPanel onGranted={fetchBrokerages} />

      <section className="rounded-lg border border-gray-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-gray-100 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-gray-950">Brokerage Work Queue</h2>
            <p className="text-xs text-gray-500">Open controls to change orchestrator, voice, messaging, routing, billing, and compliance settings.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search brokerage or number"
                className="h-9 w-full rounded-md border border-gray-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-gray-400 focus:ring-2 focus:ring-gray-200 sm:w-72"
              />
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-md border border-gray-200 bg-white px-3 text-sm outline-none focus:border-gray-400 focus:ring-2 focus:ring-gray-200"
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="trialing">Trialing</option>
              <option value="past_due">Past due</option>
              <option value="inactive">Inactive</option>
              <option value="canceled">Canceled</option>
            </select>
          </div>
        </div>

        <div className="divide-y divide-gray-100">
          {loading ? (
            <div className="p-8 text-center text-sm text-gray-500">
              <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
              Loading brokerages
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center">
              <Building2 className="mx-auto h-8 w-8 text-gray-300" />
              <p className="mt-2 text-sm font-semibold text-gray-950">No brokerages match this view</p>
              <p className="mt-1 text-xs text-gray-500">Clear the search or change the status filter.</p>
            </div>
          ) : (
            filtered.map((brokerage) => (
              <BrokerageRow
                key={brokerage.id}
                brokerage={brokerage}
                onTogglePause={togglePause}
                onImpersonate={() => handleImpersonate(brokerage.id)}
              />
            ))
          )}
        </div>
      </section>
    </div>
  );
}

function GrantTestAccessPanel({ onGranted }: { onGranted: () => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [resetOnboarding, setResetOnboarding] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resettingSelf, setResettingSelf] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const resetMyOnboarding = async () => {
    setResettingSelf(true);
    setResult(null);
    try {
      const res = await fetch("/api/owner/me/reset-onboarding", {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (json?.success) {
        setResult({ ok: true, message: "Your onboarding was reset. Redirecting." });
        onGranted();
        setTimeout(() => {
          window.location.href = json.data?.redirectTo ?? "/app/onboarding";
        }, 600);
      } else {
        setResult({ ok: false, message: json?.error?.message ?? "Failed to reset onboarding." });
      }
    } catch {
      setResult({ ok: false, message: "Failed to reset onboarding." });
    } finally {
      setResettingSelf(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    setResult(null);
    try {
      const res = await fetch("/api/owner/brokerages/grant-test-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: email.trim(),
          brokerageName: name.trim() || undefined,
          resetOnboarding,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (json?.success) {
        setResult({ ok: true, message: json.data?.note ?? "Access granted." });
        setEmail("");
        setName("");
        onGranted();
      } else {
        setResult({ ok: false, message: json?.error?.message ?? "Failed to grant access." });
      }
    } catch {
      setResult({ ok: false, message: "Failed to grant access." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-lg border border-gray-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-gray-100 px-4 py-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-700">
            <UserPlus className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-gray-950">Grant Test Broker Access</h2>
            <p className="mt-0.5 text-xs leading-5 text-gray-500">
              Create or unlock a test brokerage without Stripe and optionally reset onboarding.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={resetMyOnboarding}
          disabled={resettingSelf}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {resettingSelf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Reset my onboarding
        </button>
      </div>
      <form onSubmit={submit} className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
        <Field label="User email">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tester@example.com"
            className={inputClass}
          />
        </Field>
        <Field label="Brokerage name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Test Brokerage"
            className={inputClass}
          />
        </Field>
        <button
          type="submit"
          disabled={submitting || !email.trim()}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-gray-950 px-4 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
          Grant
        </button>
        <label className="inline-flex items-center gap-2 text-xs text-gray-600 lg:col-span-3">
          <input
            type="checkbox"
            checked={resetOnboarding}
            onChange={(e) => setResetOnboarding(e.target.checked)}
            className="rounded border-gray-300"
          />
          Reset onboarding for this user
        </label>
      </form>
      {result && (
        <div className={`border-t px-4 py-3 text-xs ${result.ok ? "border-emerald-100 bg-emerald-50 text-emerald-700" : "border-rose-100 bg-rose-50 text-rose-700"}`}>
          {result.message}
        </div>
      )}
    </section>
  );
}

function BrokerageRow({
  brokerage,
  onTogglePause,
  onImpersonate,
}: {
  brokerage: Brokerage;
  onTogglePause: (id: string, field: "messagingPaused" | "routingPaused", current: boolean) => void;
  onImpersonate: () => void;
}) {
  return (
    <div className="grid gap-3 px-4 py-3 hover:bg-gray-50/70 xl:grid-cols-[minmax(240px,1fr)_180px_170px_170px_220px] xl:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-semibold text-gray-950">{brokerage.name}</p>
          <StatusBadge status={brokerage.subscriptionStatus} />
          <PlanBadge plan={brokerage.plan} />
        </div>
        <p className="mt-1 truncate text-xs text-gray-500">Created {new Date(brokerage.createdAt).toLocaleDateString()}</p>
      </div>
      <InfoPill icon={<Phone className="h-3.5 w-3.5" />} value={brokerage.twilioFromNumber ?? "No number"} muted={!brokerage.twilioFromNumber} />
      <StatusButton
        active={!brokerage.messagingPaused}
        activeLabel="Messaging active"
        inactiveLabel="Messaging paused"
        onClick={() => onTogglePause(brokerage.id, "messagingPaused", brokerage.messagingPaused)}
      />
      <StatusButton
        active={!brokerage.routingPaused}
        activeLabel="Routing active"
        inactiveLabel="Routing paused"
        onClick={() => onTogglePause(brokerage.id, "routingPaused", brokerage.routingPaused)}
      />
      <div className="flex flex-wrap items-center gap-2 xl:justify-end">
        <span className="mr-auto text-xs text-gray-500 xl:mr-0">Last activity {formatTimeAgo(brokerage.lastActivityTime)}</span>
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

function StatusButton({
  active,
  activeLabel,
  inactiveLabel,
  onClick,
}: {
  active: boolean;
  activeLabel: string;
  inactiveLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex w-fit items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold ${
        active
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : "border-rose-200 bg-rose-50 text-rose-700"
      }`}
    >
      {active ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
      {active ? activeLabel : inactiveLabel}
    </button>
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

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-gray-600">{label}</span>
      {children}
    </label>
  );
}

function InfoPill({ icon, value, muted }: { icon: ReactNode; value: string; muted?: boolean }) {
  return (
    <span className={`inline-flex w-fit items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium ${
      muted ? "border-gray-200 bg-gray-50 text-gray-500" : "border-blue-200 bg-blue-50 text-blue-700"
    }`}>
      {icon}
      {value}
    </span>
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

function PlanBadge({ plan }: { plan: string }) {
  return (
    <span className="inline-flex items-center rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-semibold text-gray-600">
      {plan === "pro" ? "Pro" : "Legacy"}
    </span>
  );
}

const inputClass =
  "w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-gray-400 focus:ring-2 focus:ring-gray-200";
