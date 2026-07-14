/**
 * Formatters used by agent-facing SMS templates (Task #176).
 *
 * These helpers exist so every agent notification renders the same way and
 * never leaks internal plumbing (raw E.164 numbers, `Source: sms`,
 * `Score: N/100`, "Latest:" dumps) into the lead's pocket-view of the
 * message. Keep them dependency-free so they can be unit-tested in isolation.
 */

import { appUrl } from "@/lib/app-url";

/**
 * Format a US/Canada E.164 number like `(409) 204-3334`. Non-US numbers
 * (or anything we can't normalize to 10 digits) are returned as-is.
 */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const trimmed = e164.toString().trim();
  if (!trimmed) return "";
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) {
    const d = digits.slice(1);
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return trimmed;
}

/**
 * Map an internal lead source code to broker-friendly copy.
 */
export function formatSource(s: string | null | undefined): string {
  const v = (s ?? "").toLowerCase().trim();
  if (!v) return "Online lead";
  if (v === "sms" || v === "text") return "Text inbound";
  if (v === "form" || v === "webform") return "Online form";
  if (v === "zillow") return "Zillow";
  if (v === "realtor") return "Realtor.com";
  if (v === "homescom") return "Homes.com";
  if (v === "email") return "Email Lead";
  if (v === "followupboss" || v === "follow_up_boss") return "Follow Up Boss";
  if (v === "kvcore") return "kvCORE";
  if (v === "sierra") return "Sierra Interactive";
  if (v === "liondesk") return "LionDesk";
  if (v === "crm_import") return "Imported from CRM";
  if (v === "qa_calendar_verification") return "Calendar Verification";
  if (v === "trust_center_simulator") return "Trust Center Test";
  if (v === "manual") return "Manual Entry";
  if (v === "voice") return "Phone Call";
  if (v === "direct") return "Direct";
  if (v === "idx" || v === "website" || v.includes("idx")) return "Website";
  if (v === "webhook") return "Online lead";
  return "Online lead";
}

/**
 * Format a budget value compactly: 600000 → "$600k", 1250000 → "$1.25M".
 * Accepts a numeric value OR a free-form string from the lead record (in
 * which case we try to extract the largest number we can find and format
 * it, otherwise return the trimmed string).
 */
export function formatBudget(input: number | string | null | undefined): string | null {
  if (input == null) return null;
  let n: number | null = null;
  if (typeof input === "number") {
    if (!isFinite(input) || input <= 0) return null;
    n = input;
  } else {
    const raw = input.toString().trim();
    if (!raw) return null;
    const cleaned = raw.replace(/[,$\s]/g, "");
    const m = cleaned.match(/^(\d+(?:\.\d+)?)([kKmM]?)/);
    if (m) {
      const base = parseFloat(m[1]);
      const suffix = m[2].toLowerCase();
      if (suffix === "k") n = base * 1_000;
      else if (suffix === "m") n = base * 1_000_000;
      else n = base;
    } else {
      return raw.length > 30 ? raw.slice(0, 28) + "…" : raw;
    }
  }
  if (n == null || !isFinite(n) || n <= 0) return null;
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    const fixed = m % 1 === 0 ? m.toFixed(0) : m.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
    return `$${fixed}M`;
  }
  if (n >= 1_000) {
    const k = n / 1_000;
    const fixed = k % 1 === 0 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, "");
    return `$${fixed}k`;
  }
  return `$${Math.round(n)}`;
}

/**
 * Compress timeline language into a short token (e.g. "Summer", "ASAP",
 * "3 months"). Returns the original (truncated) string when no recognised
 * pattern is found.
 */
export function formatTimelineShort(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.toString().trim();
  if (!trimmed) return null;
  const s = trimmed.toLowerCase();
  if (/\bsummer\b/.test(s)) return "Summer";
  if (/\bfall\b|\bautumn\b/.test(s)) return "Fall";
  if (/\bwinter\b/.test(s)) return "Winter";
  if (/\bspring\b/.test(s)) return "Spring";
  if (/asap|right away|immediately|urgent/.test(s)) return "ASAP";
  if (/this week|within a week/.test(s)) return "This week";
  if (/this month|within a month/.test(s)) return "This month";
  const m = s.match(/(\d+)\s*(month|week|day)s?/);
  if (m) {
    const n = parseInt(m[1], 10);
    const unit = m[2];
    return `${n} ${unit}${n === 1 ? "" : "s"}`;
  }
  return trimmed.length > 24 ? trimmed.slice(0, 22).trim() + "…" : trimmed;
}

