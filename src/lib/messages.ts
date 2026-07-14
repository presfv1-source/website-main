/**
 * Message helpers for the inbox / lead drawer.
 *
 * Voice events are stored as `messages` rows tagged with `metadata.type` of
 * "voice.inbound" | "voice.outbound" | "voice.transcript" | "voice.ai_response"
 * | "voice.summary". Consecutive voice events sharing a `metadata.callId`
 * (or `retellCallId` / `callSid`) are grouped into a single CallCard in the UI.
 *
 * Legacy rows used `[Voice ...]`, `[Voice AI]`, `[Voice Transcript]`,
 * `[Voice AI Response]`, `[Voice AI Transcript]`, `[Voice AI — STATUS]` body
 * prefixes; we strip those defensively for display so old data still renders
 * cleanly without a backfill migration.
 */

export type VoiceMessageType =
  | "voice.inbound"
  | "voice.outbound"
  | "voice.transcript"
  | "voice.ai_response"
  | "voice.summary";

export type MessageKind = "sms" | "voice";

export interface MessageLike {
  id: string;
  body: string;
  direction: string;
  isAiGenerated?: boolean | null;
  createdAt: string;
  metadata?: Record<string, unknown> | null;
  twilioSid?: string | null;
  deliveryStatus?: string | null;
  deliveryError?: string | null;
}

const LEGACY_BRACKET_PREFIX_RE =
  /^\s*\[Voice(?:\s+(?:AI|Call|Transcript|AI Response|AI Transcript))?(?:\s+[—–-]\s+[A-Z_]+)?\]\s*/i;

/** Strip legacy `[Voice ...]` style prefixes from a message body for display. */
export function stripLegacyBracketPrefix(body: string | null | undefined): string {
  if (!body) return "";
  return body.replace(LEGACY_BRACKET_PREFIX_RE, "").trim();
}

/** Returns true if the body starts with a legacy `[Voice ...]` bracket prefix. */
export function hasLegacyVoiceBracket(body: string | null | undefined): boolean {
  if (!body) return false;
  return LEGACY_BRACKET_PREFIX_RE.test(body);
}

// A leading status tag the pipeline prepends to some AI summaries, e.g.
// "[NEEDS REVIEW] High intent but missing required info." The tag duplicates
// the status pill the broker already sees, so we strip it for display rather
// than backfilling every stored row.
const LEADING_STATUS_TAG_RE = /^\s*\[[^\]]{1,40}\]\s*/;

/** Strip a leading `[STATUS]` tag from an AI summary / note for display. */
export function stripStatusTag(text: string | null | undefined): string {
  if (!text) return "";
  return text.replace(LEADING_STATUS_TAG_RE, "").trim();
}

export interface SystemMessageDisplay {
  /** Short headline for the amber system bubble. */
  title: string;
  /** Plain-English explanation a broker can act on (no raw reason codes). */
  explanation: string;
  /** The AI's unsent draft, when the stored body is a real draft (not a note). */
  draft: string | null;
}

// Plain-English copy for the `metadata.reason` codes that can land on a
// `system.gate_drop` / `system.send_attempt_failed` message. Keys are the raw
// (lower-case) reason codes emitted by canSendOutbound / the send layer. The
// previous UI rendered the raw code (CSS-uppercased to e.g. "A2P_NOT_READY"),
// which read as nonsense to brokers.
const SYSTEM_REASON_COPY: Record<string, string> = {
  a2p_not_ready:
    "Texting isn't live yet — your carrier registration (A2P 10DLC) is still pending, so the AI's reply couldn't be sent.",
  missing_twilio_config:
    "No texting number is connected yet. Add one in Settings to start sending replies.",
  no_valid_sender:
    "No texting number is connected yet. Add one in Settings to start sending replies.",
  messaging_paused:
    "Messaging is paused for your brokerage. Turn it back on in Settings to resume.",
  subscription_inactive:
    "Your subscription is inactive, so outbound texting is paused. Reactivate it to resume.",
  lead_opted_out: "This lead opted out of texts, so the AI didn't reply.",
  tenant_opted_out: "This lead opted out of texts, so the AI didn't reply.",
  global_suppression: "This lead opted out of texts, so the AI didn't reply.",
  consent_opted_out: "This lead opted out of texts, so the AI didn't reply.",
  consent_unknown_no_override:
    "We don't have texting consent for this lead yet, so the AI held off.",
  outside_messaging_hours:
    "It's outside your texting hours, so the AI will follow up during business hours.",
};

