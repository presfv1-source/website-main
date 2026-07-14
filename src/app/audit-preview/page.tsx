import { assertAuditAccess } from "./_lib/gate";
import { AuditShell } from "./_components/AuditShell";
import { IndexView } from "./_views/IndexView";
import { BrokerDashboardView } from "./_views/BrokerDashboardView";
import { BrokerLeadsView } from "./_views/BrokerLeadsView";
import { BrokerLeadDetailView } from "./_views/BrokerLeadDetailView";
import { BrokerAgentsView } from "./_views/BrokerAgentsView";
import { BrokerTrustCenterView } from "./_views/BrokerTrustCenterView";
import { BrokerOnboardingView } from "./_views/BrokerOnboardingView";
import { AgentDashboardView } from "./_views/AgentDashboardView";
import { AgentLeadsView } from "./_views/AgentLeadsView";
import { AgentLeadDetailView } from "./_views/AgentLeadDetailView";
import { AgentBlockedView } from "./_views/AgentBlockedView";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "AI Audit Preview",
  robots: { index: false, follow: false, noarchive: true, nosnippet: true },
};

interface PageProps {
  searchParams: Promise<{
    token?: string;
    role?: string;
    page?: string;
    state?: string;
  }>;
}

export default async function AuditPreviewPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  assertAuditAccess(sp.token);

  const token = sp.token as string;
  const role = sp.role === "agent" ? "agent" : sp.role === "broker" ? "broker" : undefined;

  if (!role) {
    return (
      <AuditShell token={token} pageTitle="Audit Preview Index">
        <IndexView token={token} />
      </AuditShell>
    );
  }

  if (role === "broker") {
    switch (sp.page) {
      case "dashboard":
        return (
          <AuditShell token={token} role="broker" pageTitle="Broker · Dashboard">
            <BrokerDashboardView />
          </AuditShell>
        );
      case "leads":
        return (
          <AuditShell token={token} role="broker" pageTitle="Broker · Leads">
            <BrokerLeadsView token={token} />
          </AuditShell>
        );
      case "lead-detail":
        return (
          <AuditShell token={token} role="broker" pageTitle="Broker · Lead Detail">
            <BrokerLeadDetailView state={sp.state} />
          </AuditShell>
        );
      case "agents":
        return (
          <AuditShell token={token} role="broker" pageTitle="Broker · Agents / Team">
            <BrokerAgentsView />
          </AuditShell>
        );
      case "trust-center":
        return (
          <AuditShell token={token} role="broker" pageTitle="Broker · Launch Readiness">
            <BrokerTrustCenterView />
          </AuditShell>
        );
      case "onboarding":
        return (
          <AuditShell token={token} role="broker" pageTitle="Broker · Onboarding">
            <BrokerOnboardingView />
          </AuditShell>
        );
      default:
        return (
          <AuditShell token={token} role="broker" pageTitle="Broker · Dashboard">
            <BrokerDashboardView />
          </AuditShell>
        );
    }
  }

  // role === "agent"
  switch (sp.page) {
    case "dashboard":
      return (
        <AuditShell token={token} role="agent" pageTitle="Agent · Dashboard">
          <AgentDashboardView />
        </AuditShell>
      );
    case "leads":
      return (
        <AuditShell token={token} role="agent" pageTitle="Agent · My Leads">
          <AgentLeadsView />
        </AuditShell>
      );
    case "lead-detail":
      return (
        <AuditShell token={token} role="agent" pageTitle="Agent · Lead Detail">
          <AgentLeadDetailView />
        </AuditShell>
      );
    case "settings":
      return (
        <AuditShell token={token} role="agent" pageTitle="Agent · Settings (blocked)">
          <AgentBlockedView page="settings" />
        </AuditShell>
      );
    case "billing":
      return (
        <AuditShell token={token} role="agent" pageTitle="Agent · Billing (blocked)">
          <AgentBlockedView page="billing" />
        </AuditShell>
      );
    case "agents":
      return (
        <AuditShell token={token} role="agent" pageTitle="Agent · Team (blocked)">
          <AgentBlockedView page="agents" />
        </AuditShell>
      );
    default:
      return (
        <AuditShell token={token} role="agent" pageTitle="Agent · Dashboard">
          <AgentDashboardView />
        </AuditShell>
      );
  }
}
