import { findLeadByState, DEMO_HANDOFF_PACKET, DEMO_TIMELINE, DEMO_TASKS } from "../_lib/fixtures";
import { StatusPill, PreviewOnlyButton } from "../_components/AuditShell";

export function BrokerLeadDetailView({ state }: { state?: string }) {
  const lead = findLeadByState(state);
  const tasks = DEMO_TASKS.filter((t) => t.leadId === lead.id);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-semibold text-slate-900">{lead.name}</h2>
              <StatusPill
                tone={
                  lead.flag === "urgent" || lead.consent === "opted_out"
                    ? "danger"
                    : lead.flag === "needs_review"
                    ? "warn"
                    : "ok"
                }
              >
                {lead.statusLabel}
              </StatusPill>
            </div>
            <div className="text-sm text-slate-500 mt-1">
              {lead.intent === "buyer" ? "Buyer" : "Seller"} · {lead.city}, {lead.state} · {lead.sourceLabel}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4">
              <Field label="Budget" value={lead.budget} />
              <Field label="Timeframe" value={lead.timeframe} />
              <Field
                label="Texting Permission"
                value={
                  lead.consent === "opted_in"
                    ? "Granted"
                    : lead.consent === "opted_out"
                    ? "Opted Out"
                    : "Missing"
                }
              />
              <Field label="Assigned Agent" value={lead.assignedAgent ?? "Unassigned"} />
            </div>
          </div>
          <div className="flex flex-col gap-2 shrink-0">
            <PreviewOnlyButton>Send message</PreviewOnlyButton>
            <PreviewOnlyButton>Reassign</PreviewOnlyButton>
            <PreviewOnlyButton>Mark do-not-contact</PreviewOnlyButton>
          </div>
        </div>
      </div>

      {lead.consent === "unknown" && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 text-amber-900">
          <strong>Texting permission missing.</strong> This lead was imported without a recorded texting consent.
          Outbound texting is paused until consent is captured or a brokerage-level override is enabled.
        </div>
      )}

      {lead.consent === "opted_out" && (
        <div className="bg-rose-50 border border-rose-300 rounded-lg p-4 text-rose-900">
          <strong>Do not contact.</strong> This lead has opted out. All outbound texting and calling is blocked
          automatically.
        </div>
      )}

      {lead.flag === "delivery_issue" && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 text-amber-900">
          <strong>Message couldn't be delivered.</strong> The carrier returned a delivery error on the last attempt.
          A retry has been queued automatically.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="font-semibold text-slate-900 mb-3">Handoff packet</h3>
          <p className="text-sm text-slate-700 mb-4">{DEMO_HANDOFF_PACKET.summary}</p>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <DT label="Budget">{DEMO_HANDOFF_PACKET.budget}</DT>
            <DT label="Timeframe">{DEMO_HANDOFF_PACKET.timeframe}</DT>
            <DT label="Pre-approval">{DEMO_HANDOFF_PACKET.preapproval}</DT>
            <DT label="Best time to reach">{DEMO_HANDOFF_PACKET.bestTimeToReach}</DT>
            <DT label="Preferred channel">{DEMO_HANDOFF_PACKET.preferredChannel}</DT>
            <DT label="Red flags">{DEMO_HANDOFF_PACKET.redFlags}</DT>
          </dl>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="font-semibold text-slate-900 mb-3">Tasks & deadlines</h3>
          {tasks.length === 0 && <p className="text-sm text-slate-500">No open tasks.</p>}
          <ul className="divide-y">
            {tasks.map((t) => (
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
                  {t.assignedTo ? `Assigned to ${t.assignedTo}` : "Unassigned"} · Due{" "}
                  {new Date(t.dueAt).toLocaleString()}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h3 className="font-semibold text-slate-900 mb-3">Activity timeline</h3>
        <ol className="space-y-3 text-sm">
          {DEMO_TIMELINE.map((e) => (
            <li key={e.id} className="flex gap-3">
              <span className="text-xs text-slate-400 w-32 shrink-0">{new Date(e.at).toLocaleString()}</span>
              <span className="text-slate-700">{e.text}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-sm text-slate-900 mt-0.5">{value}</div>
    </div>
  );
}

function DT({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="text-slate-900 mt-0.5">{children}</dd>
    </div>
  );
}
