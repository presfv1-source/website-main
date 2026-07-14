import { DEMO_BROKERAGE, DEMO_LEADS, DEMO_TASKS, DEMO_AGENTS } from "../_lib/fixtures";
import { StatusPill } from "../_components/AuditShell";

export function BrokerDashboardView() {
  const newToday = DEMO_LEADS.filter((l) => l.status === "new").length;
  const committed = DEMO_LEADS.filter((l) => l.status.startsWith("committed")).length;
  const needsReview = DEMO_LEADS.filter((l) => l.flag === "needs_review").length;
  const deliveryIssues = DEMO_LEADS.filter((l) => l.flag === "delivery_issue").length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card label="Brokerage" value={DEMO_BROKERAGE.name} sub={DEMO_BROKERAGE.city} />
        <Card label="New today" value={String(newToday)} sub="From all sources" />
        <Card label="Committed leads" value={String(committed)} sub="Awaiting agent action" />
        <Card label="Needs review" value={String(needsReview + deliveryIssues)} sub="Texting permission or delivery" tone="warn" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Today's commitments">
          <ul className="divide-y">
            {DEMO_LEADS.filter((l) => l.status.startsWith("committed")).map((l) => (
              <li key={l.id} className="py-3 flex items-center gap-3">
                <div className="flex-1">
                  <div className="font-medium text-slate-900">{l.name}</div>
                  <div className="text-xs text-slate-500">
                    {l.sourceLabel} · {l.city}, {l.state} · {l.budget}
                  </div>
                </div>
                <StatusPill tone={l.flag === "urgent" ? "danger" : "ok"}>{l.statusLabel}</StatusPill>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Open agent tasks">
          <ul className="divide-y">
            {DEMO_TASKS.map((t) => (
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
                  Lead: {t.leadName} · {t.assignedTo ? `Assigned to ${t.assignedTo}` : "Unassigned"} · Due{" "}
                  {new Date(t.dueAt).toLocaleString()}
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="System health">
          <ul className="space-y-2">
            <Health label="Texting Approval" status="Approved" tone="ok" />
            <Health label="Texting Number" status={DEMO_BROKERAGE.textingNumber} tone="ok" />
            <Health label="Voice Assistant" status={DEMO_BROKERAGE.voiceAssistant} tone="ok" />
            <Health label="Website Lead Intake" status="Connected" tone="ok" />
            <Health label="CRM Connection" status="Not connected (optional)" tone="muted" />
          </ul>
        </Panel>

        <Panel title="Team capacity">
          <ul className="divide-y">
            {DEMO_AGENTS.map((a) => (
              <li key={a.id} className="py-3 flex items-center gap-3">
                <div className="flex-1">
                  <div className="font-medium text-slate-900">{a.name}</div>
                  <div className="text-xs text-slate-500">
                    {a.activeLeads}/{a.capacityPerDay} active · {a.lastActivity}
                  </div>
                </div>
                <StatusPill
                  tone={a.status === "active" ? "ok" : a.status === "at_capacity" ? "warn" : "muted"}
                >
                  {a.status === "active" ? "Active" : a.status === "at_capacity" ? "At capacity" : "Invited"}
                </StatusPill>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function Card({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "warn";
}) {
  return (
    <div
      className={`bg-white border rounded-lg p-4 ${
        tone === "warn" ? "border-amber-300" : "border-slate-200"
      }`}
    >
      <div className="text-xs uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-2xl font-bold mt-1 text-slate-900">{value}</div>
      {sub && <div className="text-xs text-slate-500 mt-1">{sub}</div>}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4">
      <h2 className="font-semibold text-slate-900 mb-2">{title}</h2>
      {children}
    </div>
  );
}

function Health({ label, status, tone }: { label: string; status: string; tone: "ok" | "warn" | "muted" }) {
  return (
    <li className="flex items-center justify-between text-sm">
      <span className="text-slate-700">{label}</span>
      <StatusPill tone={tone}>{status}</StatusPill>
    </li>
  );
}