/**
 * Render a committed slot in agent-friendly local time:
 * "Thu May 14 · 1:16 PM".
 */
export function formatCommittedDateTime(
  iso: string | Date | null | undefined,
  tz: string,
): string {
  if (!iso) return "";
  const date = typeof iso === "string" ? new Date(iso) : iso;
  if (isNaN(date.getTime())) return "";
  const day = date.toLocaleString("en-US", {
    timeZone: tz,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const time = date.toLocaleString("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${day} · ${time}`;
}

/**
 * Same-day confirm deadline copy. We don't (yet) read brokerage cutoff
 * config — always returns "6 PM today" which is the spec's example. Kept
 * as a helper so the call sites don't repeat the literal.
 */
export function formatConfirmDeadline(commitISO: string | Date | null | undefined): string {
  if (!commitISO) return "6 PM today";
  const d = typeof commitISO === "string" ? new Date(commitISO) : commitISO;
  if (Number.isNaN(d.getTime())) return "6 PM today";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return "6 PM today";
  // Otherwise: cut off 2h before the committed slot, rendered as "H AM/PM"
  const cutoff = new Date(d.getTime() - 2 * 60 * 60 * 1000);
  const hours = cutoff.getHours();
  const meridiem = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  const dayLabel =
    cutoff.getDate() === now.getDate() ? "today" : "before your callback";
  return `${h12} ${meridiem} ${dayLabel}`;
}

/**
 * Returns " · Cash" when the lead's payment method is `cash`, else empty
 * string. Checks both the top-level field (if added later) and metadata.
 */
export function cashFlag(
  lead: {
    paymentMethod?: string | null;
    metadata?: Record<string, unknown> | null;
  } | null | undefined,
): string {
  if (!lead) return "";
  const direct = (lead.paymentMethod ?? "").toString().toLowerCase().trim();
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  const fromMeta = typeof meta.paymentMethod === "string"
    ? meta.paymentMethod.toLowerCase().trim()
    : "";
  if (direct === "cash" || fromMeta === "cash") return " · Cash";
  return "";
}

let warnedLeadLinkFallback = false;

/**
 * Returns the canonical tappable link to surface in an agent SMS. When a
 * short-link service is wired up (`/l/{shortId}` route), prefer it; until
 * then fall back to the in-app deep link and warn once so the fallback
 * is visible in logs.
 */
export function buildLeadLink(
  lead: string | { id: string; shortId?: string | null; metadata?: Record<string, unknown> | null },
): string {
  if (typeof lead === "object" && lead !== null) {
    const direct = typeof lead.shortId === "string" ? lead.shortId.trim() : "";
    const meta = (lead.metadata ?? {}) as Record<string, unknown>;
    const fromMeta = typeof meta.shortId === "string" ? meta.shortId.trim() : "";
    const shortId = direct || fromMeta;
    if (shortId) {
      return `https://leadhandler.ai/l/${shortId}`;
    }
  }
  const id = typeof lead === "string" ? lead : lead.id;
  if (!warnedLeadLinkFallback) {
    console.info(
      "[agent-sms] no short-link service available — falling back to /app/leads deep link",
    );
    warnedLeadLinkFallback = true;
  }
  return appUrl(`/app/lead-link?id=${encodeURIComponent(id)}`);
}

/**
 * Render links inside notification SMS copy without a standalone protocol
 * prefix. Phones still linkify `leadhandler.ai/...`, but this avoids the
 * bare `https://...` line pattern that often turns into a separate rich
 * preview card below the message.
 */
export function formatSmsInlineLink(url: string | null | undefined): string {
  const trimmed = url?.trim();
  if (!trimmed) return "";
  return trimmed.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
}
