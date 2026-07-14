/**
 * Display-layer humanizer for internal status codes, reason strings, bracket
 * tags, and raw provider errors.
 *
 * Internal codes and technical dumps must never reach a human-facing surface
 * (broker/agent UI, notification emails). Route any string that might carry an
 * internal code through the helpers here at render / email-build time.
 *
 * This module is intentionally dependency-free so it is safe to import from
 * both server code and "use client" components.
 */

/** Shown for any technical code we do not have a friendly mapping for. */
export const UNMAPPED_STATUS_COPY =
  "Something here needs a quick look — we've flagged it.";

/** Shown when a text-messaging provider error would otherwise leak to a human. */
export const PROVIDER_ERROR_COPY =
  "We couldn't reach the texting provider just now — showing the last verified status.";

/**
 * Exact / prefix map from internal code -> plain English. Keys are matched
 * case-insensitively against the code "head" (text before the first ":" and,
 * failing that, the first whitespace-delimited token).
 */
const CODE_MAP: Record<string, string> = {
  // --- Conversation / escalation reasons ---
  conversation_loop_detected:
    "The conversation was going in circles, so the AI paused and asked a person to step in.",
  policy_reengaged:
    "No agent replied in time, so the AI stepped back in to keep the lead warm.",
  continuity_re_engaged:
    "No agent replied in time, so the AI stepped back in to keep the lead warm.",
  route_failed:
    "We received a text but couldn't match it to your account — support has been notified.",
  duplicate_messaging_service:
    "We received a text but couldn't match it to your account — support has been notified.",
  voice_commit:
    "We followed up on a phone call and flagged this for a person to review.",
  manual_takeover: "An agent took over the conversation.",
  return_to_ai: "Handed back to the AI to follow up.",

  // --- needs_action_reason values ---
  agent_silent: "Agent has not followed up yet.",
  needs_review: "Needs your attention.",
  needs_action: "Needs information.",
  human_review_required: "Needs your attention.",
  intent_unclear: "Intent is not confirmed yet.",
  no_lead_response: "No reply from the lead yet.",
  no_assigned_agent: "Waiting to be assigned to an agent.",
  missing_consent:
    "We need to confirm this lead agreed to be contacted before texting.",
  inbound_processing_failed:
    "We hit a snag processing this lead's text — it's being retried automatically.",
  failed_sms_delivery: "A text to this lead didn't go through.",
  callback_window: "Follow-up time",
  confirmed_consult: "Consultation",

  // --- conversation_state / ownership_state values ---
  handed_off: "Handed off to a person.",
  human_owned: "A person is handling this lead.",
  team_queue: "Waiting in the shared team queue.",
  ai_owned: "The AI is handling this lead.",
  ai_conversing: "The AI is talking with this lead.",
  committed: "The lead agreed to a next step.",
  qualified: "This lead is qualified.",

  // --- report fallbacks ---
  unknown: UNMAPPED_STATUS_COPY,
};

