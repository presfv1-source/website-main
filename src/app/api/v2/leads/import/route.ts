import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { ingestLeadFromImport, type IngestLeadInput } from "@/lib/pipeline/ingest";

interface ImportResult {
  phone: string;
  leadId?: string;
  created: boolean;
  duplicate: boolean;
  skipped: boolean;
  aiOutreach?: string;
  warning?: string;
  error?: string;
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;
  if (!session!.brokerageId) {
    return NextResponse.json({ error: "Brokerage not found" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  if (!body || !Array.isArray(body.leads)) {
    return NextResponse.json({ error: "Body must contain a `leads` array" }, { status: 400 });
  }

  const items = body.leads as Record<string, unknown>[];
  if (items.length > 100) {
    return NextResponse.json({ error: "Max 100 leads per request" }, { status: 400 });
  }

  const brokerageId = session!.brokerageId!;
  const results: ImportResult[] = [];

  for (const item of items) {
    const phone = (typeof item.phone === "string" ? item.phone : "").trim();
    if (!phone) {
      results.push({ phone: "", created: false, duplicate: false, skipped: true, error: "phone is required" });
      continue;
    }

    try {
      const input: IngestLeadInput = {
        brokerageId,
        phone,
        name: typeof item.name === "string" ? item.name.trim() : undefined,
        email: typeof item.email === "string" ? item.email.trim() : undefined,
        source: typeof item.source === "string" ? item.source.trim() : "crm_import",
        sourceDetail: typeof item.sourceDetail === "string" ? item.sourceDetail.trim() : undefined,
        externalLeadId: typeof item.externalLeadId === "string" ? item.externalLeadId.trim() : undefined,
        intent: typeof item.intent === "string" ? item.intent.trim() : undefined,
        budget: typeof item.budget === "string" ? item.budget.trim() : undefined,
        budgetMin: typeof item.budgetMin === "string" ? item.budgetMin : undefined,
        budgetMax: typeof item.budgetMax === "string" ? item.budgetMax : undefined,
        timeline: typeof item.timeline === "string" ? item.timeline.trim() : undefined,
        area: typeof item.area === "string" ? item.area.trim() : undefined,
        preapproval: typeof item.preapproval === "string" ? item.preapproval.trim() : undefined,
        financing: typeof item.financing === "string" ? item.financing.trim() : undefined,
        propertyAddress: typeof item.propertyAddress === "string" ? item.propertyAddress.trim() : undefined,
        listingUrl: typeof item.listingUrl === "string" ? item.listingUrl.trim() : undefined,
        priceExpectation: typeof item.priceExpectation === "string" ? item.priceExpectation.trim() : undefined,
        notes: typeof item.notes === "string" ? item.notes.trim() : undefined,
        motivation: typeof item.motivation === "string" ? item.motivation.trim() : undefined,
        listingTimeline: typeof item.listingTimeline === "string" ? item.listingTimeline.trim() : undefined,
        hasAgent: typeof item.hasAgent === "string" ? item.hasAgent.trim() : (typeof item.has_agent === "string" ? (item.has_agent as string).trim() : undefined),
        tags: Array.isArray(item.tags) ? item.tags : undefined,
        consentStatus: typeof item.consentStatus === "string" ? item.consentStatus.trim() : undefined,
        consentSource: typeof item.consentSource === "string" ? item.consentSource.trim() : undefined,
        consentSourceUrl: typeof item.consentSourceUrl === "string" ? item.consentSourceUrl.trim() : undefined,
        consentTextVersion: typeof item.consentTextVersion === "string" ? item.consentTextVersion.trim() : undefined,
        consentCapturedBy:
          typeof item.consentCapturedBy === "string"
            ? item.consentCapturedBy.trim()
            : `user:${session!.dbUserId ?? "unknown"}`,
        triggerAi: item.triggerAi === true,
      };

      const result = await ingestLeadFromImport(input);

      results.push({
        phone,
        leadId: result.leadId,
        created: result.created,
        duplicate: result.duplicate,
        skipped: false,
        aiOutreach: result.aiOutreach,
        warning: result.warning,
      });
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e);
      results.push({ phone, created: false, duplicate: false, skipped: false, error: errMsg });
    }
  }

  return NextResponse.json({
    success: true,
    total: items.length,
    created: results.filter((r) => r.created).length,
    updated: results.filter((r) => r.duplicate).length,
    skipped: results.filter((r) => r.skipped).length,
    errors: results.filter((r) => r.error).length,
    results,
  });
}
