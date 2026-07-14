import { humanizeText } from "@/lib/humanize-status";
import { formatPhone, formatSmsInlineLink } from "@/lib/sms/formatters";

export interface OwnerLeadSummarySmsInput {
  leadName: string;
  leadPhone: string;
  intent?: string | null;
  budget?: string | null;
  timeline?: string | null;
  area?: string | null;
  summary?: string | null;
  hotReason?: string | null;
  claimUrl?: string | null;
}

export function getOwnerLeadSummaryKind(summary?: string | null): {
  isQualified: boolean;
  isNeedsAction: boolean;
  subjectPrefix: string;
} {
  const isQualified = summary?.startsWith("[QUALIFIED]") === true;
  const isNeedsAction = summary?.startsWith("[NEEDS ATTENTION]") === true;
  return {
    isQualified,
    isNeedsAction,
    subjectPrefix: isQualified
      ? "Qualified lead"
      : isNeedsAction
        ? "Needs attention"
        : "New lead",
  };
}

export function cleanOwnerLeadSummary(summary?: string | null): string | undefined {
  if (!summary) return undefined;
  const cleaned = humanizeText(summary.replace(/^\[(QUALIFIED|NEEDS ATTENTION)\]\s*/i, ""))
    .replace(/^Something here needs a quick look\s*[-–—:]*\s*(?:we['’]ve flagged it[.!]*)?\s*/i, "")
    .replace(/\.{2,}/g, ".")
    .trim()
    .slice(0, 120);
  return cleaned || undefined;
}

export function buildOwnerLeadSummarySms(opts: OwnerLeadSummarySmsInput): string {
  const kind = getOwnerLeadSummaryKind(opts.summary);
  const lines = [
    `${kind.subjectPrefix}: ${opts.leadName}`,
    "",
    `${opts.leadName} - ${formatPhone(opts.leadPhone)}`,
  ];

  if (opts.intent) lines.push(opts.intent);

  const details: string[] = [];
  if (opts.budget) details.push(opts.budget);
  if (opts.timeline) details.push(opts.timeline);
  if (opts.area) details.push(opts.area);
  if (details.length > 0) lines.push(details.join(" - "));

  const cleanSummary = cleanOwnerLeadSummary(opts.summary);
  if (cleanSummary) lines.push(`-> ${cleanSummary}`);

  if (opts.hotReason) lines.push(`Hot signal: ${humanizeText(opts.hotReason)}`);

  lines.push("");
  if (kind.isQualified || kind.isNeedsAction) {
    const inlineClaimUrl = formatSmsInlineLink(opts.claimUrl);
    lines.push(
      inlineClaimUrl
        ? `Claim this lead: ${inlineClaimUrl} (assigns to you).`
        : "Open LeadHandler to assign.",
    );
  } else {
    lines.push("Review and assign in LeadHandler.");
  }

  return lines.join("\n");
}
