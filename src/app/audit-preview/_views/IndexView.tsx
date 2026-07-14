import Link from "next/link";
import { buildPreviewHref } from "../_lib/gate";

interface Section {
  heading: string;
  links: Array<{ label: string; href: string; note?: string }>;
}

export function IndexView({ token }: { token: string }) {
  const sections: Section[] = [
    {
      heading: "Broker view",
      links: [
        { label: "Dashboard", href: buildPreviewHref({ token, role: "broker", page: "dashboard" }) },
        { label: "Leads (all)", href: buildPreviewHref({ token, role: "broker", page: "leads" }) },
        {
          label: "Lead detail — committed (assigned)",
          href: buildPreviewHref({ token, role: "broker", page: "lead-detail", state: "committed-assigned" }),
        },
        {
          label: "Lead detail — committed (unassigned, urgent)",
          href: buildPreviewHref({ token, role: "broker", page: "lead-detail", state: "committed-unassigned" }),
        },
        {
          label: "Lead detail — needs review (consent missing)",
          href: buildPreviewHref({ token, role: "broker", page: "lead-detail", state: "needs-review" }),
        },
        {
          label: "Lead detail — delivery issue",
          href: buildPreviewHref({ token, role: "broker", page: "lead-detail", state: "delivery-issue" }),
        },
        {
          label: "Lead detail — opted out",
          href: buildPreviewHref({ token, role: "broker", page: "lead-detail", state: "opted-out" }),
        },
        { label: "Agents / Team", href: buildPreviewHref({ token, role: "broker", page: "agents" }) },
        { label: "Launch Readiness (Trust Center)", href: buildPreviewHref({ token, role: "broker", page: "trust-center" }) },
        { label: "Onboarding overview", href: buildPreviewHref({ token, role: "broker", page: "onboarding" }) },
      ],
    },
    {
      heading: "Agent view",
      links: [
        { label: "My dashboard", href: buildPreviewHref({ token, role: "agent", page: "dashboard" }) },
        { label: "My assigned leads", href: buildPreviewHref({ token, role: "agent", page: "leads" }) },
        { label: "Lead detail (agent view)", href: buildPreviewHref({ token, role: "agent", page: "lead-detail" }) },
        {
          label: "Settings (blocked — agents can't see)",
          href: buildPreviewHref({ token, role: "agent", page: "settings" }),
          note: "Permission-denied state",
        },
        {
          label: "Billing (blocked)",
          href: buildPreviewHref({ token, role: "agent", page: "billing" }),
          note: "Permission-denied state",
        },
        {
          label: "Agents / Team (blocked)",
          href: buildPreviewHref({ token, role: "agent", page: "agents" }),
          note: "Permission-denied state",
        },
      ],
    },
  ];

  return (
    <div className="space-y-8">
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-lg font-semibold text-slate-900">AI Audit Preview</h2>
        <p className="text-sm text-slate-600 mt-2">
          This is a read-only walkthrough of LeadHandler.ai's product surfaces using fake demo data. No real
          customer information is shown. No buttons mutate state, send messages, or write to the database. Use
          this to review UX, copy, hierarchy, role separation, and visual readiness.
        </p>
      </div>

      {sections.map((s) => (
        <div key={s.heading}>
          <h3 className="text-xs uppercase tracking-wider text-slate-500 mb-2">{s.heading}</h3>
          <ul className="bg-white border border-slate-200 rounded-lg divide-y">
            {s.links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                  <span className="text-sm font-medium text-slate-900">{l.label}</span>
                  {l.note && <span className="text-xs text-slate-500">· {l.note}</span>}
                  <span className="ml-auto text-slate-400">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}

      <div className="text-xs text-slate-500">
        Removal: delete <code className="bg-slate-100 px-1 rounded">src/app/audit-preview</code> and unset{" "}
        <code className="bg-slate-100 px-1 rounded">AI_AUDIT_ENABLED</code> /{" "}
        <code className="bg-slate-100 px-1 rounded">AI_AUDIT_TOKEN</code>.
      </div>
    </div>
  );
}
