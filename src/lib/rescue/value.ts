/**
 * Rescue value estimation.
 *
 * Brokers want to know "how much money is sitting in this stale lead?".
 * Inputs we have are messy — `budget` is a free-text varchar like
 * "$500k-$650k" or "$425,000" or "around 300k". We parse best-effort
 * and apply commission + close-rate assumptions to get a projected $.
 */

const DEFAULT_AVG_COMMISSION = 9000;
const DEFAULT_CLOSE_RATE = 0.3;
const DEFAULT_COMMISSION_RATE = 0.03;

/**
 * Parse a free-text budget string into an estimated dollar amount.
 * Takes the high end of a range when one is provided so we project
 * the bigger opportunity (a $400k-$500k buyer is worth pricing
 * against $500k upside).
 */
export function parseBudget(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.toLowerCase().replace(/[$,\s]/g, "");
  const tokens = cleaned.match(/(\d+(?:\.\d+)?)([km]?)/g);
  if (!tokens || tokens.length === 0) return null;

  const values: number[] = [];
  for (const tok of tokens) {
    const m = tok.match(/^(\d+(?:\.\d+)?)([km]?)$/);
    if (!m) continue;
    let n = parseFloat(m[1]);
    if (!Number.isFinite(n)) continue;
    const suffix = m[2];
    if (suffix === "k") n *= 1_000;
    else if (suffix === "m") n *= 1_000_000;
    else if (n < 1000) n *= 1_000; // bare "500" probably means 500k for real estate
    values.push(n);
  }
  if (values.length === 0) return null;
  return Math.max(...values);
}

export interface ProjectedValueAssumptions {
  avgCommission?: number;
  closeRate?: number;
  commissionRate?: number;
}

/**
 * Project the dollar value of a lead.
 *
 * Preference order:
 *  1) If we have a parseable budget, use `budget × commissionRate × closeRate`
 *     because a $700k lead is worth multiples of a $200k lead.
 *  2) Otherwise fall back to a flat `avgCommission × closeRate` so every
 *     stale lead still has a non-zero value broker can see.
 */
export function projectedLeadValue(
  budget: string | null | undefined,
  assumptions: ProjectedValueAssumptions = {}
): number {
  const avgCommission = assumptions.avgCommission ?? DEFAULT_AVG_COMMISSION;
  const closeRate = assumptions.closeRate ?? DEFAULT_CLOSE_RATE;
  const commissionRate = assumptions.commissionRate ?? DEFAULT_COMMISSION_RATE;

  const parsed = parseBudget(budget);
  if (parsed && parsed > 0) {
    return Math.round(parsed * commissionRate * closeRate);
  }
  return Math.round(avgCommission * closeRate);
}

export const RESCUE_VALUE_DEFAULTS = {
  avgCommission: DEFAULT_AVG_COMMISSION,
  closeRate: DEFAULT_CLOSE_RATE,
  commissionRate: DEFAULT_COMMISSION_RATE,
} as const;
