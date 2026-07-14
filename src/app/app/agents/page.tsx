import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession, getDemoEnabled } from "@/lib/auth";
import { getDemoAgents } from "@/lib/demo/data";
import { Skeleton } from "@/components/ui/skeleton";
import type { Agent } from "@/lib/types";
import { AgentsPageContent } from "./AgentsPageContent";
import { resolveBrokerage, getAgentsForBrokerage } from "@/lib/db/queries";
import { requireAppRouteAccess } from "@/lib/guards";
import { isBrokerVisibleAgent, toBrokerAgent } from "@/lib/broker-visibility";

export const dynamic = "force-dynamic";

async function AgentsData() {
  const session = await getSession();
  const target = requireAppRouteAccess("/app/agents", session);
  if (target) redirect(target);

  let agents: Agent[] = [];
  let fetchError = false;
  const demoEnabled = await getDemoEnabled(session);

  if (demoEnabled) {
    agents = getDemoAgents();
  } else {
    try {
      const brokerage = await resolveBrokerage(session!.userId);
      const dbAgents = await getAgentsForBrokerage(brokerage.id);
      agents = dbAgents
        .filter(isBrokerVisibleAgent)
        .map((u) => ({
          ...toBrokerAgent(u),
          brokerageId: u.brokerageId ?? undefined,
        }));
    } catch (err) {
      console.error("[agents page] failed to load agents from Postgres", err);
      fetchError = true;
      agents = [];
    }
  }

  const showEmpty = !demoEnabled && agents.length === 0 && !fetchError;

  return (
    <AgentsPageContent
      agents={agents}
      dbFetchError={fetchError}
      showEmptyState={showEmpty}
      isDemo={demoEnabled}
      currentUserEmail={session?.email ?? null}
    />
  );
}

export default function AgentsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-8">
          <Skeleton className="h-10 w-32" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      }
    >
      <AgentsData />
    </Suspense>
  );
}
