export type RoutingMode = "round-robin" | "broker-only" | "rules-based";

export const DEFAULT_COMMITMENT_FLOW_BY_MODE: Record<RoutingMode, boolean> = {
  "round-robin": true,
  "rules-based": true,
  "broker-only": false,
};

export function isValidRoutingMode(value: unknown): value is RoutingMode {
  return value === "round-robin" || value === "broker-only" || value === "rules-based";
}

export function resolveCommitmentFlowByMode(
  raw: unknown,
): Record<RoutingMode, boolean> {
  const out: Record<RoutingMode, boolean> = { ...DEFAULT_COMMITMENT_FLOW_BY_MODE };
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const r = raw as Record<string, unknown>;
    for (const mode of Object.keys(out) as RoutingMode[]) {
      if (typeof r[mode] === "boolean") out[mode] = r[mode] as boolean;
    }
  }
  return out;
}

export function isCommitmentFlowEnabledForBrokerage(brokerage: {
  commitmentSystemEnabled?: boolean | null;
  commitmentFlowByMode?: unknown;
  routingMode?: string | null;
}): boolean {
  if (brokerage.commitmentSystemEnabled === false) return false;
  const mode: RoutingMode = isValidRoutingMode(brokerage.routingMode)
    ? brokerage.routingMode
    : "round-robin";
  const resolved = resolveCommitmentFlowByMode(brokerage.commitmentFlowByMode);
  return resolved[mode];
}

/**
 * Operational routing mode (Task #93). The persisted `routingMode` describes
 * the assignment algorithm; this helper layers in the brokerage's claim
 * timeout to distinguish:
 *   - `normal` — assign first, then offer a slot.
 *   - `claim`  — broker-only or rules-based with a claim window: offer the
 *                callback, leave the lead `COMMITTED_UNASSIGNED`, and let
 *                agents claim within `claimTimeoutMinutes`. After the
 *                window expires the claim-timeout cron escalates / re-routes.
 *   - `manual` — broker-only with no claim window: owner manually assigns.
 */
export type OperationalRoutingMode = "normal" | "claim" | "manual";

export function getRoutingMode(brokerage: {
  routingMode?: string | null;
  claimTimeoutMinutes?: number | null;
}): OperationalRoutingMode {
  const mode: RoutingMode = isValidRoutingMode(brokerage.routingMode)
    ? brokerage.routingMode
    : "round-robin";
  const claimTimeout = brokerage.claimTimeoutMinutes ?? 0;

  if (mode === "broker-only") {
    return claimTimeout > 0 ? "claim" : "manual";
  }
  // round-robin / rules-based always auto-assign first.
  return "normal";
}
