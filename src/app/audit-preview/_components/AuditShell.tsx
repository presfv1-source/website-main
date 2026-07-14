import Link from "next/link";
import type { ReactNode } from "react";
import { buildPreviewHref } from "../_lib/gate";

interface AuditShellProps {
  token: string;
  role?: "broker" | "agent";
  pageTitle: string;
  children: ReactNode;
}

const BROKER_LINKS: Array<{ page: string; label: string; state?: string }> = [
  { page: "dashboard", label: "Dashboard" },
  { page: "leads", label: "Leads" },
  { page: "lead-detail", label: "Lead — Committed (Assigned)", state: "committed-assigned" },
  { page: "lead-detail", label: "Lead — Committed (Unassigned)", state: "committed-unassigned" },
  { page: "lead-detail", label: "Lead — Needs Review", state: "needs-review" },
  { page: "agents", label: "Agents / Team" },
  { page: "trust-center", label: "Launch Readiness" },
  { page: "onboarding", label: "Onboarding" },
];

const AGENT_LINKS: Array<{ page: string; label: string }> = [
  { page: "dashboard", label: "My Dashboard" },
  { page: "leads", label: "My Leads" },
  { page: "lead-detail", label: "Lead Detail" },
  { page: "settings", label: "Settings (blocked view)" },
  { page: "billing", label: "Billing (blocked view)" },
  { page: "agents", label: "Agents (blocked view)" },
];

export function AuditShell({ token, role, pageTitle, children }: AuditShellProps) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="sticky top-0 z-50 bg-amber-400 text-amber-950 border-b-2 border-amber-600 px-4 py-2 text-sm font-semibold flex items-center gap-3 shadow-sm">
        <span className="inline-block px-2 py-0.5 rounded bg-amber-950 text-amber-100 text-xs font-bold tracking-wide">
          AI AUDIT PREVIEW
        </span>
        <span>Fake demo data — read only — actions disabled.</span>
        <span className="ml-auto opacity-70 text-xs">No real customer data is shown on this page.</span>
      </div>

      <div className="flex">
        <aside className="w-64 shrink-0 border-r bg-white min-h-[calc(100vh-36px)] p-4 sticky top-9 self-start">
          <div className="mb-3">
            <Link href={buildPreviewHref({ token })} className="block text-sm font-bold text-slate-900 hover:underline">
              ← Audit Index
            </Link>
          </div>

          <div className="mb-4">
            <p className="text-xs uppercase tracking-wider text-slate-500 mb-2">Broker view</p>
            <ul className="space-y-1">
              {BROKER_LINKS.map((l) => (
                <li key={`${l.page}-${l.state ?? ""}`}>
                  <Link
                    href={buildPreviewHref({ token, role: "broker", page: l.page, state: l.state })}
                    className={`block text-sm px-2 py-1 rounded hover:bg-slate-100 ${
                      role === "broker" ? "text-slate-900" : "text-slate-600"
                    }`}
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="text-xs uppercase tracking-wider text-slate-500 mb-2">Agent view</p>
            <ul className="space-y-1">
              {AGENT_LINKS.map((l) => (
                <li key={l.page}>
                  <Link
                    href={buildPreviewHref({ token, role: "agent", page: l.page })}
                    className={`block text-sm px-2 py-1 rounded hover:bg-slate-100 ${
                      role === "agent" ? "text-slate-900" : "text-slate-600"
                    }`}
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        <main className="flex-1 p-6 max-w-6xl">
          <div className="mb-4">
            <h1 className="text-2xl font-bold tracking-tight">{pageTitle}</h1>
            <p className="text-xs text-slate-500 mt-1">
              {role ? `${role === "broker" ? "Broker" : "Agent"} role preview` : "Index"} · All data on this page is
              fictional.
            </p>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}

export function PreviewOnlyButton({ children }: { children: ReactNode }) {
  return (
    <button
      type="button"
      disabled
      title="Disabled in audit preview"
      className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-slate-200 bg-slate-100 text-slate-500 text-sm cursor-not-allowed"
    >
      {children}
      <span className="text-[10px] uppercase tracking-wider opacity-70 ml-1">Preview only</span>
    </button>
  );
}

export function StatusPill({
  tone,
  children,
}: {
  tone: "ok" | "warn" | "danger" | "info" | "muted";
  children: ReactNode;
}) {
  const classes = {
    ok: "bg-emerald-50 text-emerald-700 border-emerald-200",
    warn: "bg-amber-50 text-amber-800 border-amber-200",
    danger: "bg-rose-50 text-rose-700 border-rose-200",
    info: "bg-sky-50 text-sky-700 border-sky-200",
    muted: "bg-slate-100 text-slate-600 border-slate-200",
  }[tone];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${classes}`}>
      {children}
    </span>
  );
}
