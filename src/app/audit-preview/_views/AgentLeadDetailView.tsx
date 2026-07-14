import { DEMO_AGENT_VIEW_LEADS, DEMO_HANDOFF_PACKET, DEMO_TIMELINE } from "../_lib/fixtures";
import { StatusPill, PreviewOnlyButton } from "../_components/AuditShell";

export function AgentLeadDetailView() {
  const lead = DEMO_AGENT_VIEW_LEADS[0]!;
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-semibold text-slate-900">{lead.name}</h2>
              <StatusPill tone="ok">{lead.statusLabel}</StatusPill>
            </div>
            <div className="text-sm text-slate-500 mt-1">
              {lead.intent === "buyer" ? "Buyer" : "Seller"} · {lead.city}, {lead.state} · {lead.sourceLabel}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mt-4">
              <Field label="Phone" value={lead.phone} mono />
              <Field label="Email" value={lead.email} />
              <Field label="Budget" value={lead.budget} />
              <Field label="Timeframe" value={lead.timeframe} />
              <Field label="Texting Permission" value="Granted" />
              <Field
                label="Committed at"
                value={lead.committedAt ? new Date(lead.committedAt).toLocaleString() : "—"}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2 shrink-0">
            <PreviewOnlyButton>Call</PreviewOnlyButton>
            <PreviewOnlyButton>Text</PreviewOnlyButton>
            <PreviewOnlyButton>Mark contacted</PreviewOnlyButton>
          </div>
        </div>
      </div>

      <div className="bg-sky-50 border border-sky-200 rounded-lg p-4 text-sky-900">
        <strong>Your commitment window is open.</strong> Reach out within 30 minutes of being assigned to maximize
        the chance of a successful first conversation.
      </div>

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
          <h3 className="font-semibold text-slate-900 mb-3">Conversation history</h3>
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
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`text-sm text-slate-900 mt-0.5 ${mono ? "font-mono" : ""}`}>{value}</div>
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
