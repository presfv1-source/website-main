import { DEMO_AGENT_VIEW_LEADS, DEMO_TASKS } from "../_lib/fixtures";
import { StatusPill } from "../_components/AuditShell";

export function AgentDashboardView() {
  const myTasks = DEMO_TASKS.filter((t) => t.assignedTo === "Jordan Riley");
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-lg font-semibold text-slate-900">Welcome back, Jordan</h2>
        <p className="text-sm text-slate-600 mt-1">
          Here's what needs your attention right now. We only show leads that are yours.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card label="My active leads" value={String(DEMO_AGENT_VIEW_LEADS.length)} />
        <Card label="Open tasks" value={String(myTasks.length)} />
        <Card label="Overdue" value={String(myTasks.filter((t) => t.status === "overdue").length)} tone="warn" />
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h3 className="font-semibold text-slate-900 mb-3">Today</h3>
        <ul className="divide-y">
          {myTasks.map((t) => (
            <li key={t.id} className="py-3">
              <div className="flex items-center gap-2">
                <span className="font-medium text-slate-900">{t.label}</span>
                <StatusPill
                  tone={t.status === "overdue" ? "danger" : t.status === "due_soon" ? "warn" : "muted"}
                >
                  {t.status.replace("_", " ")}
                </StatusPill>
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {t.leadName} · Due {new Date(t.dueAt).toLocaleString()}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Card({ label, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <div
      className={`bg-white border rounded-lg p-4 ${tone === "warn" ? "border-amber-300" : "border-slate-200"}`}
    >
      <div className="text-xs uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-2xl font-bold mt-1 text-slate-900">{value}</div>
    </div>
  );
}
