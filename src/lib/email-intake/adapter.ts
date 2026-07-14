import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { ingestLeadFromImport, type NormalizedLeadInput } from "@/lib/pipeline/ingest";
import { parseEmailLead, type EmailLeadParseInput, type ParsedEmailLead } from "./parse";

export interface InboundEmailJobPayload extends EmailLeadParseInput {
  brokerageId: string;
  emailId: string;
  to?: unknown;
  raw?: Record<string, unknown>;
}

export function missingPhonePlaceholder(seed: string): string {
  const digest = createHash("sha256").update(seed).digest("hex").slice(0, 12);
  return `missing-${digest}`;
}

export function emailLeadToNormalizedInput(opts: {
  brokerageId: string;
  emailId: string;
  parsed: ParsedEmailLead;
  triggerAi: boolean;
}): NormalizedLeadInput {
  const hasPhone = !!opts.parsed.phone;
  const source = opts.parsed.portal === "generic" ? "email" : opts.parsed.portal;
  const notes = [
    opts.parsed.message,
    opts.parsed.propertyAddress ? `Property: ${opts.parsed.propertyAddress}` : null,
    opts.parsed.listingUrl ? `Listing: ${opts.parsed.listingUrl}` : null,
  ].filter(Boolean).join("\n");

  return {
    brokerageId: opts.brokerageId,
    phone: opts.parsed.phone ?? missingPhonePlaceholder(`${opts.brokerageId}:${opts.emailId}`),
    name: opts.parsed.name,
    email: opts.parsed.email,
    source,
    sourceDetail: opts.parsed.sourceDetail,
    externalLeadId: `email:${opts.emailId}`,
    intent: opts.parsed.intent,
    budget: opts.parsed.price,
    propertyAddress: opts.parsed.propertyAddress,
    listingUrl: opts.parsed.listingUrl,
    notes: notes || undefined,
    triggerAi: hasPhone && opts.triggerAi,
    needsActionReason: hasPhone ? undefined : "missing_phone",
  };
}

export async function processInboundEmailJob(
  payload: InboundEmailJobPayload,
): Promise<{ brokerageId: string; leadId: string }> {
  const [brokerage] = await db
    .select({
      id: brokerages.id,
      emailIntakeTriggerAi: brokerages.emailIntakeTriggerAi,
    })
    .from(brokerages)
    .where(eq(brokerages.id, payload.brokerageId))
    .limit(1);

  if (!brokerage) throw new Error(`Brokerage not found for inbound email: ${payload.brokerageId}`);

  const parsed = await parseEmailLead(payload);
  const input = emailLeadToNormalizedInput({
    brokerageId: brokerage.id,
    emailId: payload.emailId,
    parsed,
    triggerAi: brokerage.emailIntakeTriggerAi !== false,
  });

  const warnings = parsed.warnings.map((warning) => ({
    field: "email",
    policy: "warn" as const,
    message: warning,
  }));
  if (warnings.length > 0) {
    input.tags = [...(input.tags ?? []), "email-parsed-by-ai"];
    input.extraIngestWarnings = warnings;
  }

  const result = await ingestLeadFromImport(input);
  return { brokerageId: brokerage.id, leadId: result.leadId };
}
