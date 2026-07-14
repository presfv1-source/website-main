import { StatusPill, PreviewOnlyButton } from "../_components/AuditShell";

const STEPS = [
  {
    title: "Brokerage profile",
    detail: "Name, branding, and contact information.",
    status: "done",
  },
  {
    title: "Texting Approval",
    detail: "Federal-required carrier registration so your messages reach inboxes reliably.",
    status: "done",
  },
  {
    title: "Texting Number",
    detail: "Dedicated phone number used for all outbound texting and calling.",
    status: "done",
  },
  {
    title: "Voice Assistant",
    detail: "AI agent that answers and qualifies inbound calls when no human is available.",
    status: "done",
  },
  {
    title: "Website Lead Intake",
    detail: "Drop-in link or form your website uses to send leads here.",
    status: "done",
  },
  {
    title: "Quiet Hours & Texting Permission",
    detail: "Compliance defaults so we never text outside permitted hours or to opted-out leads.",
    status: "done",
  },
  {
    title: "Invite your agents",
    detail: "Add your team and set per-agent capacity.",
    status: "in_progress",
  },
  {
    title: "Connect your CRM (optional)",
    detail: "Sync existing leads so we can pick up follow-up where you left off.",
    status: "optional",
  },
] as const;

export function BrokerOnboardingView() {
  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="font-semibold text-slate-900 mb-1">You're almost ready</h2>
        <p className="text-sm text-slate-600">
          Two short steps left. Everything before this is already configured for your brokerage.
        </p>
      </div>

      <ol className="space-y-3">
        {STEPS.map((s, idx) => (
          <li
            key={s.title}
            className="bg-white border border-slate-200 rounded-lg p-4 flex items-start gap-4"
          >
            <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-sm font-bold text-slate-600 shrink-0">
              {idx + 1}
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <span className="font-medium text-slate-900">{s.title}</span>
                <StatusPill
                  tone={
                    s.status === "done"
                      ? "ok"
                      : s.status === "in_progress"
                      ? "warn"
                      : "muted"
                  }
                >
                  {s.status === "done"
                    ? "Done"
                    : s.status === "in_progress"
                    ? "In progress"
                    : "Optional"}
                </StatusPill>
              </div>
              <p className="text-sm text-slate-600 mt-1">{s.detail}</p>
            </div>
            <div className="shrink-0">
              {s.status === "done" ? (
                <span className="text-emerald-600 text-2xl leading-none">✓</span>
              ) : (
                <PreviewOnlyButton>{s.status === "in_progress" ? "Continue" : "Set up"}</PreviewOnlyButton>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
