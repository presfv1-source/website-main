/**
 * Agent-facing SMS templates (Task #176).
 *
 * Three templates, no internal plumbing (no Source:/Score:/Latest: leaks,
 * no raw E.164, no second link). Each template renders exactly one
 * tappable link via `buildLeadLink`.
 *
 *  • `agentLeadRouted`       — a qualified lead has been routed pre-commit
 *  • `agentCommitmentLocked` — the lead confirmed a specific callback slot
 *  • `agentNudgeReminder`    — manual broker nudge to the assigned agent
 */

import {
  buildLeadLink,
  cashFlag,
  formatBudget,
  formatCommittedDateTime,
  formatConfirmDeadline,
  formatPhone,
  formatSmsInlineLink,
  formatSource,
  formatTimelineShort,
} from "@/lib/sms/formatters";

export const AGENT_SMS_TEMPLATES = {
  AGENT_LEAD_ROUTED: "agentLeadRouted",
  AGENT_COMMITMENT_LOCKED: "agentCommitmentLocked",
  AGENT_NUDGE_REMINDER: "agentNudgeReminder",
} as const;

export type AgentSmsTemplate =
  (typeof AGENT_SMS_TEMPLATES)[keyof typeof AGENT_SMS_TEMPLATES];

export interface AgentSmsLeadCtx {
  id: string;
  name?: string | null;
  phone?: string | null;
  source?: string | null;
  intent?: string | null;
  budget?: string | number | null;
  timeline?: string | null;
  area?: string | null;
  paymentMethod?: string | null;
  metadata?: Record<string, unknown> | null;
}

/** Join non-empty facts with " · ". */
function joinFacts(parts: Array<string | null | undefined>): string {
  return parts
    .map((p) => (typeof p === "string" ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(" · ");
}

/**
 * Pick the lead's intent label. Prefers an explicit `intent` field; falls
 * back to the formatted `source` so the line never reads "sms" raw. The
 * spec calls for intent-first facts on the routed template.
 */
function intentLabel(lead: AgentSmsLeadCtx): string {
  const explicit = lead.intent?.trim();
  if (explicit) return explicit;
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  const metaIntent = typeof meta.intent === "string"
    ? meta.intent.trim()
    : typeof meta.voiceIntent === "string"
      ? meta.voiceIntent.trim()
      : "";
  if (metaIntent) return metaIntent;
  return formatSource(lead.source);
}

/**
 * `agentLeadRouted` — sent when a qualified lead is routed to an agent
 * pre-commit. Five lines, max:
 *
 *   New qualified lead — {name}
 *   {phone}
 *   {intent} · {budget} · {timeline}[ · {area}][ · Cash]
 *   AI is locking in a callback time.
 *   Status: Awaiting lead confirmation
 *   {link}
 */
export function buildAgentLeadRoutedSms(opts: { lead: AgentSmsLeadCtx }): string {
  const { lead } = opts;
  const name = lead.name?.trim() || "New lead";
  const phone = formatPhone(lead.phone);
  // Spec fact ordering: intent · area · budget · timeline{cashFlag}
  const facts = joinFacts([
    intentLabel(lead),
    lead.area?.trim() || null,
    formatBudget(lead.budget ?? null),
    formatTimelineShort(lead.timeline),
  ]);
  const cash = cashFlag(lead);
  const link = formatSmsInlineLink(buildLeadLink(lead));

  const lines: string[] = [`New qualified lead — ${name}`];
  if (phone) lines.push(phone);
  lines.push(facts ? `${facts}${cash}` : `Routed${cash}`);
  lines.push("AI is locking in a callback time.");
  lines.push(`Status: Awaiting lead confirmation. Open: ${link}`);
  return lines.join("\n");
}

/**
 * `agentCommitmentLocked` — sent when the lead confirms a specific slot:
 *
 *   Commitment locked — {name}
 *   {phone}
 *   {committedDateTime}
 *   {intent} · {budget} · {timeline}[ · Cash]
 *   Confirm by {confirmDeadline}.
 *   {link}
 */
export function buildAgentCommitmentLockedSms(opts: {
  lead: AgentSmsLeadCtx;
  committedAtIso: string | Date | null | undefined;
  timezone: string;
  confirmDeadlineIso?: string | Date | null;
  claimUrl?: string | null;
}): string {
  const { lead, committedAtIso, timezone, confirmDeadlineIso, claimUrl } = opts;
  const name = lead.name?.trim() || "Lead";
  const phone = formatPhone(lead.phone);
  const when = formatCommittedDateTime(committedAtIso, timezone);
  const cash = cashFlag(lead);
  // Spec fact ordering for the commit template: intent · area · budget.
  // Timeline is intentionally omitted here — by commit time it's no longer
  // the salient fact; the committed slot above is.
  const facts = joinFacts([
    intentLabel(lead),
    lead.area?.trim() || null,
    formatBudget(lead.budget ?? null),
  ]);
  const link = formatSmsInlineLink(claimUrl?.trim() || buildLeadLink(lead));
  const linkLabel = claimUrl?.trim() ? "Claim lead" : "Details";
  const confirmBy = formatConfirmDeadline(confirmDeadlineIso ?? committedAtIso);

  const lines: string[] = [`Callback locked — ${name}`];
  if (phone) lines.push(phone);
  if (when) lines.push(when);
  lines.push(facts ? `${facts}${cash}` : `Committed${cash}`);
  lines.push(confirmBy ? `Confirm by ${confirmBy}. ${linkLabel}: ${link}` : `${linkLabel}: ${link}`);
  return lines.join("\n");
}

/**
 * `agentNudgeReminder` — manual broker nudge to the assigned agent:
 *
 *   Reminder — {name} is waiting
 *   {phone}
 *   Committed {committedDateTime}        (only if available)
 *   Next: {nextStepShort}                 (only if provided)
 *   {link}
 */
export function buildAgentNudgeReminderSms(opts: {
  lead: AgentSmsLeadCtx;
  committedAtIso?: string | Date | null;
  timezone?: string | null;
  nextStepShort?: string | null;
}): string {
  const { lead, committedAtIso, timezone, nextStepShort } = opts;
  const fullName = lead.name?.trim() || "your lead";
  // Spec uses first-name only on the nudge header for a friendlier feel.
  const firstName = fullName.split(/\s+/)[0] || fullName;
  const phone = formatPhone(lead.phone);
  const when = committedAtIso
    ? formatCommittedDateTime(committedAtIso, timezone ?? "America/Chicago")
    : "";
  const next = nextStepShort?.trim() || "";
  const link = formatSmsInlineLink(buildLeadLink(lead));

  // Spec: `Reminder — {firstName} ({committedDateTime})` / {phone} /
  // {nextStepShort} / link. Phone is required on every agent SMS.
  const header = when ? `Reminder — ${firstName} (${when})` : `Reminder — ${firstName}`;
  const lines: string[] = [header];
  if (phone) lines.push(phone);
  if (next) lines.push(next);
  lines.push(`Open: ${link}`);
  return lines.join("\n");
}
