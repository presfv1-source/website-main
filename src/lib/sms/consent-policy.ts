/**
 * Centralized consent policy for outbound auto-contact.
 *
 * This is the single source of truth for "may we auto-text this lead given
 * their consent status?". It is intentionally pure (no DB access) so it can be
 * unit-tested directly and reused by the send gate (`canSendOutbound`) and any
 * intake path that needs to reason about consent.
 *
 * Invariants (TCPA / A2P 10DLC):
 *   - `opted_out` is NEVER auto-contactable.
 *   - `unknown` (or blank) is auto-contactable ONLY for non-import sources, or
 *     for import sources when the brokerage has explicitly enabled an override.
 *   - Consent is NEVER fabricated/upgraded here. An intake path must not coerce
 *     unknown/blank/opted_out into "implied"/"explicit". Upgrades only ever go
 *     unknown → a genuinely-observed known value (e.g. lead texts us first).
 */

export type AutoContactReason =
  | "ok"
  | "consent_opted_out"
  | "consent_unknown_no_override";

export interface AutoContactInput {
  consentStatus: string | null | undefined;
  source: string | null | undefined;
  /** True when brokerage.importConsentOverride OR the legacy assume flag is on. */
  importConsentOverride: boolean;
}

export interface AutoContactResult {
  allowed: boolean;
  reason: AutoContactReason;
  detail?: string;
}

const IMPORT_SOURCE_VALUES = new Set([
  "crm",
  "crm_import",
  "import",
  "email",
  "zillow",
  "realtor",
  "homescom",
  "followupboss",
  "follow_up_boss",
  "kvcore",
  "sierra",
  "boomtown",
  "liondesk",
]);

export function isImportedSource(source: string | null | undefined): boolean {
  if (!source) return false;
  const s = source.trim().toLowerCase();
  if (IMPORT_SOURCE_VALUES.has(s)) return true;
  return s.includes("import") || s.includes("crm");
}

/**
 * Returns whether a lead may be auto-contacted based purely on consent state.
 * Other gates (opt-out rows, messaging pause, subscription, A2P, hours) live in
 * `canSendOutbound`; this helper only encodes the consent rules.
 */
export function canAutoContactLead(input: AutoContactInput): AutoContactResult {
  const status = (input.consentStatus ?? "").trim().toLowerCase();

  if (status === "opted_out") {
    return { allowed: false, reason: "consent_opted_out" };
  }

  // Treat blank as unknown — both require the same override rule for imports.
  const isUnknown = status === "" || status === "unknown";
  if (isUnknown && isImportedSource(input.source)) {
    if (!input.importConsentOverride) {
      return {
        allowed: false,
        reason: "consent_unknown_no_override",
        detail: "Imported lead consent unknown; brokerage import_consent_override is off",
      };
    }
  }

  return { allowed: true, reason: "ok" };
}

/**
 * Canonical set of consent values we persist. Anything outside this set is
 * normalized to "unknown" rather than being fabricated into a stronger value.
 */
const VALID_CONSENT_VALUES = new Set([
  "opted_in",
  "explicit",
  "implied",
  "opted_out",
  "unknown",
]);

/**
 * Sanitize an inbound consent value WITHOUT fabricating stronger consent.
 *
 * Rules:
 *   - A recognized value passes through unchanged (including "opted_out").
 *   - Anything blank/unrecognized becomes "unknown" — never "implied"/"explicit".
 *
 * Intake paths must use this instead of defaulting missing consent to a
 * permissive value.
 */
export function sanitizeIncomingConsent(raw: string | null | undefined): string {
  const v = (raw ?? "").trim().toLowerCase();
  if (VALID_CONSENT_VALUES.has(v)) return v;
  return "unknown";
}

/**
 * Deterministic, code-side opt-out phrase detection for inbound messages that
 * are NOT exact carrier keywords (STOP/STOPALL/UNSUBSCRIBE/END/QUIT). These
 * natural-language phrases must persist a hard opt-out before any LLM runs.
 *
 * Kept conservative: only clear, unambiguous opt-out intent matches so a lead
 * saying "please don't stop helping me" is not falsely opted out.
 */
const NATURAL_OPT_OUT_PATTERNS: RegExp[] = [
  /\bplease\s+stop\b/i,
  /\bstop\s+(texting|messaging|contacting|calling)\s+me\b/i,
  /\bstop\s+texting\b/i,
  /\bunsubscribe\s+me\b/i,
  /\bdo\s?n'?t\s+(text|message|contact|call)\s+me\b/i,
  /\bdo\s+not\s+(text|message|contact|call)\s+me\b/i,
  /\btake\s+me\s+off\s+(your|the|this)\s+list\b/i,
  /\bremove\s+me\s+from\s+(your|the|this)\s+list\b/i,
  /\bleave\s+me\s+alone\b/i,
];

export function isNaturalLanguageOptOut(body: string | null | undefined): boolean {
  if (!body) return false;
  const text = body.trim();
  if (!text) return false;
  return NATURAL_OPT_OUT_PATTERNS.some((re) => re.test(text));
}
