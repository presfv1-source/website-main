import { Suspense } from "react";
import { getSession, getDemoEnabled } from "@/lib/auth";
import { getDemoLeads, getDemoAgents } from "@/lib/demo/data";
import { EmptyState } from "@/components/app/EmptyState";
import { Skeleton } from "@/components/ui/skeleton";
import { Users } from "lucide-react";
import type { Lead, Agent } from "@/lib/types";
import { LeadsPageClient } from "./LeadsPageClient";
import {
  getLeadsForBrokerage,
  getAgentsForBrokerage,
  resolveBrokerage,
} from "@/lib/db/queries";
import { getEffectivePolicy, DEFAULT_BROKERAGE_POLICY } from "@/lib/db/schema";

async function LeadsContent() {
  const session = await getSession();
  const demoEnabled = await getDemoEnabled(session);
  let leads: Lead[] = [];
  let agents: Agent[] = [];
  let callbackSlaMins = DEFAULT_BROKERAGE_POLICY.callbackSlaMins;

  if (demoEnabled) {
    leads = getDemoLeads();
    agents = getDemoAgents();
  } else {
    try {
      const brokerage = await resolveBrokerage(session!.userId);
      const brokerageId = brokerage.id;
      callbackSlaMins = getEffectivePolicy(brokerage).callbackSlaMins;

      const [dbLeads, dbAgents] = await Promise.all([
        getLeadsForBrokerage(brokerageId, { limit: 200 }),
        getAgentsForBrokerage(brokerageId),
      ]);

      leads = (dbLeads ?? []).map((l: any) => ({
        id: l.id,
        name: l.name ?? "Unknown",
        phone: l.phone,
        email: l.email ?? "",
        status: l.status,
        source: l.source ?? "unknown",
        assignedTo: l.assignedAgentId,
        assignedAgentId: l.assignedAgentId,
        brokerageId: l.brokerageId,
        qualificationScore: l.aiScore,
        aiSummary: l.aiSummary,
        budget: l.budget,
        timeline: l.timeline,
        tags: l.tags ?? [],
        metadata: l.metadata ?? {},
        createdAt: l.createdAt?.toISOString?.() ?? l.createdAt,
        updatedAt: l.updatedAt?.toISOString?.() ?? l.updatedAt,
        assignedAt: l.assignedAt?.toISOString?.() ?? l.assignedAt ?? null,
        ownershipState: l.ownershipState ?? "ai_owned",
        ownershipChangedAt: l.ownershipChangedAt?.toISOString?.() ?? l.ownershipChangedAt ?? null,
        lastContactAt: l.lastContactAt?.toISOString?.() ?? l.lastContactAt ?? null,
        lastMessageAt: l.lastMessageAt ?? null,
        rescueStatus: l.rescueStatus ?? null,
        activeTaskType: l.activeTaskType ?? null,
        activeTaskStatus: l.activeTaskStatus ?? null,
        activeTaskDeadline: l.activeTaskDeadline ?? null,
      }));

      agents = (dbAgents ?? []).map((a: any) => ({
        id: a.id,
        name: a.name ?? a.email,
        email: a.email,
        phone: a.phone ?? "",
        active: a.isActive,
      }));
    } catch (err) {
      console.error("[leads] DB error:", err);
      leads = [];
      agents = [];
    }
  }

  const agentMap = Object.fromEntries(agents.map((a) => [a.id, a.name]));
  leads = leads.map((l) => ({
    ...l,
    assignedToName: l.assignedTo ? agentMap[l.assignedTo] ?? l.assignedToName : l.assignedToName,
  }));

  if (!demoEnabled && leads.length === 0) {
    return (
      <div className="space-y-6 sm:space-y-8">
        <EmptyState
          icon={Users}
          title="No leads yet"
          description="Connect your lead source — your website, Zillow, your CRM, or anywhere else leads come from — using your Lead Intake Link. Leads will appear here as they come in."
          action={{ label: "Connect a lead source", href: "/app/settings/webhook" }}
        />
      </div>
    );
  }

  return (
    <LeadsPageClient
      leads={leads}
      agents={agents}
      demoEnabled={demoEnabled}
      callbackSlaMins={callbackSlaMins}
    />
  );
}

export default function LeadsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-8">
          <Skeleton className="h-10 w-32" />
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      }
    >
      <LeadsContent />
    </Suspense>
  );
}
