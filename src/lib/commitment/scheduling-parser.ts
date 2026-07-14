/**
 * Free-form scheduling intent parser.
 *
 * Task #94. Real leads almost never reply with "1" or "2". They say things
 * like "tomorrow at 4", "Friday morning", "after work", "not today but
 * Wednesday", "can they call me at 2?". This module turns such replies into
 * a small, well-typed intent the SMS/voice handlers can act on.
 *
 * The contract is intentionally narrow. The parser only does pattern
 * recognition and ISO-time anchoring against a `now` and `tz`. It does NOT
 * decide policy (after-hours coercion, committing the slot, etc.) — callers
 * own that.
 */

export type SchedulingIntent =
  | {
      kind: "specific";
      /** ISO timestamp in UTC. */
      at: string;
      confidence: number;
    }
  | {
      kind: "vague";
      hint: "morning" | "afternoon" | "evening" | "after_work" | "lunch";
      /** ISO date (YYYY-MM-DDT00:00:00.000Z midnight UTC for the local day) if a day was named. */
      day?: string;
    }
  | {
      kind: "negative_window";
      /**
       * Either or both may be set. `day` is an ISO midnight (in tz) for a
       * named excluded day. `range` is an hour-of-day exclusion window in the
       * conversation's tz: `before: 15` means "exclude any time at hour < 15",
       * `after: 17` means "exclude any time at hour >= 17". Both can co-exist.
       */
      excludes: {
        day?: string;
        range?: { before?: number; after?: number };
      };
    }
  | {
      kind: "third_party";
      target: "lead" | "agent";
      at?: string;
    }
  | {
      kind: "contradiction";
      /** Short, human-readable reason describing the conflict the parser saw. */
      reason: string;
    }
  | { kind: "unknown" };

export interface BusinessHoursLite {
  /** 0=Sun..6=Sat */
  days: number[];
  /** Hour-of-day, 0..23 */
  start: number;
  end: number;
}

export interface ParseSchedulingOpts {
  brokerageHours?: BusinessHoursLite | null;
  agentHours?: BusinessHoursLite | null;
  /** "now" anchor; defaults to the current wall clock. */
  now?: Date;
  /** IANA tz used to interpret day-of-week and hour numbers. */
  tz?: string;
}

const DAY_TOKENS: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

