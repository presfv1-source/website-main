import type { CrmLead } from "./crm-provider";

export type ImportDecision = "would_import" | "would_update" | "would_skip";

export interface ImportEvaluation {
  decision: ImportDecision;
  reason: string;
  resolvedPhone?: string;
  usedPlaceholderPhone?: boolean;
}

export function normalizeFubPhone(raw: string | undefined | null): string {
  if (!raw) return "";
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.length > 10) return `+${digits}`;
  return "";
}

export function placeholderPhoneForEmailOnly(externalId: string): string {
  const digits = String(externalId).replace(/\D/g, "").padStart(7, "0").slice(-7);
  return `+1999${digits}`;
}

export function evaluateCrmLeadForImport(
  crmLead: CrmLead,
  ctx: { alreadyInLeadHandler: boolean }
): ImportEvaluation {
  if (ctx.alreadyInLeadHandler) {
    return { decision: "would_update", reason: "Existing lead matched by externalLeadId" };
  }

  const hasPhone = !!crmLead.phone && String(crmLead.phone).trim().length > 0;
  const hasEmail = !!crmLead.email && String(crmLead.email).trim().length > 0;

  if (!hasPhone && !hasEmail) {
    return { decision: "would_skip", reason: "No phone or email on FUB person" };
  }

  if (hasPhone) {
    const normalized = normalizeFubPhone(crmLead.phone);
    if (!normalized) {
      if (hasEmail) {
        return {
          decision: "would_import",
          reason: "Phone un-normalizable; using placeholder (+1999...) for email-only import",
          resolvedPhone: placeholderPhoneForEmailOnly(crmLead.externalId),
          usedPlaceholderPhone: true,
        };
      }
      return { decision: "would_skip", reason: "Phone could not be normalized to E.164 and no email fallback" };
    }
    return { decision: "would_import", reason: "Has valid phone", resolvedPhone: normalized };
  }

  return {
    decision: "would_import",
    reason: "Email only — using placeholder phone (+1999...) for SMS-safe import",
    resolvedPhone: placeholderPhoneForEmailOnly(crmLead.externalId),
    usedPlaceholderPhone: true,
  };
}

export function resolveImportPhone(crmLead: CrmLead, evaluation: ImportEvaluation): string | null {
  if (evaluation.decision === "would_skip") return null;
  return evaluation.resolvedPhone ?? normalizeFubPhone(crmLead.phone) ?? null;
}
