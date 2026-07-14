import { DEMO_AGENT_VIEW_LEADS } from "../_lib/fixtures";
import { StatusPill } from "../_components/AuditShell";

export function AgentLeadsView() {
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        These are leads currently assigned to you. You can only see leads where you are the assigned agent.
      </p>
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="text-left px-4 py-2">Lead</th>
              <th className="text-left px-4 py-2">Source</th>
              <th className="text-left px-4 py-2">Status</th>
              <th className="text-left px-4 py-2">Phone</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {DEMO_AGENT_VIEW_LEADS.map((l) => (
              <tr key={l.id} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{l.name}</div>
                  <div className="text-xs text-slate-500">
                    {l.city}, {l.state} · {l.budget}
                  </div>
                </td>
                <td className="px-4 py-3 text-slate-700">{l.sourceLabel}</td>
                <td className="px-4 py-3">
                  <StatusPill tone={l.flag === "delivery_issue" ? "warn" : "ok"}>{l.statusLabel}</StatusPill>
                </td>
                <td className="px-4 py-3 text-slate-700 font-mono text-xs">{l.phone}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
