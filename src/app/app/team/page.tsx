import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getSession, getDemoEnabled } from "@/lib/auth";
import { getDemoAgents } from "@/lib/demo/data";
import {
  getAgentsForBrokerage,
  getBrokerageById,
  resolveBrokerage,
} from "@/lib/db/queries";
import type { Agent } from "@/lib/types";
import { getActiveAgents } from "@/lib/pipeline/routing";
import { requireAppRouteAccess } from "@/lib/guards";
import { isBrokerOrAbove } from "@/lib/roles";
import { TeamPageContent } from "./TeamPageContent";

export const dynamic = "force-dynamic";

type TeamTab = "agents" | "routing";

/**
 * Canonical combined Team surface = Agents + Lead Routing.
 *
 * This wrapper merges the data-fetching of the former standalone /app/agents and
 * /app/routing pages so both tab panels (which reuse the original content
 * components) get exactly the props they expect. dbAgents is fetched once and
 * mapped into the two slightly different shapes the panels need.
 */
export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await getSession();
  const target = requireAppRouteAccess("/app/team", session);
  if (target) redirect(target);
  if (!session) redirect("/login");

  const { tab } = await searchParams;
  const initialTab: TeamTab = tab === "routing" ? "routing" : "agents";

  // Brokers now have full brokerage powers, including team management
  // (invite / remove agents, seat changes).
  const isOwner = isBrokerOrAbove(session.effectiveRole ?? session.role);

  let demoEnabled = false;
  try {
    demoEnabled = await getDemoEnabled(session);
  } catch (err) {
    console.error("[team page] getDemoEnabled failed:", err);
  }

  // Agents tab shape (active/isActive/routingWeight, owner excluded).
  let agentsForAgentsTab: Agent[] = [];
  // Lead Routing tab shape (role/roundRobinWeight/metrics, all agents).
  let agentsForRoutingTab: Agent[] = [];
  let dbFetchError = false;
  let hasBrokerage = false;

  if (demoEnabled) {
    const demo = getDemoAgents();
    agentsForAgentsTab = demo;
    agentsForRoutingTab = demo;
    hasBrokerage = true;
  } else {
    try {
      // Owner impersonating a brokerage? Use that brokerage. Otherwise the
      // user's own (mirrors the former routing page's robust resolution).
      let brokerageId: string | null = null;
      if (session.platformRole === "super_admin") {
        const cookieStore = await cookies();
        const imp = cookieStore.get("lh_owner_impersonate")?.value ?? null;
        if (imp) {
          const impBrokerage = await getBrokerageById(imp);
          if (impBrokerage) brokerageId = impBrokerage.id;
        }
      }
      if (!brokerageId && session.brokerageId) {
        brokerageId = session.brokerageId;
      }
      if (!brokerageId) {
        try {
          const brokerage = await resolveBrokerage(session.userId, session.email);
          if (brokerage?.id) brokerageId = brokerage.id;
        } catch (err) {
          // A thrown resolver = real fetch failure (e.g. transient DB error).
          // Preserve the former /app/agents semantics: surface an error state
          // rather than a misleading "invite your first agent" empty state. A
          // clean "no brokerage" (resolver returns null) stays a no-brokerage
          // state, matching the former /app/routing behavior.
          console.error("[team page] resolveBrokerage failed:", err);
          dbFetchError = true;
        }
      }

      if (brokerageId) {
        hasBrokerage = true;
        const dbAgents = await getAgentsForBrokerage(brokerageId);
        agentsForAgentsTab = (dbAgents ?? [])
          .filter((u) => u.role !== "owner")
          .map((u) => ({
            id: u.id,
            name: u.name ?? "",
            email: u.email,
            phone: u.phone ?? "",
            active: u.isActive,
            isActive: u.isActive,
            brokerageId: u.brokerageId ?? undefined,
            routingWeight: u.routingWeight,
            createdAt:
              u.createdAt instanceof Date ? u.createdAt.toISOString() : undefined,
          }));
        // Rotation order must reflect exactly who the round-robin engine would
        // route to. Build it from the engine's own selection path
        // (getActiveAgents) so it applies the identical rules: active-only,
        // owner excluded, and duplicate/stale rows sharing an email collapsed to
        // a single surviving row. This guarantees the row shown here — and the
        // row rotation-order saves write routingWeight to — is exactly the row
        // the engine will route to, and fixes the previous bug where a
        // re-invited/double-inserted person appeared twice with a wrong count.
        const routableAgents = await getActiveAgents(brokerageId);
        agentsForRoutingTab = routableAgents.map((a) => ({
          id: a.id,
          name: a.name ?? "Unknown",
          email: a.email,
          phone: "",
          active: true,
          role: "agent",
          roundRobinWeight: a.routingWeight ?? 5,
          metrics: { leadsAssigned: 0, qualifiedCount: 0, appointmentsSet: 0, closedCount: 0 },
        }));
      }
    } catch (err) {
      console.error("[team page] unexpected load failure:", err);
      agentsForAgentsTab = [];
      agentsForRoutingTab = [];
      dbFetchError = true;
    }
  }

  const showEmptyState =
    !demoEnabled && agentsForAgentsTab.length === 0 && !dbFetchError;

  return (
    <TeamPageContent
      initialTab={initialTab}
      isOwner={isOwner}
      isDemo={demoEnabled}
      dbFetchError={dbFetchError}
      hasBrokerage={hasBrokerage}
      agentsForAgentsTab={agentsForAgentsTab}
      agentsForRoutingTab={agentsForRoutingTab}
      showEmptyState={showEmptyState}
    />
  );
}
