import { db } from "@/lib/db";
import { leads, brokerages, intakeLogs, users } from "@/lib/db/schema";
import { eq, and, gte, isNull } from "drizzle-orm";
import { insertLeadWithShortId, updateLead } from "@/lib/db/queries";

/** Typed alias for the updateLead data parameter — used to build payloads without `as any`. */
type UpdateLeadData = Parameters<typeof updateLead>[1];

/**
 * A structured warning emitted when a required field is missing on ingest.
 * policy "warn"    — field defaulted to a sentinel value; manual review needed.
 * policy "default" — field silently defaulted; no action required.
 */
export interface IngestWarning {
  field: string;
  policy: "warn" | "default";
  message: string;
}

/**
 * NormalizedLeadInput — the single canonical shape that every lead source
 * (webform, generic webhook, FUB CRM, Twilio inbound SMS, Retell voice,
 * manual UI, bulk import, rescue/reactivation, owner test lead) must produce
 * before calling ingestLeadFromImport.  Source adapters are responsible for
 * translating their native payloads into this type.
 */
export interface NormalizedLeadInput {
  brokerageId: string;
  phone: string;
  name?: string;
  email?: string;
  source?: string;
  sourceDetail?: string;
  /** Source-system modification timestamp used for stale webhook reconciliation. */
  sourceUpdatedAt?: string;
  externalLeadId?: string;
  intent?: string;
  budget?: string;
  budgetMin?: string;
  budgetMax?: string;
  timeline?: string;
  area?: string;
  preapproval?: string;
  financing?: string;
  propertyAddress?: string;
  listingUrl?: string;
  priceExpectation?: string;
  notes?: string;
  motivation?: string;
  listingTimeline?: string;
  hasAgent?: string;
  tags?: string[];
  consentStatus?: string;
  consentSource?: string;
  consentSourceUrl?: string;
  consentTextVersion?: string;
  consentCapturedBy?: string;
  /**
   * The brokerage's sending phone number (e.g. Twilio From number). Stored on
   * the lead row so consent can be tied to the specific number that collected it.
   */
  sendingPhoneNumber?: string;
  /**
   * Suggested agent UUID to assign to this lead at ingest time.
   * The ingest function will attempt to honour this hint if the lead has no
   * assigned agent yet.
   */
  assignedAgentHint?: string;
  /**
   * When true, the ingest function overwrites existing non-null qualification
   * fields (budget, timeline, area, name) with the incoming values instead of
   * the default "fill-in-blanks" behaviour.  Set this for sources like Retell
   * voice where freshly extracted data is authoritative.
   */
  allowOverwrite?: boolean;
  /**
   * When provided, the ingest function bypasses dedup steps 1 & 2 and updates
   * this specific lead row directly (validated against brokerageId). Use this
   * when the caller already knows the lead's internal UUID — e.g. the Retell
   * voice handler where the leadId is stored in call metadata. Prevents the
   * 10-minute soft-dedup window from creating a duplicate for older leads.
   */
  targetLeadId?: string;
  /**
   * Controls phone-based dedup behavior in Step 2.
   * "window" (default) — match leads updated within the last 10 minutes (flood
   *   gate; prevents rapid duplicate creation from CRM import bursts).
   * "global"           — match any existing lead with this phone, regardless of
   *   age. Required for long-lived channels like inbound SMS where the same
   *   contact can message days or weeks apart.
   */
  phoneDedupScope?: "window" | "global";
  triggerAi?: boolean;
  message?: string;
  /**
   * Task #115: Marks the lead as a synthetic test/QA artifact (Trust Center
   * simulator, owner test-lead seed, etc.). When true, the ingest pipeline
   * stamps `leads.isTest = true` so analytics, billing, and alerting paths
   * can exclude the row from real-volume metrics. Always pair with
   * `triggerAi: false` unless the test explicitly exercises the AI flow.
   */
  isTest?: boolean;
  /** Operational reason that should be visible to brokers/agents immediately. */
  needsActionReason?: string;
  /** Adapter-supplied warnings that should be persisted alongside standard ingest warnings. */
  extraIngestWarnings?: IngestWarning[];
}