/**
 * Plain-English copy for a single outbound-block reason code, for use in
 * toasts when a manual/AI send is rejected (e.g. the `OUTBOUND_BLOCKED`
 * response from POST /leads/:id/messages). Falls back to a generic line so
 * the broker always gets actionable feedback instead of a silent failure.
 */
export function describeSendBlockReason(reason: string | null | undefined): string {
  const normalized = (reason ?? "").toLowerCase();
  const key = normalized.startsWith("subscription_") ? "subscription_inactive" : normalized;
  return SYSTEM_REASON_COPY[key] ?? "This message couldn't be sent.";
}

/**
 * Turn a stored `system.*` message into broker-friendly display copy. Maps the
 * raw reason code to a plain-English explanation and, for gate-drops where the
 * stored body is the AI's unsent reply, surfaces that text as a labelled draft
 * instead of as a bare "System" announcement.
 */
export function systemMessageCopy(
  metaType: string | null | undefined,
  reason: string | null | undefined,
  body: string | null | undefined,
): SystemMessageDisplay {
  const cleanBody = stripLegacyBracketPrefix(body);
  const normalized = (reason ?? "").toLowerCase();
  // Collapse subscription_canceled / subscription_past_due / … into one bucket.
  const key = normalized.startsWith("subscription_") ? "subscription_inactive" : normalized;
  const known = SYSTEM_REASON_COPY[key];

  if (known) {
    // For gate-drops the body is the AI's drafted reply; the paused/subscription
    // paths instead store a "Skipped: …" note we don't want to echo verbatim.
    const isDraft = !!cleanBody && !/^skipped:/i.test(cleanBody);
    const title = metaType === "system.send_attempt_failed" ? "Reply not delivered" : "AI reply not sent";
    return { title, explanation: known, draft: isDraft ? cleanBody : null };
  }

  // Unknown system message — show its note as the message, never a raw code.
  return { title: "System", explanation: cleanBody || "System update.", draft: null };
}

/**
 * Classify a message as either an SMS bubble or part of a voice call group.
 * Looks at modern `metadata.type` first, then falls back to bracket detection
 * for legacy rows.
 */
export function getMessageKind(msg: MessageLike): MessageKind {
  const t = (msg.metadata as Record<string, unknown> | null | undefined)?.type;
  if (typeof t === "string" && t.startsWith("voice.")) return "voice";
  // Legacy values written before the redesign:
  if (typeof t === "string" && (
    t === "voice_call" ||
    t === "voice_transcript" ||
    t === "voice_ai_response" ||
    t === "retell_call_started" ||
    t === "retell_call_transcript" ||
    t === "retell_call_summary"
  )) return "voice";
  if (hasLegacyVoiceBracket(msg.body)) return "voice";
  return "sms";
}

/** Resolve a stable call id used to group voice events into one CallCard. */
export function getCallId(msg: MessageLike): string | null {
  const meta = (msg.metadata as Record<string, unknown> | null | undefined) ?? {};
  const candidates = [meta.callId, meta.retellCallId, meta.callSid, msg.twilioSid];
  for (const c of candidates) {
    if (typeof c === "string" && c.length > 0) return c;
  }
  return null;
}

export interface CallGroup {
  kind: "call";
  id: string;
  callId: string;
  startedAt: string;
  endedAt: string;
  inbound: boolean;
  durationMs: number;
  summary: string | null;
  transcript: string | null;
  aiResponse: string | null;
  status: string | null;
  committed: boolean;
  events: MessageLike[];
}

