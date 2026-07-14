interface AgentBlockedViewProps {
  page: "settings" | "billing" | "agents";
}

const COPY: Record<AgentBlockedViewProps["page"], { title: string; explain: string }> = {
  settings: {
    title: "Brokerage settings are restricted",
    explain:
      "Brokerage settings are managed by the broker or owner of your brokerage. If you need a change here, please contact your broker.",
  },
  billing: {
    title: "Billing is restricted",
    explain:
      "Subscription, plan, and billing details are managed by your broker. Agents do not see billing information.",
  },
  agents: {
    title: "Team management is restricted",
    explain:
      "Inviting, removing, and configuring agents is handled by your broker. Reach out to your broker if you need a teammate added.",
  },
};

export function AgentBlockedView({ page }: AgentBlockedViewProps) {
  const c = COPY[page];
  return (
    <div className="max-w-xl mx-auto mt-12 bg-white border border-slate-200 rounded-lg p-8 text-center">
      <div className="w-12 h-12 mx-auto rounded-full bg-rose-100 flex items-center justify-center text-rose-600 text-2xl mb-4">
        ⚠
      </div>
      <h2 className="text-lg font-semibold text-slate-900">{c.title}</h2>
      <p className="text-sm text-slate-600 mt-2">{c.explain}</p>
      <div className="mt-6">
        <span className="inline-block text-sm text-slate-500 underline opacity-60 cursor-not-allowed">
          Return to your dashboard
        </span>
      </div>
    </div>
  );
}
