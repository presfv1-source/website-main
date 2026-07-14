interface LeadReadSession {
  role?: string | null;
  effectiveRole?: string | null;
  dbUserId?: string | null;
  agentId?: string | null;
}

/**
 * Resolve the optional agent filter for a brokerage-scoped lead read.
 * Brokers return `undefined` (whole brokerage); agents always return a UUID,
 * falling closed when identity hydration is incomplete.
 */
export function resolveAgentLeadReadScope(
  session: LeadReadSession | null | undefined,
  noMatchAgentId: string,
): string | undefined {
  const effectiveRole = session?.effectiveRole ?? session?.role;
  if (effectiveRole !== "agent") return undefined;
  return session?.dbUserId ?? session?.agentId ?? noMatchAgentId;
}