export interface SmsItem {
  kind: "sms";
  id: string;
  message: MessageLike;
}

export type ThreadItem = CallGroup | SmsItem;

/**
 * Group a chronological message list into a thread of SMS bubbles +
 * collapsed voice CallGroups. Voice events sharing a callId collapse into
 * one CallGroup positioned at the latest event timestamp.
 */
export function buildThread(messages: MessageLike[]): ThreadItem[] {
  const items: ThreadItem[] = [];
  const callIndex = new Map<string, CallGroup>();

  for (const msg of messages) {
    if (getMessageKind(msg) === "sms") {
      items.push({ kind: "sms", id: msg.id, message: msg });
      continue;
    }
    const callId = getCallId(msg) ?? `call-${msg.id}`;
    let group = callIndex.get(callId);
    if (!group) {
      group = {
        kind: "call",
        id: `call-${callId}`,
        callId,
        startedAt: msg.createdAt,
        endedAt: msg.createdAt,
        inbound: msg.direction === "inbound",
        durationMs: 0,
        summary: null,
        transcript: null,
        aiResponse: null,
        status: null,
        committed: false,
        events: [],
      };
      callIndex.set(callId, group);
      items.push(group);
    }
    group.events.push(msg);
    if (new Date(msg.createdAt).getTime() < new Date(group.startedAt).getTime()) {
      group.startedAt = msg.createdAt;
    }
    if (new Date(msg.createdAt).getTime() > new Date(group.endedAt).getTime()) {
      group.endedAt = msg.createdAt;
    }

    const meta = (msg.metadata as Record<string, unknown> | null | undefined) ?? {};
    const type = typeof meta.type === "string" ? meta.type : "";
    const dur = typeof meta.durationMs === "number" ? meta.durationMs : 0;
    if (dur > group.durationMs) group.durationMs = dur;

    const cleanBody = stripLegacyBracketPrefix(msg.body);

    if (type === "voice.summary" || type === "retell_call_summary") {
      group.summary = cleanBody;
      if (typeof meta.status === "string") group.status = meta.status;
      if (meta.committed === true) group.committed = true;
    } else if (type === "voice.transcript" || type === "voice_transcript" || type === "retell_call_transcript") {
      group.transcript = group.transcript
        ? `${group.transcript}\n${cleanBody}`
        : cleanBody;
    } else if (type === "voice.ai_response" || type === "voice_ai_response") {
      group.aiResponse = cleanBody;
    } else if (type === "voice.inbound" || type === "voice_call") {
      group.inbound = true;
    } else if (type === "voice.outbound" || type === "retell_call_started") {
      // outbound bridge event from us; keep direction from first inbound
    }
  }
  return items;
}

/** Format a duration in ms to "1m 23s" / "0:42". */
export function formatCallDuration(ms: number): string {
  if (!ms || ms < 0) return "—";
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

/** Short preview text for a message — strips brackets, single line. */
export function previewBody(body: string | null | undefined, max = 120): string {
  const cleaned = stripLegacyBracketPrefix(body).replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  return cleaned.slice(0, max - 1) + "…";
}

/**
 * Build a one-line preview for a list / header given a message that may be
 * a voice event. For voice events we describe the call instead of dumping
 * raw transcript text.
 */
export function summarizeForPreview(msg: MessageLike | null | undefined): string {
  if (!msg) return "";
  if (getMessageKind(msg) === "sms") return previewBody(msg.body);
  const meta = (msg.metadata as Record<string, unknown> | null | undefined) ?? {};
  const type = typeof meta.type === "string" ? meta.type : "";
  if (type === "voice.summary" || type === "retell_call_summary") {
    return `Call summary: ${previewBody(msg.body, 100)}`;
  }
  if (type === "voice.transcript" || type === "voice_transcript" || type === "retell_call_transcript") {
    return `Voice call · ${previewBody(msg.body, 80)}`;
  }
  if (msg.direction === "inbound") return "Inbound voice call";
  return "AI voice call";
}