const VAGUE_HINTS: Array<{ pattern: RegExp; hint: "morning" | "afternoon" | "evening" | "after_work" | "lunch" }> = [
  { pattern: /\b(after\s*work|after[\-\s]?5|after\s*5\s*(pm)?|end\s*of\s*(the\s*)?day|once\s*i'?m?\s*off)\b/i, hint: "after_work" },
  { pattern: /\b(lunch(time)?|noon|midday)\b/i, hint: "lunch" },
  { pattern: /\b(morning|am|early)\b/i, hint: "morning" },
  { pattern: /\b(afternoon|early\s*pm|mid\s*day)\b/i, hint: "afternoon" },
  { pattern: /\b(evening|tonight|night|late)\b/i, hint: "evening" },
];

const THIRD_PARTY_RE = /\b(can|could|should|would)\s+(they|he|she|the\s+agent|your\s+agent)\b.*?\b(call|text|reach\s*out|ring|hit\s*me\s*up)\b/i;
const CALL_ME_RE = /\b(call|text|ring|hit)\s+me\b/i;
const DAY_NAME_PATTERN =
  "sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?";
const DAY_REF_PATTERN = `today|tomorrow|${DAY_NAME_PATTERN}`;

/**
 * Parse a free-form reply into a scheduling intent.
 *
 * Order of checks (first match wins):
 *   1. third-party ("can they call me at 2?")
 *   2. negative_window ("not today" / "not Wednesday")
 *   3. specific time anchored to a day or "tomorrow"/"today"/"next week"
 *   4. vague hint ("morning"/"afternoon"/"evening"/"after work"/"lunch")
 *   5. unknown
 */
export function parseSchedulingIntent(
  reply: string,
  opts: ParseSchedulingOpts = {},
): SchedulingIntent {
  const text = (reply ?? "").trim();
  if (!text) return { kind: "unknown" };
  const lower = text.toLowerCase();
  const now = opts.now ?? new Date();
  const tz = opts.tz ?? "America/New_York";

  // 0) Contradiction / risky — "tomorrow but not tomorrow", "wednesday actually
  //    no friday", "morning... actually evening", "yes no", "anytime never".
  //    These should NEVER be inferred as a commitment — caller routes them to
  //    HUMAN_REVIEW immediately.
  const contradiction = detectContradiction(lower);
  if (contradiction) {
    return { kind: "contradiction", reason: contradiction };
  }

  // 1) Third-party — "can they call me at 2?"
  if (THIRD_PARTY_RE.test(lower) || (CALL_ME_RE.test(lower) && /\b(can|could|please|pls)\b/.test(lower))) {
    const at = parseExplicitTime(lower, now, tz);
    return { kind: "third_party", target: "lead", at };
  }

  const preferredAfterNegative = extractPreferredDayAfterNegative(lower, now, tz);
  if (preferredAfterNegative) {
    return {
      kind: "vague",
      hint: preferredAfterNegative.hint,
      day: preferredAfterNegative.day,
    };
  }

  // 2) Negative window — "not today, but Wednesday" / "not Wednesday" /
  //    "not before 3pm" / "not after 5". Either or both may match.
  const negDay = extractNegativeDay(lower, now, tz);
  const negRange = extractNegativeRange(lower);
  if (negDay || negRange) {
    const excludes: { day?: string; range?: { before?: number; after?: number } } = {};
    if (negDay) excludes.day = negDay;
    if (negRange) excludes.range = negRange;
    return { kind: "negative_window", excludes };
  }

  // 3) Specific time
  const specific = parseExplicitTime(lower, now, tz);
  if (specific) {
    return { kind: "specific", at: specific, confidence: 0.85 };
  }

  // 4) Vague hint — possibly anchored to a day
  for (const { pattern, hint } of VAGUE_HINTS) {
    if (pattern.test(lower)) {
      const day = extractDayAnchor(lower, now, tz);
      return day ? { kind: "vague", hint, day } : { kind: "vague", hint };
    }
  }

  // Day-only without a time hint → treat as vague "afternoon" anchored to that day.
  const bareDay = extractDayAnchor(lower, now, tz);
  if (bareDay) {
    return { kind: "vague", hint: "afternoon", day: bareDay };
  }

  return { kind: "unknown" };
}

// ---------------------------------------------------------------------------
// Helpers — kept module-private; the public surface is `parseSchedulingIntent`.
// ---------------------------------------------------------------------------

/**
 * Return ISO of the next time matching an explicit "{hour}{am|pm}" or
 * "{hour}:{mm} {am|pm}" anchored to a day mention in the reply (or "today"/
 * "tomorrow"). Returns null if no clear time is present.
 */
function parseExplicitTime(lower: string, now: Date, tz: string): string | undefined {
  const timeMatch = lower.match(/\b(at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/);
  let hour: number | null = null;
  let minute = 0;
  if (timeMatch) {
    hour = parseInt(timeMatch[2], 10);
    minute = timeMatch[3] ? parseInt(timeMatch[3], 10) : 0;
    const meridiem = timeMatch[4].replace(/\./g, "").toLowerCase();
    if (meridiem === "pm" && hour !== 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
  } else {
    // "at 4" / "around 2" — assume PM during business hours, AM otherwise.
    const bareHourMatch = lower.match(/\b(?:at|around|by|@)\s+(\d{1,2})(?::(\d{2}))?\b(?!\s*(?:am|pm))/);
    if (bareHourMatch) {
      let h = parseInt(bareHourMatch[1], 10);
      if (h >= 1 && h <= 7) h += 12; // 1-7 → afternoon
      hour = h;
      minute = bareHourMatch[2] ? parseInt(bareHourMatch[2], 10) : 0;
    } else {
      // Compact / separator clock WITHOUT a meridiem: "12 15", "12.15",
      // "12:15", "1 30". Two number groups separated by space/dot/colon where
      // the second is a 2-digit minute. Leads routinely type the time this way
      // ("12 15 works for me") and it previously fell through unparsed, so we
      // silently booked the first proposed slot instead of their time. We do
      // NOT parse bare digit runs like "1215" or "500" — those collide with
      // budgets/zips and would produce false commitments.
      const compactMatch = lower.match(/\b(\d{1,2})[\s.:](\d{2})\b(?!\s*(?:am|pm|a\.m\.|p\.m\.))/);
      if (compactMatch) {
        const h = parseInt(compactMatch[1], 10);
        const m = parseInt(compactMatch[2], 10);
        if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
          hour = h >= 1 && h <= 7 ? h + 12 : h; // 1-7 → afternoon; 8-12 as-is
          minute = m;
        }
      }
    }
  }

  const dayAnchor = extractDayAnchor(lower, now, tz);
  if (hour === null && !dayAnchor) return undefined;

  // If no time was given but a day was, do not invent an hour — that's a
  // vague intent. Caller will route that through the "vague" branch.
  if (hour === null) return undefined;

  // Resolve the day. Prefer dayAnchor; otherwise infer:
  //   - if "tomorrow" present, +1 day
  //   - if explicit time has already passed today, +1 day
  //   - else today
  const target = dayAnchor ? new Date(dayAnchor) : new Date(now);
  if (!dayAnchor && /tomorrow/.test(lower)) {
    target.setUTCDate(target.getUTCDate() + 1);
  }

  // Compose the wall-clock time in the target tz, then convert back to UTC.
  const iso = composeWallClockIso(target, hour, minute, tz);
  if (!iso) return undefined;
  const date = new Date(iso);
  if (isNaN(date.getTime())) return undefined;

  // If the resolved time is in the past (anchor was today and the hour
  // already passed), bump by one day.
  if (!dayAnchor && date.getTime() <= now.getTime()) {
    const bumped = new Date(date.getTime() + 24 * 60 * 60 * 1000);
    return bumped.toISOString();
  }
  return date.toISOString();
}

function extractDayAnchor(lower: string, now: Date, tz: string): string | undefined {
  // "today" / "tomorrow" / "next week"
  if (/\btoday\b/.test(lower)) {
    return startOfTzDayIso(now, tz);
  }
  if (/\btomorrow\b/.test(lower)) {
    const t = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    return startOfTzDayIso(t, tz);
  }
  if (/\bnext\s*week\b/.test(lower)) {
    // First weekday next week (Mon).
    const t = new Date(now);
    const day = inTzDayOfWeek(t, tz);
    const daysUntilMon = ((1 - day + 7) % 7) || 7; // at least +7 if today is Mon
    const next = new Date(t.getTime() + daysUntilMon * 24 * 60 * 60 * 1000);
    return startOfTzDayIso(next, tz);
  }

  // Named day-of-week — pick the next future occurrence (today counts only
  // when the lead is referring to today, but we already handled "today").
  const dayNameMatch = lower.match(/\b(sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (dayNameMatch) {
    const wanted = DAY_TOKENS[dayNameMatch[1]];
    if (wanted === undefined) return undefined;
    const todayDow = inTzDayOfWeek(now, tz);
    const delta = ((wanted - todayDow + 7) % 7) || 7;
    const target = new Date(now.getTime() + delta * 24 * 60 * 60 * 1000);
    return startOfTzDayIso(target, tz);
  }
  return undefined;
}

/**
 * Detect contradictory or risky replies. Returns a short reason string or
 * undefined. Conservative on purpose — we only flag clear self-conflicts.
 */
function detectContradiction(lower: string): string | undefined {
  // "yes no" / "no yes"
  if (/\b(yes|yeah|yep)\s+(no|nope)\b/.test(lower) || /\b(no|nope)\s+(yes|yeah|yep)\b/.test(lower)) {
    return "yes_and_no";
  }
  // "anytime ... never" or "never ... anytime"
  if ((/\b(anytime|whenever)\b/.test(lower) && /\bnever\b/.test(lower))) {
    return "anytime_and_never";
  }
  // "actually no" / "scratch that" / "wait no" — explicit retraction without a
  // followup that re-resolves. We only flag if there's no clear day/time AFTER
  // the retraction marker.
  const retract = lower.match(/\b(actually|scratch that|wait[, ]+no|never\s*mind\s+actually|on second thought)\b/);
  if (retract) {
    const tail = lower.slice(retract.index! + retract[0].length);
    const hasFollowup = /\d/.test(tail) || /\b(today|tomorrow|mon|tue|wed|thu|fri|sat|sun|morning|afternoon|evening|noon)\b/.test(tail);
    if (!hasFollowup) return "retracted_without_replacement";
  }
  // Conflicting day names within the same short reply: "wednesday no friday",
  // "thursday actually monday". Only flag when both are clearly named days
  // separated by a contradiction marker.
  const dayNames = lower.match(/\b(mon(day)?|tue(s|sday)?|wed(s|nesday)?|thu(r|rs|rsday)?|fri(day)?|sat(urday)?|sun(day)?)\b/g);
  if (dayNames && dayNames.length >= 2) {
    const distinct = new Set(dayNames.map((d) => d.slice(0, 3)));
    if (distinct.size >= 2 && /\b(no|not|actually|scratch|wait|nvm|never\s*mind|or\s+(just|maybe))\b/.test(lower)) {
      if (findNegativeDayMention(lower)) return undefined;
      return "conflicting_days";
    }
  }
  // Conflicting vague hints: "morning ... actually evening", "afternoon nope morning"
  const vagueHits: string[] = [];
  for (const v of ["morning", "afternoon", "evening", "lunch", "noon", "tonight"]) {
    if (new RegExp(`\\b${v}\\b`).test(lower)) vagueHits.push(v);
  }
  if (vagueHits.length >= 2 && /\b(no|not|actually|scratch|nvm|never\s*mind|or\s+(just|maybe))\b/.test(lower)) {
    return "conflicting_time_windows";
  }
  return undefined;
}

function extractNegativeDay(lower: string, now: Date, tz: string): string | undefined {
  const hit = findNegativeDayMention(lower);
  if (!hit) return undefined;
  return extractDayAnchor(hit.token, now, tz);
}

function extractPreferredDayAfterNegative(
  lower: string,
  now: Date,
  tz: string,
): { day: string; hint: "morning" | "afternoon" | "evening" | "after_work" | "lunch" } | undefined {
  const negative = findNegativeDayMention(lower);
  if (!negative) return undefined;

  const tail = lower.slice(negative.end);
  const preferred = tail.match(new RegExp(`\\b(${DAY_REF_PATTERN})\\b`, "i"));
  if (!preferred) return undefined;

  const preferredToken = preferred[1].toLowerCase();
  if (preferredToken.slice(0, 3) === negative.token.slice(0, 3)) return undefined;

  const day = extractDayAnchor(preferredToken, now, tz);
  if (!day) return undefined;

  return { day, hint: vagueHintForText(tail) ?? "afternoon" };
}

function findNegativeDayMention(lower: string): { token: string; start: number; end: number } | undefined {
  const patterns = [
    new RegExp(`\\b(?:not|except|other\\s+than)\\s+(?:on\\s+)?(${DAY_REF_PATTERN})\\b`, "i"),
    new RegExp(`\\b(?:i'?m\\s+)?(?:busy|unavailable)\\s+(?:on\\s+)?(${DAY_REF_PATTERN})\\b`, "i"),
    new RegExp(`\\b(?:can'?t|cannot|couldn'?t|won'?t)\\s+(?:do|make)?\\s*(?:it\\s*)?(?:on\\s+)?(${DAY_REF_PATTERN})\\b`, "i"),
    new RegExp(`\\b(${DAY_REF_PATTERN})\\b.{0,32}\\b(?:doesn'?t\\s+work|does\\s+not\\s+work|won'?t\\s+work|not\\s+available|unavailable|busy|no\\s+good)\\b`, "i"),
  ];

  for (const pattern of patterns) {
    const match = lower.match(pattern);
    if (!match || match.index == null) continue;
    return {
      token: match[1].toLowerCase(),
      start: match.index,
      end: match.index + match[0].length,
    };
  }

  return undefined;
}

function vagueHintForText(
  text: string,
): "morning" | "afternoon" | "evening" | "after_work" | "lunch" | undefined {
  for (const { pattern, hint } of VAGUE_HINTS) {
    if (pattern.test(text)) return hint;
  }
  return undefined;
}

/**
 * Detect "not before 3pm" / "not after 5" / "after 6 only" range exclusions.
 * Returns hour-of-day numbers (0-23) in the conversation tz. Bare hours
 * (1-7) without a meridiem are treated as PM in business context, mirroring
 * the heuristic used elsewhere in this module.
 */
function extractNegativeRange(lower: string): { before?: number; after?: number } | undefined {
  let before: number | undefined;
  let after: number | undefined;

  // "not before 3pm" / "after 6pm only" / "only after 6" → exclude time < hour
  const beforePatterns = [
    /\bnot\s+before\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/,
    /\bafter\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s+only\b/,
    /\bonly\s+after\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/,
  ];
  for (const re of beforePatterns) {
    const m = lower.match(re);
    if (m) {
      before = normalizeHour(parseInt(m[1], 10), m[3]);
      break;
    }
  }

  // "not after 5pm" / "before 10am only" / "only before 10" → exclude time >= hour
  const afterPatterns = [
    /\bnot\s+after\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/,
    /\bbefore\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s+only\b/,
    /\bonly\s+before\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/,
  ];
  for (const re of afterPatterns) {
    const m = lower.match(re);
    if (m) {
      after = normalizeHour(parseInt(m[1], 10), m[3]);
      break;
    }
  }

  if (before === undefined && after === undefined) return undefined;
  return { before, after };
}

function normalizeHour(raw: number, meridiem: string | undefined): number {
  if (meridiem) {
    const m = meridiem.replace(/\./g, "").toLowerCase();
    if (m === "pm" && raw !== 12) return raw + 12;
    if (m === "am" && raw === 12) return 0;
    return raw;
  }
  // No meridiem: 1-7 → afternoon (consistent with parseExplicitTime), 8-11 → AM,
  // 12 → noon, 13-23 → as-is.
  if (raw >= 1 && raw <= 7) return raw + 12;
  return raw;
}

// ---------------------------------------------------------------------------
// Tz helpers. We deliberately avoid pulling in a tz library here — Intl.* is
// good enough for the day-of-week / wall-clock arithmetic this parser needs.
// ---------------------------------------------------------------------------

function inTzDayOfWeek(date: Date, tz: string): number {
  // Use Intl to get the weekday in tz and map back.
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" });
  const w = fmt.format(date).slice(0, 3).toLowerCase();
  return DAY_TOKENS[w] ?? date.getUTCDay();
}

function startOfTzDayIso(date: Date, tz: string): string {
  // Render the date in tz, take its Y-M-D, then build midnight for that local
  // day in tz and convert back to UTC. We do this directly (not via
  // composeWallClockIso) because composing a Date('YYYY-MM-DDT00:00Z') first
  // would shift the day for negative-offset zones like ET.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const y = parseInt(get("year"), 10);
  const m = parseInt(get("month"), 10);
  const d = parseInt(get("day"), 10);
  const utcGuess = Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  const offsetMs = tzOffsetAt(new Date(utcGuess), tz);
  return new Date(utcGuess - offsetMs).toISOString();
}

/**
 * Given a target day (interpreted in tz) and an hour/minute (wall-clock in
 * tz), return the corresponding UTC ISO string.
 */
function composeWallClockIso(targetDay: Date, hour: number, minute: number, tz: string): string | undefined {
  // Get Y-M-D of targetDay in tz.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(targetDay);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const y = parseInt(get("year"), 10);
  const m = parseInt(get("month"), 10);
  const d = parseInt(get("day"), 10);
  if (!y || !m || !d) return undefined;

  // Build a UTC guess using the same wall-clock numbers, then correct using
  // the tz offset at that moment.
  const utcGuess = Date.UTC(y, m - 1, d, hour, minute, 0, 0);
  const offsetMs = tzOffsetAt(new Date(utcGuess), tz);
  return new Date(utcGuess - offsetMs).toISOString();
}

function tzOffsetAt(date: Date, tz: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = dtf.formatToParts(date);
  const obj: Record<string, string> = {};
  for (const p of parts) obj[p.type] = p.value;
  const asUtc = Date.UTC(
    parseInt(obj.year, 10),
    parseInt(obj.month, 10) - 1,
    parseInt(obj.day, 10),
    parseInt(obj.hour === "24" ? "0" : obj.hour, 10),
    parseInt(obj.minute, 10),
    parseInt(obj.second, 10),
  );
  return asUtc - date.getTime();
}

/**
 * Coerce a parsed intent into a future, in-business-hours Date, returning
 * `null` when we can't honestly resolve one. Callers (handleAwaitingCommitment
 * etc) own the policy decision of whether to commit, propose, or escalate.
 *
 * Rules:
 *   • specific intents inside business hours → returned as-is
 *   • specific intents outside business hours → returned as-is (caller decides
 *     whether to coerce or counter-offer)
 *   • vague + day → first available slot of that day matching the hint window
 *   • everything else → null
 */
export function intentToProposedTime(
  intent: SchedulingIntent,
  hours: BusinessHoursLite,
  tz: string,
  now: Date = new Date(),
): Date | null {
  if (intent.kind === "specific") {
    const d = new Date(intent.at);
    return isNaN(d.getTime()) ? null : d;
  }
  if (intent.kind === "vague") {
    const dayBase = intent.day ? new Date(intent.day) : new Date(now);
    const targetHour = vagueHintToHour(intent.hint, hours);
    const iso = composeWallClockIso(dayBase, targetHour, 0, tz);
    if (!iso) return null;
    const d = new Date(iso);
    if (d.getTime() <= now.getTime()) {
      // Bump by 1 day — vague hints with a day in the past slide forward.
      return new Date(d.getTime() + 24 * 60 * 60 * 1000);
    }
    return d;
  }
  if (intent.kind === "third_party" && intent.at) {
    return new Date(intent.at);
  }
  return null;
}

function vagueHintToHour(
  hint: "morning" | "afternoon" | "evening" | "after_work" | "lunch",
  hours: BusinessHoursLite,
): number {
  switch (hint) {
    case "morning":
      return Math.max(hours.start, 9);
    case "lunch":
      return 12;
    case "afternoon":
      return Math.max(hours.start, 14);
    case "evening":
      return Math.min(hours.end - 1, 18);
    case "after_work":
      return Math.min(hours.end, 17);
    default:
      return Math.max(hours.start, 10);
  }
}

/** True when the date falls inside the given business-hour window in tz. */
export function isWithinBusinessHours(
  d: Date,
  hours: BusinessHoursLite,
  tz: string,
): boolean {
  const dow = inTzDayOfWeek(d, tz);
  if (!hours.days.includes(dow)) return false;
  const h = inTzHour(d, tz);
  return h >= hours.start && h < hours.end;
}

function inTzHour(date: Date, tz: string): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "2-digit",
    hour12: false,
  });
  const v = fmt.format(date);
  return parseInt(v, 10);
}

const CONTEXTUAL_AFFIRMATIVE_CUE =
  /\b(works?|work\s+for\s+me|good|fine|ok|okay|perfect|great|sure|yeah|yep|yup|sounds\s+good|that\s+works|let'?s\s+do|do\s+it|call\s+me|that'?s\s+fine)\b/i;

/**
 * Resolve a clock hour mentioned in a short reply against a KNOWN context day.
 *
 * Real leads often name only a time ("12 works for me", "how about 2") after a
 * day was already established earlier in the conversation ("...anything on
 * Tuesday?"). `parseSchedulingIntent` intentionally refuses to parse a bare
 * hour on its own (it collides with budgets/zips), so those replies fell
 * through and downstream logic booked the first proposed slot — the wrong time.
 * Given the day the lead anchored, this resolves the bare/explicit hour into a
 * concrete, future, in-business-hours Date, or returns null when nothing safe
 * can be resolved.
 *
 * Conservative by design:
 *   • Requires a context day — a bare hour with no established day is too
 *     ambiguous to commit.
 *   • Requires either an affirmative/scheduling cue in the reply OR a reply that
 *     is essentially just the hour ("12").
 *   • Only a standalone 1-2 digit hour (or explicit am/pm / colon time) counts;
 *     multi-digit runs (budgets, zips) and decimals are ignored.
 */
export function resolveContextualHourCommit(
  reply: string,
  opts: { contextDay: Date; hours: BusinessHoursLite; tz?: string; now?: Date },
): Date | null {
  const text = (reply ?? "").trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  const tz = opts.tz ?? "America/New_York";
  const now = opts.now ?? new Date();

  const isBareHourOnly = /^\s*(\d{1,2})\s*$/.test(text);
  if (!isBareHourOnly && !CONTEXTUAL_AFFIRMATIVE_CUE.test(lower)) return null;

  let hour: number | null = null;
  let minute = 0;

  const meridiem = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/);
  const colon = lower.match(/\b(\d{1,2}):(\d{2})\b/);
  if (meridiem) {
    hour = parseInt(meridiem[1], 10);
    minute = meridiem[2] ? parseInt(meridiem[2], 10) : 0;
    const mer = meridiem[3].replace(/\./g, "");
    if (mer === "pm" && hour !== 12) hour += 12;
    if (mer === "am" && hour === 12) hour = 0;
  } else if (colon) {
    hour = parseInt(colon[1], 10);
    minute = parseInt(colon[2], 10);
    if (hour >= 1 && hour <= 7) hour += 12; // afternoon heuristic
  } else {
    // Bare standalone 1-2 digit hour: not glued to another digit, not a decimal,
    // not a $ budget, not a k/m suffix, not followed by am/pm.
    const bare = lower.match(/(?<![\d.$])\b(\d{1,2})\b(?![\d.:]|\s*(?:am|pm|a\.m\.|p\.m\.|k|m)\b)/);
    if (bare) {
      const h = parseInt(bare[1], 10);
      if (h >= 1 && h <= 12) hour = h >= 1 && h <= 7 ? h + 12 : h; // 1-7 PM, 8-12 as-is (12=noon)
    }
  }

  if (hour === null || hour < 0 || hour > 23) return null;
  if (minute < 0 || minute > 59) return null;

  const iso = composeWallClockIso(opts.contextDay, hour, minute, tz);
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  if (d.getTime() <= now.getTime()) return null;
  if (!isWithinBusinessHours(d, opts.hours, tz)) return null;
  return d;
}
