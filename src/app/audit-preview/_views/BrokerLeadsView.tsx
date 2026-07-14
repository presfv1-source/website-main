import Link from "next/link";
import { DEMO_LEADS, type DemoLead } from "../_lib/fixtures";
import { buildPreviewHref } from "../_lib/gate";
import { StatusPill, PreviewOnlyButton } from "../_components/AuditShell";

export function BrokerLeadsView({ token }: { token: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b bg-slate-50">
        <div className="text-sm font-medium text-slate-700">All leads</div>
        <div className="ml-auto flex gap-2">
          <PreviewOnlyButton>Filter</PreviewOnlyButton>
          <PreviewOnlyButton>Export</PreviewOnlyButton>
        </div>
      </div>
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
          <tr>
            <th className="text-left px-4 py-2">Lead</th>
            <th className="text-left px-4 py-2">Source</th>
            <th className="text-left px-4 py-2">Status</th>
            <th className="text-left px-4 py-2">Permission</th>
            <th className="text-left px-4 py-2">Assigned</th>
            <th className="text-left px-4 py-2">Created</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {DEMO_LEADS.map((l) => (
            <tr key={l.id} className="hover:bg-slate-50">
              <td className="px-4 py-3">
                <Link
                  href={buildPreviewHref({
                    token,
                    role: "broker",
                    page: "lead-detail",
                    state: deriveState(l),
                  })}
                  className="font-medium text-slate-900 hover:underline"
                >
                  {l.name}
                </Link>
                <div className="text-xs text-slate-500">
                  {l.city}, {l.state} · {l.intent === "buyer" ? "Buyer" : "Seller"}
                </div>
              </td>
              <td className="px-4 py-3 text-slate-700">{l.sourceLabel}</td>
              <td className="px-4 py-3">
                <StatusPill tone={statusTone(l)}>{l.statusLabel}</StatusPill>
              </td>
              <td className="px-4 py-3">
                <ConsentPill consent={l.consent} />
              </td>
              <td className="px-4 py-3 text-slate-700">{l.assignedAgent ?? "—"}</td>
              <td className="px-4 py-3 text-slate-500 text-xs">
                {new Date(l.createdAt).toLocaleString()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function deriveState(l: DemoLead): string {
  if (l.status === "committed_assigned") return "committed-assigned";
  if (l.status === "committed_unassigned") return "committed-unassigned";
  if (l.status === "needs_review") return "needs-review";
  if (l.status === "delivery_issue") return "delivery-issue";
  if (l.status === "do_not_contact") return "opted-out";
  return "committed-assigned";
}

function statusTone(l: DemoLead): "ok" | "warn" | "danger" | "info" | "muted" {
  if (l.flag === "urgent") return "danger";
  if (l.flag === "needs_review") return "warn";
  if (l.flag === "delivery_issue") return "warn";
  if (l.consent === "opted_out") return "muted";
  if (l.status.startsWith("committed")) return "ok";
  if (l.status === "demo") return "info";
  return "info";
}

function ConsentPill({ consent }: { consent: DemoLead["consent"] }) {
  if (consent === "opted_in") return <StatusPill tone="ok">Granted</StatusPill>;
  if (consent === "opted_out") return <StatusPill tone="danger">Opted Out</StatusPill>;
  return <StatusPill tone="warn">Missing</StatusPill>;
}
