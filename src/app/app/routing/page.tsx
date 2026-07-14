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
import { RoutingPageContent } from "./RoutingPageContent";
import { requireAppRouteAccess } from "@/lib/guards";
import { isBrokerVisibleAgent, toBrokerAgent } from "@/lib/broker-visibility";

export const dynamic = "force-dynamic";

export default async function RoutingPage() {
  const session = await getSession();
  const target = requireAppRouteAccess("/app/routing", session);
  if (target) {
    console.warn(
      "[routing page] requireAppRouteAccess redirecting →",
      target,
      "session:",
      session
        ? {
            email: session.email,
            role: session.role,
            effectiveRole: session.effectiveRole,
            platformRole: session.platformRole,
          }
        : null,
    );
    redirect(target);
  }
  if (!session) redirect("/login");

  let agents: Agent[] = [];
  let dbFetchError = false;
  let hasBrokerage = false;
  let demoEnabled = false;
  try {
    demoEnabled = await getDemoEnabled(session);
  } catch (err) {
    console.error("[routing page] getDemoEnabled failed:", err);
  }

  if (demoEnabled) {
    agents = getDemoAgents();
    hasBrokerage = true;
  } else {
    try {
      // Owner impersonating a brokerage? Use that brokerage. Otherwise use the
      // user's own. This page used to crash for owners because resolveBrokerage
      // off the owner's clerkId would fall back into a junk auto-create path.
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
          console.error("[routing page] resolveBrokerage failed:", err);
        }
      }

      if (brokerageId) {
        hasBrokerage = true;
        try {
          const dbAgents = await getAgentsForBrokerage(brokerageId);
          agents = (dbAgents ?? [])
            .filter(isBrokerVisibleAgent)
            .map((a) => ({
              ...toBrokerAgent(a),
              metrics: { leadsAssigned: 0, qualifiedCount: 0, appointmentsSet: 0, closedCount: 0 },
            }));
        } catch (err) {
          console.error("[routing page] failed to load agents:", err);
          agents = [];
          dbFetchError = true;
        }
      }
    } catch (err) {
      console.error("[routing page] unexpected load failure:", err);
      agents = [];
      dbFetchError = true;
    }
  }

  return (
    <RoutingPageContent
      agents={agents}
      demoEnabled={!!demoEnabled}
      dbFetchError={dbFetchError}
      hasBrokerage={hasBrokerage}
    />
  );
}
