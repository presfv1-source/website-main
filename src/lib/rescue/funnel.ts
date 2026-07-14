import { projectedLeadValue } from "./value";

export interface FunnelLead {
  id: string;
  rescueStatus: string | null;
  rescueSentAt: Date | null;
  status: string;
  budget: string | null;
}

export interface FunnelStep {
  count: number;
  value: number;
}

export interface RescueFunnel {
  stale: FunnelStep;
  reEngaged: FunnelStep;
  replied: FunnelStep;
  reactivated: FunnelStep;
  committed: FunnelStep;
  closed: FunnelStep;
}

const REENGAGED_STATES = new Set(["rescue_sent", "reactivated", "no_response"]);
const COMMITTED_STATUSES = new Set(["committed", "qualified", "appointment"]);
const CLOSED_STATUSES = new Set(["converted", "closed"]);

export function computeRescueFunnel(
  allLeads: FunnelLead[],
  staleLeads: FunnelLead[],
  repliedLeadIds: ReadonlySet<string>,
): RescueFunnel {
  const funnel: RescueFunnel = {
    stale: { count: 0, value: 0 },
    reEngaged: { count: 0, value: 0 },
    replied: { count: 0, value: 0 },
    reactivated: { count: 0, value: 0 },
    committed: { count: 0, value: 0 },
    closed: { count: 0, value: 0 },
  };

  for (const l of staleLeads) {
    const v = projectedLeadValue(l.budget);
    funnel.stale.count++;
    funnel.stale.value += v;
  }

  for (const l of allLeads) {
    const v = projectedLeadValue(l.budget);
    const rs = l.rescueStatus ?? "not_rescued";
    const reEngaged = !!l.rescueSentAt && REENGAGED_STATES.has(rs);
    if (reEngaged) {
      funnel.reEngaged.count++;
      funnel.reEngaged.value += v;
    }
    if (repliedLeadIds.has(l.id)) {
      funnel.replied.count++;
      funnel.replied.value += v;
    }
    if (rs === "reactivated") {
      funnel.reactivated.count++;
      funnel.reactivated.value += v;
    }
    if (reEngaged && COMMITTED_STATUSES.has(l.status)) {
      funnel.committed.count++;
      funnel.committed.value += v;
    }
    if (reEngaged && CLOSED_STATUSES.has(l.status)) {
      funnel.closed.count++;
      funnel.closed.value += v;
    }
  }

  return funnel;
}