/** Backward-compatible alias — callers that still import IngestLeadInput continue to work. */
export type IngestLeadInput = NormalizedLeadInput;

export interface IngestLeadResult {
  leadId: string;
  created: boolean;
  duplicate: boolean;
  aiOutreach?: string;
  warning?: string;
  warnings?: IngestWarning[];
  /** true when needsActionReason was set to "missing_consent" on this ingest */
  needsReview?: boolean;
}

/**
 * Typed partial for consent-related fields that computeConsentUpgrade may set.
 * All fields are present in the updateLead Partial parameter.
 */
type ConsentUpgradeFields = Pick<
  NonNullable<UpdateLeadData>,
  "consentStatus" | "consentSource" | "consentSourceUrl" | "consentTextVersion" | "consentCapturedBy" | "consentedAt" | "sendingPhoneNumber"
>;

/**
 * Compute a partial-update payload that *upgrades* (never downgrades) the
 * consent fields on an existing lead from the incoming import payload.
 */
function computeConsentUpgrade(
  input: NormalizedLeadInput,
  existing: typeof leads.$inferSelect,
): Partial<ConsentUpgradeFields> {
  const update: Partial<ConsentUpgradeFields> = {};
  const incomingStatus = (input.consentStatus ?? "").trim().toLowerCase();
  const existingStatus = (existing.consentStatus ?? "").trim().toLowerCase();
  const existingIsUnknown = !existingStatus || existingStatus === "unknown";
  const incomingIsKnown = incomingStatus && incomingStatus !== "unknown";

  let resolvedStatus = existingStatus;
  if (incomingIsKnown && existingIsUnknown) {
    update.consentStatus = incomingStatus;
    resolvedStatus = incomingStatus;
  }

  const isUpgradeable = (v: string | null | undefined): boolean => {
    if (!v) return true;
    return v.trim().toLowerCase() === "unknown";
  };
  if (input.consentSource && isUpgradeable(existing.consentSource)) {
    update.consentSource = input.consentSource.trim();
  }
  if (input.consentSourceUrl && isUpgradeable(existing.consentSourceUrl)) {
    update.consentSourceUrl = input.consentSourceUrl;
  }
  if (input.consentTextVersion && isUpgradeable(existing.consentTextVersion)) {
    update.consentTextVersion = input.consentTextVersion;
  }
  if (input.consentCapturedBy && isUpgradeable(existing.consentCapturedBy)) {
    update.consentCapturedBy = input.consentCapturedBy;
  }
  const CONSENTED_STATUSES = ["opted_in", "explicit", "implied"];
  if (
    CONSENTED_STATUSES.includes(resolvedStatus) &&
    !CONSENTED_STATUSES.includes(existingStatus) &&
    !existing.consentedAt
  ) {
    update.consentedAt = new Date();
  }
  if (input.sendingPhoneNumber && !existing.sendingPhoneNumber) {
    update.sendingPhoneNumber = input.sendingPhoneNumber;
  }

  return update;
}

function buildMetadata(input: NormalizedLeadInput): Record<string, unknown> {
  const meta: Record<string, unknown> = {};
  if (input.intent) meta.intent = input.intent;
  if (input.area) meta.area = input.area;
  if (input.financing) meta.financing = input.financing;
  if (input.preapproval) meta.preapproval = input.preapproval;
  if (input.propertyAddress) meta.property_address = input.propertyAddress;
  if (input.listingUrl) meta.listing_url = input.listingUrl;
  if (input.priceExpectation) meta.price_expectation = input.priceExpectation;
  if (input.notes) meta.notes = input.notes;
  if (input.motivation) meta.motivation = input.motivation;
  if (input.listingTimeline) meta.listing_timeline = input.listingTimeline;
  if (input.hasAgent) meta.has_agent = input.hasAgent;
  if (input.tags && input.tags.length > 0) meta.tags = input.tags;
  if (input.sourceUpdatedAt) meta.source_updated_at = input.sourceUpdatedAt;
  if (input.externalLeadId && input.source) meta.crm_external_provider = input.source;
  return meta;
}