/** Matches a raw provider error / JSON dump that must never reach a human. */
const PROVIDER_ERROR_RE =
  /(twilio\s*api\s*\d+)|(\{?"code"\s*:\s*\d+)|(\bstatus\s*\d{3}\b:\s*\{)/i;

/** Plain-language replacement for provider and messaging-system errors. */
export const BROKER_PROVIDER_ERROR_COPY =
  "We couldn't send that text just now. We've marked it for follow-up.";

/** Technical provider terms that can appear in otherwise human-written text. */
const TECHNICAL_PROVIDER_RE = /\b(twilio|retell|webhook|payload|provider|sid)\b/i;

/** A bare technical code token, e.g. "conversation_loop_detected". */
const BARE_CODE_RE = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g;

/** A technical bracket tag, e.g. "[AGENT Q PENDING]". */
const BRACKET_TAG_RE = /\[[A-Z0-9][A-Z0-9 _/-]*\]\s*/g;

function isCodeLike(token: string): boolean {
  return /^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(token);
}

/** Derive the candidate lookup keys from a reason string. */
function codeHeads(raw: string): { full: string; first: string } {
  const beforeColon = raw.split(":")[0].trim();
  const first = beforeColon.split(/\s+/)[0] ?? beforeColon;
  return { full: beforeColon.toLowerCase(), first: first.toLowerCase() };
}

/**
 * True when the string contains something that should never be shown to a
 * human as-is (snake_case code, bracket tag, or provider error dump).
 */
export function containsTechnicalCode(
  input: string | null | undefined,
): boolean {
  if (!input) return false;
  const s = String(input);
  BARE_CODE_RE.lastIndex = 0;
  BRACKET_TAG_RE.lastIndex = 0;
  return (
    BARE_CODE_RE.test(s) ||
    BRACKET_TAG_RE.test(s) ||
    PROVIDER_ERROR_RE.test(s)
  );
}

/**
 * Humanize a value that is expected to be a single internal code
 * (e.g. "conversation_loop_detected" or "policy_reengaged: agent silent").
 * Non-code human text is returned unchanged.
 */
export function humanizeCode(raw: string | null | undefined): string {
  if (!raw) return "";
  const s = String(raw).trim();
  if (!s) return "";
  const { full, first } = codeHeads(s);
  if (CODE_MAP[full]) return CODE_MAP[full];
  if (CODE_MAP[first]) return CODE_MAP[first];
  if (PROVIDER_ERROR_RE.test(s)) return BROKER_PROVIDER_ERROR_COPY;
  if (isCodeLike(first) || isCodeLike(full)) return UNMAPPED_STATUS_COPY;
  return s;
}

/**
 * Humanize free-form text that may embed internal codes, bracket tags, or a
 * provider error. Strips technical fragments and swaps known codes for plain
 * English. Anything left that still looks like a raw code becomes the friendly
 * unmapped-status sentence.
 */
export function humanizeText(input: string | null | undefined): string {
  if (!input) return "";
  let s = String(input).trim();
  if (!s) return "";

  // Whole string is a single code (optionally with a trailing detail clause).
  const { full, first } = codeHeads(s);
  if (CODE_MAP[full]) return CODE_MAP[full];
  if (CODE_MAP[first] && isCodeLike(first)) {
    return CODE_MAP[first];
  }

  // Raw provider error dump anywhere -> generic copy.
  if (PROVIDER_ERROR_RE.test(s)) {
    if (isCodeLike(first) || s.length < 80) return BROKER_PROVIDER_ERROR_COPY;
    s = s.replace(PROVIDER_ERROR_RE, BROKER_PROVIDER_ERROR_COPY);
  }

  // Plain-English sentences can still contain provider jargon. Replace the
  // whole sentence because the surrounding text is not reliable broker copy.
  if (TECHNICAL_PROVIDER_RE.test(s)) return BROKER_PROVIDER_ERROR_COPY;

  // Strip technical bracket tags like "[AGENT Q PENDING]".
  s = s.replace(BRACKET_TAG_RE, "").trim();

  // Replace any remaining bare code tokens with their friendly text.
  s = s.replace(BARE_CODE_RE, (token) => {
    const mapped = CODE_MAP[token.toLowerCase()];
    return mapped ?? UNMAPPED_STATUS_COPY;
  });

  // Collapse consecutive duplicate fallback sentences. A summary carrying
  // several unknown codes in a row would otherwise render the same
  // "Something here needs a quick look…" line multiple times back-to-back.
  const escapedUnmapped = UNMAPPED_STATUS_COPY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  s = s.replace(
    new RegExp(`${escapedUnmapped}(?:[\\s.]*${escapedUnmapped})+`, "g"),
    UNMAPPED_STATUS_COPY,
  );

  s = s.replace(/\s{2,}/g, " ").trim();
  return s || UNMAPPED_STATUS_COPY;
}

/** Alias used at AI-summary render sites for readability. */
export function humanizeSummary(
  input: string | null | undefined,
): string {
  return humanizeText(input);
}

/**
 * Friendly labels for a commitment-detail code head. Unlike CODE_MAP these are
 * short prefixes because the commitment detail carries a human time clause
 * ("callback_window: Tue, Jul 7 at 12:15 PM") we want to KEEP, not discard.
 */
const COMMITMENT_LABELS: Record<string, string> = {
  callback_window: "Call",
  confirmed_consult: "Consult",
};

/**
 * Humanize a lead's `commitmentDetail` for display (e.g. the leads-table
 * "next step" chip). Splits the internal code head from the human time clause
 * so "callback_window: Tuesday, Jul 7 at 12:15 PM" renders as
 * "Call — Tuesday, Jul 7 at 12:15 PM" instead of leaking the raw code. Falls
 * back to the general humanizer for anything without a recognized head.
 */
export function humanizeCommitmentDetail(
  raw: string | null | undefined,
): string {
  if (!raw) return "";
  const s = String(raw).trim();
  if (!s) return "";
  const idx = s.indexOf(":");
  if (idx !== -1) {
    const head = s.slice(0, idx).trim().toLowerCase();
    const detail = s.slice(idx + 1).trim();
    const label = COMMITMENT_LABELS[head];
    if (label) return detail ? `${label} — ${detail}` : label;
  } else {
    const label = COMMITMENT_LABELS[s.toLowerCase()];
    if (label) return label;
  }
  return humanizeText(s);
}

const INTENT_LABELS: Record<string, string> = {
  buy: "Buying",
  buyer: "Buying",
  buying: "Buying",
  sell: "Selling",
  seller: "Selling",
  selling: "Selling",
  both: "Buying and selling",
  invest: "Investing",
  investor: "Investing",
  investing: "Investing",
  rent: "Renting",
  renter: "Renting",
  renting: "Renting",
};

/** Keep intent values useful to a broker without exposing model vocabulary. */
export function humanizeIntent(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim().toLowerCase();
  if (!value || ["unknown", "unclear", "not sure", "n/a", "na"].includes(value)) {
    return "Not captured";
  }
  const normalized = value.replace(/[\s_-]+/g, " ");
  return INTENT_LABELS[value] ?? humanizeText(normalized).replace(/^./, (c) => c.toUpperCase());
}

/**
 * For internal admin alert emails (to the founder). Returns a human sentence
 * first, then — only when the source actually carried a technical code — a
 * final "Ref: <raw>" line for debugging.
 */
export function humanizeForAdmin(raw: string | null | undefined): string {
  const source = (raw ?? "").toString().trim();
  if (!source) return "";
  const human = humanizeText(source);
  if (human && human !== source && containsTechnicalCode(source)) {
    return `${human}\n\nRef: ${source}`;
  }
  return human || source;
}
