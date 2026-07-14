export interface LeadWorkspaceLoadError {
  title: string;
  description: string;
  canRetry: boolean;
}

/** Human-safe copy for the canonical workspace's loading failures. */
export function leadWorkspaceErrorForStatus(
  status: number | "network",
): LeadWorkspaceLoadError {
  if (status === 401 || status === 403) {
    return {
      title: "You can't open this lead",
      description:
        "It may belong to another team or no longer be assigned to you.",
      canRetry: false,
    };
  }
  if (status === 404) {
    return {
      title: "Lead not found",
      description: "This lead may have been removed or the link may be out of date.",
      canRetry: false,
    };
  }
  return {
    title: "Lead details are temporarily unavailable",
    description: "Your lead is safe. Try loading the workspace again.",
    canRetry: true,
  };
}

export interface CrmLinkEvent {
  type: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
}

export interface CrmLinkState {
  label: string;
  tone: "success" | "neutral" | "waiting" | "attention";
}

function newestEvent(events: CrmLinkEvent[]): CrmLinkEvent | undefined {
  return events.reduce<CrmLinkEvent | undefined>((latest, event) => {
    if (!latest) return event;
    return Date.parse(event.createdAt) > Date.parse(latest.createdAt) ? event : latest;
  }, undefined);
}

function isKnownCrmFailure(event: CrmLinkEvent): boolean {
  const type = event.type.toLowerCase();
  if (!type.includes("crm")) return false;
  if (/(fail|error|dead)/.test(type)) return true;
  const metadataState = [
    event.metadata?.status,
    event.metadata?.outcome,
    event.metadata?.result,
  ]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
  return /(fail|error|dead)/.test(metadataState);
}

/** Evidence-based CRM health: a record ID proves linkage, not write-back success. */
export function resolveCrmLinkState(
  events: CrmLinkEvent[],
  hasExternalLeadId: boolean,
  formatRelative: (createdAt: string) => string,
): CrmLinkState {
  const latestSuccess = newestEvent(events.filter((event) => event.type === "crm.synced"));
  const latestFailure = newestEvent(events.filter(isKnownCrmFailure));
  const failureIsCurrent =
    latestFailure &&
    (!latestSuccess || Date.parse(latestFailure.createdAt) > Date.parse(latestSuccess.createdAt));

  if (failureIsCurrent) {
    return { label: "Latest update needs attention", tone: "attention" };
  }
  if (latestSuccess) {
    return {
      label: `Last update sent ${formatRelative(latestSuccess.createdAt)}`,
      tone: "success",
    };
  }
  if (hasExternalLeadId) {
    return { label: "Lead record linked", tone: "neutral" };
  }
  return { label: "Waiting for a linked record", tone: "waiting" };
}