function parseBudget(input: NormalizedLeadInput): string | undefined {
  if (input.budget) return input.budget;
  if (input.budgetMin || input.budgetMax) {
    const parts: string[] = [];
    if (input.budgetMin) parts.push(`$${input.budgetMin}`);
    if (input.budgetMax) parts.push(`$${input.budgetMax}`);
    return parts.join("–");
  }
  return undefined;
}

async function logIntake(
  brokerageId: string,
  status: string,
  payload: Record<string, unknown>,
  opts?: { source?: string; externalLeadId?: string; phone?: string; errorMessage?: string }
) {
  try {
    await db.insert(intakeLogs).values({
      brokerageId,
      source: opts?.source ?? null,
      externalLeadId: opts?.externalLeadId ?? null,
      phone: opts?.phone ?? null,
      status,
      errorMessage: opts?.errorMessage ?? null,
      payload,
    });
  } catch (e) {
    console.warn("[ingest] Failed to log intake:", e);
  }
}

/**
 * Collect ingest warnings for missing or defaulted fields on a new lead.
 * Only called for newly-created leads.
 */
function collectNewLeadWarnings(input: NormalizedLeadInput, budget: string | undefined): IngestWarning[] {
  const warnings: IngestWarning[] = [];

  const incomingSource = (input.source ?? "").trim().toLowerCase();
  if (!incomingSource) {
    warnings.push({
      field: "source",
      policy: "default",
      message: "No source provided; defaulted to 'crm_import'",
    });
  }

  const incomingConsent = (input.consentStatus ?? "").trim().toLowerCase();
  if (!incomingConsent || incomingConsent === "unknown") {
    warnings.push({
      field: "consentStatus",
      policy: "warn",
      message: "No consent status provided; set to 'unknown'. Manual review or brokerage override required before AI outreach.",
    });
  }

  if (!input.name) {
    warnings.push({
      field: "name",
      policy: "warn",
      message: "No name provided for new lead; will appear as anonymous until contact supplies it.",
    });
  }

  if (!input.email) {
    warnings.push({
      field: "email",
      policy: "default",
      message: "No email provided.",
    });
  }

  if (!budget) {
    warnings.push({
      field: "budget",
      policy: "default",
      message: "No budget provided at ingest time.",
    });
  }

  return warnings;
}

/**
 * Build the merge payload for an existing lead being updated via dedup.
 * Handles fill-in-blanks vs allowOverwrite semantics.
 */
function buildDedupUpdatePayload(
  input: NormalizedLeadInput,
  existing: typeof leads.$inferSelect,
  richMeta: Record<string, unknown>,
  budget: string | undefined,
  allowOverwrite: boolean,
  externalLeadId: string | undefined,
): UpdateLeadData {
  const existingMeta = (existing.metadata ?? {}) as Record<string, unknown>;
  const mergedMeta: Record<string, unknown> = { ...existingMeta };
  for (const [k, v] of Object.entries(richMeta)) {
    // Source modification cursors must always advance; all other imported
    // facts retain the fill-in-blanks contract unless overwrite is explicit.
    if (v != null && (k === "source_updated_at" || allowOverwrite || !existingMeta[k])) mergedMeta[k] = v;
  }
  const consentUpgrade = computeConsentUpgrade(input, existing);
  const payload: UpdateLeadData = {
    ...consentUpgrade,
    metadata: mergedMeta,
    lastContactAt: new Date(),
  };
  if (input.name && (allowOverwrite || !existing.name)) payload.name = input.name;
  if (input.email && (allowOverwrite || !existing.email)) payload.email = input.email;
  if (budget && (allowOverwrite || !existing.budget)) payload.budget = budget;
  if (input.timeline && (allowOverwrite || !existing.timeline)) payload.timeline = input.timeline;
  if (input.area && (allowOverwrite || !existing.propertyInterest)) payload.propertyInterest = input.area;
  if (input.tags && input.tags.length > 0) payload.tags = input.tags;
  if (externalLeadId && !existing.externalLeadId) payload.externalLeadId = externalLeadId;
  if (input.needsActionReason) payload.needsActionReason = input.needsActionReason;
  // Task #115: honour an explicit `isTest` flag on the dedup/update path too,
  // mirroring the new-lead insert path. We only PROMOTE to test (false → true);
  // we never demote a real lead's existing isTest flag from this code path.
  const TEST_SOURCES_DEDUP = new Set(["test", "qa-test", "trust_center_simulator"]);
  const sourceNorm = (input.source ?? "").toLowerCase();
  const isTestLead = input.isTest === true || TEST_SOURCES_DEDUP.has(input.source ?? "") || TEST_SOURCES_DEDUP.has(sourceNorm);
  if (isTestLead && !existing.isTest) payload.isTest = true;
  payload.lastImportedAt = new Date();
  return payload;
}

