"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Loader2,
  Send,
  ExternalLink,
  RefreshCw,
  AlertTriangle,
} from "lucide-react";

interface HealthCheck {
  key: string;
  label: string;
  ok: boolean;
  note: string;
  action?: string | null;
}

interface Brokerage {
  id: string;
  name: string;
  twilioFromNumber: string | null;
  subscriptionStatus: string | null;
  messagingPaused: boolean | null;
}

const SCENARIOS: { label: string; body: string }[] = [
  { label: "Hot buyer", body: "Hi! Saw your listing on Zillow — is it still available? Pre-approved up to $650k, want to see this weekend." },
  { label: "Curious seller", body: "Thinking about selling my house in Plano. What's it worth right now?" },
  { label: "Tire-kicker", body: "Just looking around for now, no rush." },
  { label: "Urgent / relocating", body: "Need to move from Dallas to Frisco in the next 30 days. Cash buyer." },
  { label: "Vague reply", body: "ok" },
  { label: "Opt out (STOP)", body: "STOP" },
];

export default function TestingConsolePage() {
  const [health, setHealth] = useState<HealthCheck[] | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);

  const [brokerages, setBrokerages] = useState<Brokerage[]>([]);
  const [brokerageId, setBrokerageId] = useState<string>("");
  const [fromPhone, setFromPhone] = useState<string>("+15551234567");
  const [body, setBody] = useState<string>(SCENARIOS[0].body);

  const [spawning, setSpawning] = useState(false);
  const [spawnResult, setSpawnResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const selectedBrokerage = useMemo(
    () => brokerages.find((b) => b.id === brokerageId) ?? null,
    [brokerages, brokerageId],
  );

  async function loadHealth() {
    setHealthLoading(true);
    try {
      const res = await fetch("/api/owner/qa/health");
      const json = await res.json();
      if (res.ok && json.success) setHealth(json.data.checks);
    } finally {
      setHealthLoading(false);
    }
  }

  async function loadBrokerages() {
    const res = await fetch("/api/owner/brokerages");
    const json = await res.json();
    if (res.ok && json.success) {
      const list: Brokerage[] = json.data ?? [];
      setBrokerages(list);
      if (!brokerageId && list.length > 0) {
        const withNumber = list.find((b) => !!b.twilioFromNumber) ?? list[0];
        setBrokerageId(withNumber.id);
      }
    }
  }

  useEffect(() => {
    loadHealth();
    loadBrokerages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function spawnInbound() {
    if (!brokerageId || !body.trim() || !fromPhone.trim()) return;
    setSpawning(true);
    setSpawnResult(null);
    try {
      const res = await fetch("/api/owner/qa/spawn-inbound", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brokerageId, fromPhone, body }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setSpawnResult({
          ok: true,
          msg: `Lead spawned. Check Leads for ${selectedBrokerage?.name}.`,
        });
      } else {
        setSpawnResult({ ok: false, msg: json.error || "Failed to spawn lead" });
      }
    } catch (e) {
      setSpawnResult({ ok: false, msg: e instanceof Error ? e.message : "Request failed" });
    } finally {
      setSpawning(false);
    }
  }

  async function impersonateAndOpen(path: string) {
    if (!brokerageId) return;
    try {
      const res = await fetch("/api/owner/impersonate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brokerageId }),
      });
      if (res.ok) {
        window.open(path, "_blank");
      } else {
        const j = await res.json().catch(() => ({}));
        setSpawnResult({ ok: false, msg: j.error?.message || "Impersonation failed" });
      }
    } catch {
      setSpawnResult({ ok: false, msg: "Impersonation failed" });
    }
  }

  return (
    <div className="mx-auto max-w-5xl p-6 space-y-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <Link
            href="/app/owner"
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Admin Console
          </Link>
          <h1 className="text-2xl font-semibold tracking-normal text-gray-950 flex items-center gap-2">
            <Activity className="w-6 h-6 text-gray-400" />
            Testing Console
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Drive every flow as if you were a broker. Spawn fake inbound leads, switch into any
            brokerage, and verify integrations at a glance.
          </p>
        </div>
      </header>

      {/* Integration Health */}
      <section className="rounded-lg border bg-card p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Integration health</h2>
          <button
            onClick={loadHealth}
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
        {!health ? (
          <div className="text-sm text-muted-foreground py-6 text-center">Loading…</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {health.map((c) => (
              <div
                key={c.key}
                className={`flex items-start gap-3 rounded-md border p-3 ${
                  c.ok ? "border-green-200 bg-green-50/40" : "border-red-200 bg-red-50/40"
                }`}
              >
                {c.ok ? (
                  <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-medium">{c.label}</div>
                  <div className="text-xs text-muted-foreground">{c.note}</div>
                  {!c.ok && c.action ? (
                    <div className="mt-1 text-xs font-medium text-red-700">Next action: {c.action}</div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Spawn fake inbound */}
      <section className="rounded-lg border bg-card p-5 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Spawn fake inbound lead</h2>
          <p className="text-xs text-muted-foreground mt-1">
            Runs the full pipeline (AI reply, scoring, routing, notifications) on a real lead row.
            Use it for repeatable QA; verify current handset-delivery readiness in Business Texting diagnostics.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Brokerage
            </label>
            <select
              value={brokerageId}
              onChange={(e) => setBrokerageId(e.target.value)}
              className="w-full rounded-md border px-3 py-2 text-sm bg-background"
            >
              {brokerages.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} {b.twilioFromNumber ? `· ${b.twilioFromNumber}` : "· (no number)"}
                </option>
              ))}
            </select>
            {selectedBrokerage && (
              <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${
                    selectedBrokerage.subscriptionStatus === "active"
                      ? "border-green-200 bg-green-50 text-green-700"
                      : "border-amber-200 bg-amber-50 text-amber-700"
                  }`}
                >
                  sub: {selectedBrokerage.subscriptionStatus ?? "inactive"}
                </span>
                {selectedBrokerage.messagingPaused && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-700">
                    <AlertTriangle className="w-3 h-3" /> messaging paused
                  </span>
                )}
                {!selectedBrokerage.twilioFromNumber && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-red-200 bg-red-50 text-red-700">
                    no Twilio number
                  </span>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Lead phone (From)
            </label>
            <input
              value={fromPhone}
              onChange={(e) => setFromPhone(e.target.value)}
              placeholder="+15551234567"
              className="w-full rounded-md border px-3 py-2 text-sm bg-background"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              Tip: change a digit to spawn distinct test leads.
            </p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">
            Quick scenarios
          </label>
          <div className="flex flex-wrap gap-1.5">
            {SCENARIOS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setBody(s.body)}
                className={`text-xs px-2.5 py-1 rounded-full border transition ${
                  body === s.body
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-border bg-background hover:bg-muted"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">
            Message body
          </label>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            className="w-full rounded-md border px-3 py-2 text-sm bg-background resize-none"
          />
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={spawnInbound}
            disabled={spawning || !brokerageId || !body.trim() || !fromPhone.trim()}
            className="inline-flex items-center gap-2 rounded-md bg-amber-500 hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium px-4 py-2"
          >
            {spawning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            Spawn inbound lead
          </button>
          {spawnResult && (
            <div
              className={`text-sm ${
                spawnResult.ok ? "text-green-700" : "text-red-700"
              }`}
            >
              {spawnResult.msg}
            </div>
          )}
        </div>
      </section>

      {/* Open as broker */}
      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-lg font-semibold mb-1">Drive as the brokerage</h2>
        <p className="text-xs text-muted-foreground mb-4">
          Impersonates the selected brokerage and opens the surface in a new tab. Use{" "}
          <Link href="/app/owner/brokerages" className="underline">
            Owner → Brokerages
          </Link>{" "}
          to exit impersonation.
        </p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {[
            { label: "Leads", path: "/app/leads" },
            { label: "Dashboard", path: "/app" },
            { label: "Settings", path: "/app/settings" },
          ].map((b) => (
            <button
              key={b.path}
              onClick={() => impersonateAndOpen(b.path)}
              disabled={!brokerageId}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border bg-background hover:bg-muted disabled:opacity-50 text-sm px-3 py-2"
            >
              {b.label}
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          ))}
        </div>
      </section>

      <CreateTestAdminSection />

      <section className="rounded-lg border bg-muted/30 p-4 text-xs text-muted-foreground">
        <strong className="text-foreground">Heads up:</strong> US handset SMS delivery is gated by
        Twilio A2P 10DLC. The pipeline runs end-to-end (DB rows, AI reply, notifications), but
        outbound SMS will return Twilio error <code>30034</code> until the campaign is approved.
        Everything inside the app is fully testable now.
      </section>
    </div>
  );
}

function CreateTestAdminSection() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<
    | {
        ok: true;
        ready: boolean;
        email: string;
        password: string;
        loginUrl: string;
        authUserId: string;
        appUserId: string;
        role: string;
        alreadyExisted: boolean;
        passwordUpdated: boolean;
        emailVerified: boolean;
        clerkMetadataUpdated: boolean;
        dbSynced: boolean;
        passwordVerified: boolean;
        notes: string[];
      }
    | { ok: false; msg: string }
    | null
  >(null);

  function genPassword() {
    const chars =
      "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789!@#$%^&*";
    let out = "";
    for (let i = 0; i < 16; i++) out += chars[Math.floor(Math.random() * chars.length)];
    setPassword(out);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setResult(null);
    try {
      const res = await fetch("/api/owner/qa/create-test-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, firstName, lastName }),
      });
      const json = await res.json();
      if (json.success) {
        const d = json.data;
        setResult({
          ok: true,
          ready: !!d.ready,
          email: d.email,
          password: d.password ?? password,
          loginUrl: d.loginUrl ?? d.signInUrl ?? "/login",
          authUserId: d.authUserId ?? d.id ?? "",
          appUserId: d.appUserId ?? "",
          role: d.role ?? "owner",
          alreadyExisted: !!d.alreadyExisted,
          passwordUpdated: !!d.passwordUpdated,
          emailVerified: !!d.emailVerified,
          clerkMetadataUpdated: !!d.clerkMetadataUpdated,
          dbSynced: !!d.dbSynced,
          passwordVerified: !!d.passwordVerified,
          notes: Array.isArray(d.notes) ? d.notes : [],
        });
      } else {
        setResult({ ok: false, msg: json.error?.message || "Failed" });
      }
    } catch (err) {
      setResult({
        ok: false,
        msg: err instanceof Error ? err.message : "Request failed",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-lg border bg-card p-5">
      <h2 className="text-lg font-semibold mb-1">Create test admin account</h2>
      <p className="text-xs text-muted-foreground mb-4">
        Creates a new sign-in account with full super-admin access — same view
        you have. Useful for handing off a test account (e.g. to Grok). If the
        email already exists, it will simply elevate that user to super_admin.
      </p>

      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="grok-test@leadhandler.ai"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Password</label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="min 8 chars"
                className="flex-1 rounded-md border bg-background px-3 py-2 text-sm font-mono"
              />
              <button
                type="button"
                onClick={genPassword}
                className="rounded-md border bg-background hover:bg-muted px-2 text-xs"
              >
                Generate
              </button>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">First name (optional)</label>
            <input
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Last name (optional)</label>
            <input
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || !email || !password}
          className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-sm px-3 py-2 font-medium"
        >
          {submitting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5" />
          )}
          Create super-admin account
        </button>

        {result?.ok && (() => {
          const cls = result.ready
            ? "border-green-200 bg-green-50 text-green-800"
            : "border-amber-200 bg-amber-50 text-amber-900";
          return (
            <div className={`rounded-md border p-3 text-sm ${cls}`}>
              <div className="font-semibold mb-1">
                {result.ready
                  ? result.alreadyExisted
                    ? "Existing user elevated and password reset — ready to sign in"
                    : "Super-admin account created — ready to sign in"
                  : "Account processed — review the warnings below before sharing"}
              </div>
              <div className="space-y-0.5 font-mono text-xs">
                <div>email: {result.email}</div>
                <div>password: {result.password}</div>
                <div>
                  login URL:{" "}
                  <a
                    href={result.loginUrl}
                    target="_blank"
                    className="underline"
                    rel="noreferrer"
                  >
                    {result.loginUrl}
                  </a>
                </div>
                <div>auth user id: {result.authUserId}</div>
                <div>app user id: {result.appUserId || "(none)"}</div>
                <div>role: {result.role} (platform_role: super_admin)</div>
                <div>
                  password updated: {result.passwordUpdated ? "yes" : "no"}
                </div>
                <div>
                  email verified: {result.emailVerified ? "yes" : "no"}
                </div>
                <div>
                  super-admin role applied in auth provider:{" "}
                  {result.clerkMetadataUpdated ? "yes" : "no"}
                </div>
                <div>
                  app database row synced: {result.dbSynced ? "yes" : "no"}
                </div>
                <div>
                  password verified against auth provider:{" "}
                  {result.passwordVerified ? "yes" : "no"}
                </div>
              </div>
              {result.notes.length > 0 && (
                <ul className="mt-2 list-disc pl-4 space-y-0.5 text-xs">
                  {result.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
              <div className="mt-2 text-xs">
                Save these credentials now — the password won&apos;t be shown again.
              </div>
            </div>
          );
        })()}
        {result?.ok === false && (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {result.msg}
          </div>
        )}
      </form>
    </section>
  );
}
