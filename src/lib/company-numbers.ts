import { env } from "./env.mjs";

/**
 * Company-owned numbers registry.
 *
 * These are numbers LeadHandler operates for its OWN purposes — the demo/company
 * SMS line and the branded voice/demo line — as opposed to a brokerage's
 * outbound number. Inbound traffic to these numbers must NEVER create or attach
 * a lead under a real brokerage (which would contaminate a customer's pipeline
 * with people contacting LeadHandler itself).
 *
 * Sourced from env so there is no hardcoded PII in the repo:
 *   - DEMO_FROM_NUMBER  — the demo/company SMS sender
 *   - DEMO_VOICE_NUMBER — the branded voice/demo line
 *   - COMPANY_NUMBERS   — optional comma-separated list of any additional
 *                         company-owned numbers
 */

/** Normalize to the last 10 digits so +1XXXXXXXXXX, 1XXXXXXXXXX and
 *  XXXXXXXXXX all compare equal. Returns null when there are too few digits. */
function normalize(num: string | null | undefined): string | null {
  if (!num) return null;
  const digits = num.replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.slice(-10);
}

export function getCompanyNumbers(): Set<string> {
  const raw = [
    env.server.DEMO_FROM_NUMBER,
    env.server.DEMO_VOICE_NUMBER,
    ...(env.server.COMPANY_NUMBERS
      ? env.server.COMPANY_NUMBERS.split(",")
      : []),
  ];
  const set = new Set<string>();
  for (const r of raw) {
    const n = normalize(r);
    if (n) set.add(n);
  }
  return set;
}

/**
 * True when `num` is a company-owned number (demo SMS, demo voice, or any
 * configured company number). Used to short-circuit inbound handling so these
 * numbers never spin up a brokerage lead.
 */
export function isCompanyNumber(num: string | null | undefined): boolean {
  const n = normalize(num);
  if (!n) return false;
  return getCompanyNumbers().has(n);
}