/**
 * ingestLeadFromImport — the single, canonical entry point for all lead
 * creation and update paths.
 *
 * Dedup steps (in order):
 *   0. targetLeadId — bypass dedup windows; update the specific lead by UUID.
 *   1. (brokerageId, externalLeadId) — hard dedup; source excluded from key.
 *   2. (brokerageId, phone) within 10-minute window — soft dedup.
 *   3. Direct insert — no global phone dedup (that would contradict step 2 contract).
 *
 * After creation:
 *   4. Persist structured ingest_warnings for missing required fields.
 *   5. Emit lead.created + ingest.warning timeline events.
 *   6. Honour assignedAgentHint.
 *   7. Trigger AI outreach (consent gated).
 */
export async function ingestLeadFromImport(input: NormalizedLeadInput): Promise<IngestLeadResult> {
  const phone = input.phone.trim();
  const brokerageId = input.brokerageId;
  const source = (input.source ?? "other").trim().toLowerCase();
  const externalLeadId = input.externalLeadId?.trim() || undefined;
  const richMeta = buildMetadata(input);
  const budget = parseBudget(input);
  const consentStatus = (input.consentStatus ?? "unknown").trim().toLowerCase();
  const consentSource = (input.consentSource ?? "unknown").trim();
  const triggerAi = input.triggerAi === true;
  const allowOverwrite = input.allowOverwrite === true;
  const phoneDedupScope = input.phoneDedupScope ?? "window";
  const payload = { ...input } as Record<string, unknown>;

  let lead: typeof leads.$inferSelect | null = null;
  let wasCreated = false;
  let isDuplicate = false;
  let ingestWarnings: IngestWarning[] = [];

  // ── Step 0: direct update by targetLeadId (bypasses dedup windows) ───────
  // When the caller already knows the internal lead UUID (e.g. Retell voice,
  // where leadId is stored in call metadata), skip phone-window soft-dedup
  // entirely to avoid creating a duplicate for older leads.
  if (input.targetLeadId) {
    const [targeted] = await db
      .select()
      .from(leads)
      .where(and(eq(leads.id, input.targetLeadId), eq(leads.brokerageId, brokerageId)))
      .limit(1);

    if (targeted) {
      lead = targeted;
      isDuplicate = true;
      await updateLead(targeted.id, buildDedupUpdatePayload(input, targeted, richMeta, budget, allowOverwrite, externalLeadId));
      await logIntake(brokerageId, "duplicate", payload, { source, phone, externalLeadId });
    } else {
      console.warn(`[ingest] targetLeadId ${input.targetLeadId} not found in brokerage ${brokerageId}; falling through to normal dedup`);
    }
  }

  // ── Step 1: dedupe by (brokerageId, externalLeadId) ─────────────────────
  // Source is intentionally excluded from the key — the same external CRM lead
  // should always deduplicate regardless of any source-label variation between
  // imports.
  if (!lead && externalLeadId) {
    const [existing] = await db
      .select()
      .from(leads)
      .where(and(eq(leads.brokerageId, brokerageId), eq(leads.externalLeadId, externalLeadId)))
      .limit(1);

    if (existing) {
      lead = existing;
      isDuplicate = true;
      await updateLead(existing.id, buildDedupUpdatePayload(input, existing, richMeta, budget, allowOverwrite, externalLeadId));
      await logIntake(brokerageId, "duplicate", payload, { source, phone, externalLeadId });
    }
  }

  // ── Step 2: dedupe by (brokerageId, phone) — global or 10-minute window ───
  // "global" scope matches any existing lead with this phone, regardless of age.
  // Required for long-lived channels (inbound SMS) where the same contact may
  // message days or weeks apart.
  // "window" (default) limits matching to the last 10 minutes — a flood gate
  // that prevents duplicate creation during rapid CRM import bursts.
  if (!lead) {
    const whereClause =
      phoneDedupScope === "global"
        ? and(eq(leads.brokerageId, brokerageId), eq(leads.phone, phone))
        : and(eq(leads.brokerageId, brokerageId), eq(leads.phone, phone), gte(leads.updatedAt, new Date(Date.now() - 10 * 60 * 1000)));

    const [recent] = await db.select().from(leads).where(whereClause).limit(1);

    if (recent) {
      lead = recent;
      isDuplicate = true;
      await updateLead(recent.id, buildDedupUpdatePayload(input, recent, richMeta, budget, allowOverwrite, externalLeadId));
      await logIntake(brokerageId, "duplicate", payload, { source, phone, externalLeadId });
    }
  }

  // ── Step 3: create new lead via direct insert ─────────────────────────────
  // Direct insert — Steps 0, 1, 2 are the dedup gates. Using findOrCreateLead
  // here would apply global phone dedup, contradicting the 10-minute soft-
  // dedup contract declared in Step 2.
  if (!lead) {
    const KNOWN_SOURCES = ["zillow", "realtor", "homescom", "email", "direct", "sms", "webform", "followupboss", "kvcore", "sierra", "boomtown", "test", "manual", "voice", "trust_center_simulator"];
    const sourceNorm = KNOWN_SOURCES.includes(source) ? source : "crm_import";

    lead = await insertLeadWithShortId({
      brokerageId,
      phone,
      name: input.name || undefined,
      source: sourceNorm,
      sourceDetail: input.sourceDetail,
      firstContactAt: new Date(),
      lastContactAt: new Date(),
    });
    wasCreated = true;

    // ── Step 4: collect and persist ingest warnings ───────────────────────
    ingestWarnings = [
      ...collectNewLeadWarnings(input, budget),
      ...(input.extraIngestWarnings ?? []),
    ];
    const existingMeta = (lead.metadata ?? {}) as Record<string, unknown>;

    // Task #115: mark test/QA sources with the canonical isTest flag.
    // Two paths: (a) caller passed `input.isTest = true` explicitly (e.g. the
    // owner test-lead seed route), or (b) the source string itself is one of
    // the well-known test-source identifiers. Either path stamps the
    // canonical `leads.isTest` column so analytics/billing/alerting paths
    // can exclude the row from real-volume metrics.
    const TEST_SOURCES = new Set(["test", "qa-test", "trust_center_simulator"]);
    const isTestSource = TEST_SOURCES.has(source) || TEST_SOURCES.has(sourceNorm);
    const isTestLead = input.isTest === true || isTestSource;

    const updatePayload: UpdateLeadData = {
      metadata: { ...existingMeta, ...richMeta },
      lastImportedAt: new Date(),
    };
    if (isTestLead) updatePayload.isTest = true;
    if (input.email) updatePayload.email = input.email;
    if (budget) updatePayload.budget = budget;
    if (input.timeline) updatePayload.timeline = input.timeline;
    if (input.area) updatePayload.propertyInterest = input.area;
    if (input.tags && input.tags.length > 0) updatePayload.tags = input.tags;
    if (externalLeadId) updatePayload.externalLeadId = externalLeadId;
    if (input.needsActionReason) updatePayload.needsActionReason = input.needsActionReason;
    if (consentStatus !== "unknown") updatePayload.consentStatus = consentStatus;
    if (consentSource !== "unknown") updatePayload.consentSource = consentSource;
    if (
      (consentStatus === "opted_in" || consentStatus === "explicit" || consentStatus === "implied") &&
      !lead.consentedAt
    ) {
      updatePayload.consentedAt = new Date();
    }
    if (input.consentSourceUrl) updatePayload.consentSourceUrl = input.consentSourceUrl;
    if (input.consentTextVersion) updatePayload.consentTextVersion = input.consentTextVersion;
    if (input.consentCapturedBy) updatePayload.consentCapturedBy = input.consentCapturedBy;
    if (input.sendingPhoneNumber && !lead.sendingPhoneNumber) updatePayload.sendingPhoneNumber = input.sendingPhoneNumber;
    if (ingestWarnings.length > 0) updatePayload.ingestWarnings = ingestWarnings;

    await updateLead(lead.id, updatePayload);
    await logIntake(brokerageId, "ok", payload, { source, phone, externalLeadId });

    // ── Step 5: emit timeline events ─────────────────────────────────────
    try {
      const { recordLeadEvent } = await import("@/lib/events/lead-events");
      await recordLeadEvent({
        leadId: lead.id,
        brokerageId,
        type: "lead.created",
        actor: "system",
        metadata: {
          source: sourceNorm,
          sourceDetail: input.sourceDetail ?? null,
          consentStatus: consentStatus !== "unknown" ? consentStatus : null,
          ingestWarningCount: ingestWarnings.length,
          externalLeadId: externalLeadId ?? null,
        },
      });
      if (ingestWarnings.length > 0) {
        await recordLeadEvent({
          leadId: lead.id,
          brokerageId,
          type: "ingest.warning",
          actor: "system",
          metadata: { warnings: ingestWarnings, source: sourceNorm },
        });
      }
    } catch (e) {
      console.warn("[ingest] Failed to emit timeline event:", e instanceof Error ? e.message : e);
    }
  }

  // ── Step 6: honour assigned-agent hint ────────────────────────────────────
  // Validate the agent belongs to the same brokerage before assignment to
  // prevent cross-tenant lead routing and notification misrouting.
  if (input.assignedAgentHint && !lead.assignedAgentId) {
    try {
      const [agent] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, input.assignedAgentHint), eq(users.brokerageId, brokerageId)))
        .limit(1);

      if (agent) {
        await db
          .update(leads)
          .set({
            assignedAgentId: input.assignedAgentHint,
            assignedAt: new Date(),
            autoAssigned: false,
            updatedAt: new Date(),
          })
          .where(and(eq(leads.id, lead.id), isNull(leads.assignedAgentId)));
        console.info(`[ingest] Agent hint applied: lead=${lead.id} agent=${input.assignedAgentHint}`);
      } else {
        console.warn(
          `[ingest] assignedAgentHint ${input.assignedAgentHint} is not a member of brokerage ${brokerageId} — assignment skipped`,
        );
      }
    } catch (e) {
      console.warn("[ingest] Failed to apply assignedAgentHint:", e instanceof Error ? e.message : e);
    }
  }

  // ── Step 7: AI outreach decision ──────────────────────────────────────────
  let aiOutreach: string | undefined;
  if (triggerAi && !isDuplicate) {
    const [brokerage] = await db
      .select({
        assumeConsentForCrmImports: brokerages.assumeConsentForCrmImports,
        importConsentOverride: brokerages.importConsentOverride,
      })
      .from(brokerages)
      .where(eq(brokerages.id, brokerageId))
      .limit(1);

    const overrideOn =
      brokerage?.importConsentOverride === true ||
      brokerage?.assumeConsentForCrmImports === true;

    if (consentStatus === "opted_out") {
      aiOutreach = "skipped_opted_out";
    } else if (consentStatus === "opted_in" || consentStatus === "explicit" || consentStatus === "implied" || overrideOn) {
      try {
        const { sendCrmLeadOutreach } = await import("./crm-outreach");
        await sendCrmLeadOutreach(lead.id, brokerageId);
        aiOutreach = "sent";
      } catch (e) {
        console.error("[ingest] AI outreach failed:", e);
        aiOutreach = "error";
      }
    } else {
      aiOutreach = "skipped_no_consent";
      try {
        await updateLead(lead.id, { needsActionReason: "missing_consent" });
      } catch (e) {
        console.warn(
          "[ingest] Failed to mark lead missing_consent:",
          e instanceof Error ? e.message : e,
        );
      }
    }
  }

  return {
    leadId: lead.id,
    created: wasCreated,
    duplicate: isDuplicate,
    aiOutreach,
    warnings: ingestWarnings.length > 0 ? ingestWarnings : undefined,
    ...(aiOutreach === "skipped_no_consent" ? {
      warning: "triggerAi was true but consentStatus is unknown and brokerage.importConsentOverride is off",
      needsReview: true,
    } : {}),
  };
}
