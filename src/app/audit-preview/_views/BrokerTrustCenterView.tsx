import { DEMO_TRUST_CENTER } from "../_lib/fixtures";
import { StatusPill } from "../_components/AuditShell";

export function BrokerTrustCenterView() {
  const items = Object.values(DEMO_TRUST_CENTER);
  const ready = items.filter((i) => i.status === "ready").length;

  return (
    <div className="space-y-6">
      <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-5">
        <div className="flex items-center gap-3">
          <div className="text-3xl font-bold text-emerald-700">
            {ready}/{items.length}
          </div>
          <div>
            <div className="font-semibold text-emerald-900">Launch readiness</div>
            <div className="text-sm text-emerald-700">
              Your brokerage is configured and ready to receive and respond to leads.
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg divide-y">
        {items.map((item, idx) => (
          <div key={idx} className="px-5 py-4 flex items-center gap-4">
            <div className="flex-1">
              <div className="font-medium text-slate-900">{item.label}</div>
              <div className="text-sm text-slate-500">{item.detail}</div>
            </div>
            <StatusPill
              tone={
                item.status === "ready" ? "ok" : item.status === "optional" ? "muted" : "warn"
              }
            >
              {item.status === "ready" ? "Ready" : item.status === "optional" ? "Optional" : "Action needed"}
            </StatusPill>
          </div>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-5 text-sm text-slate-700">
        <h3 className="font-semibold text-slate-900 mb-2">What this means</h3>
        <p>
          Each item is checked specifically for your brokerage. Any item marked "Action needed" pauses outbound
          texting for the affected leads automatically — you cannot accidentally text a lead whose permission
          isn't in order, and you cannot send from a number that hasn't completed approval.
        </p>
      </div>
    </div>
  );
}
