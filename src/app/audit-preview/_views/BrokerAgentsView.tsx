import { DEMO_AGENTS } from "../_lib/fixtures";
import { StatusPill, PreviewOnlyButton } from "../_components/AuditShell";

export function BrokerAgentsView() {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <p className="text-sm text-slate-600">
          {DEMO_AGENTS.length} agents · {DEMO_AGENTS.filter((a) => a.status === "active").length} active ·{" "}
          {DEMO_AGENTS.filter((a) => a.status === "invited").length} invited
        </p>
        <div className="ml-auto">
          <PreviewOnlyButton>Invite agent</PreviewOnlyButton>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="text-left px-4 py-2">Agent</th>
              <th className="text-left px-4 py-2">Status</th>
              <th className="text-left px-4 py-2">Active leads</th>
              <th className="text-left px-4 py-2">Daily capacity</th>
              <th className="text-left px-4 py-2">Routing weight</th>
              <th className="text-left px-4 py-2">Last activity</th>
              <th className="text-left px-4 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {DEMO_AGENTS.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{a.name}</div>
                  <div className="text-xs text-slate-500">{a.email}</div>
                </td>
                <td className="px-4 py-3">
                  <StatusPill
                    tone={a.status === "active" ? "ok" : a.status === "at_capacity" ? "warn" : "muted"}
                  >
                    {a.status === "active"
                      ? "Active"
                      : a.status === "at_capacity"
                      ? "At capacity"
                      : "Invited (not signed in)"}
                  </StatusPill>
                </td>
                <td className="px-4 py-3 text-slate-700">{a.activeLeads}</td>
                <td className="px-4 py-3 text-slate-700">{a.capacityPerDay}/day</td>
                <td className="px-4 py-3 text-slate-700">{a.weight}</td>
                <td className="px-4 py-3 text-slate-500 text-xs">{a.lastActivity}</td>
                <td className="px-4 py-3 text-right">
                  <PreviewOnlyButton>Edit</PreviewOnlyButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
