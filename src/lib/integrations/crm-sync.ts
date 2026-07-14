import { db } from "@/lib/db";
import { users, crmConnections, crmAgentMappings, crmTags, leads } from "@/lib/db/schema";
import { eq, and, isNull, sql } from "drizzle-orm";
import { decrypt } from "@/lib/encryption";
import { getCrmProvider, registerCrmProvider } from "./crm-provider";
import type { CrmLead, CrmTag } from "./crm-provider";
import { followUpBossProvider } from "./providers/followupboss";
import { kvcoreProvider } from "./providers/kvcore";
import { sierraProvider } from "./providers/sierra";
import { liondeskProvider } from "./providers/liondesk";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import { updateLead } from "@/lib/db/queries";
import { evaluateCrmLeadForImport, resolveImportPhone } from "./fub-import-helpers";
import type { ImportEvaluation } from "./fub-import-helpers";
import { resolveFubCredential } from "./fub-credentials";
import { mapFubStageToLeadStatus, shouldApplyFubStatus } from "./fub-mapping";
import { mergeCrmConnectionConfig } from "./crm-connection-health";
import { redactFubError } from "./fub-errors";

registerCrmProvider(followUpBossProvider);
registerCrmProvider(kvcoreProvider);
registerCrmProvider(sierraProvider);
registerCrmProvider(liondeskProvider);

export interface ImportAgentsResult {
  imported: number;
  skipped: number;
  agents: Array<{
    externalId: string;
    email: string;
    name?: string;
    phone?: string;
    isNew: boolean;
    userId: string;
  }>;
  error?: string;
}

export interface DetectLeadsResult {
  total: number;
  leads: CrmLead[];
  error?: string;
}

export interface ImportLeadsResult {
  imported: number;
  skipped: number;
  error?: string;
}

export interface SyncLeadsResult {
  imported: number;
  updated: number;
  skipped: number;
  duplicates: number;
  errors: number;
  totalFetched: number;
  skipReasons: Record<string, number>;
  reconciliationComplete?: boolean;
  nextCursor?: string | null;
  error?: string;
}

export interface FubDiagnosticPreviewRow {
  externalId: string;
  name?: string;
  email?: string;
  phone?: string;
  decision: ImportEvaluation["decision"];
  reason: string;
  usedPlaceholderPhone?: boolean;
}

export interface FubDiagnosticResult {
  apiKeyValid: boolean;
  agentCount: number;
  peopleTotal: number;
  sample: FubDiagnosticPreviewRow[];
  error?: string;
}

export interface SyncTagsResult {
  synced: number;
  tags: CrmTag[];
  error?: string;
}

export interface AgentRosterSyncResult {
  newAgents: number;
  deactivated: number;
  reactivated: number;
  error?: string;
}

async function getConnectionAndKey(brokerageId: string, provider: string, opts?: { requireEnabled?: boolean }) {
  const [connection] = await db
    .select()
    .from(crmConnections)
    .where(
      and(
        eq(crmConnections.brokerageId, brokerageId),
        eq(crmConnections.provider, provider),
        eq(crmConnections.status, "connected")
      )
    )
    .limit(1);

  if (!connection || !connection.accessTokenEnc) {
    return null;
  }

  if (opts?.requireEnabled) {
    const config = (connection.config ?? {}) as Record<string, unknown>;
    if (config.enabled === false) {
      return null;
    }
  }

  if (provider === "followupboss") {
    const resolved = await resolveFubCredential(connection);
    return { connection: resolved.connection, apiKey: resolved.credential };
  }

  const apiKey = decrypt(connection.accessTokenEnc);
  return { connection, apiKey };
}

async function resolveAssignedAgentHint(
  brokerageId: string,
  providerName: string,
  externalAgentId: string | undefined,
): Promise<string | undefined> {
  if (!externalAgentId) return undefined;
  const [mapping] = await db
    .select({ userId: crmAgentMappings.userId })
    .from(crmAgentMappings)
    .where(
      and(
        eq(crmAgentMappings.brokerageId, brokerageId),
        eq(crmAgentMappings.provider, providerName),
        eq(crmAgentMappings.externalAgentId, externalAgentId),
        eq(crmAgentMappings.isActive, true),
      ),
    )
    .limit(1);
  return mapping?.userId;
}

async function applyImportedStatus(
  brokerageId: string,
  providerName: string,
  leadId: string,
  crmStatus: string | undefined,
): Promise<void> {
  const mappedStatus = crmStatus
    ? providerName === "followupboss"
      ? mapFubStageToLeadStatus(crmStatus)
      : mapCrmStatusToLeadStatus(crmStatus)
    : undefined;
  if (!mappedStatus) return;
  const [current] = await db
    .select({ status: leads.status })
    .from(leads)
    .where(and(eq(leads.id, leadId), eq(leads.brokerageId, brokerageId)))
    .limit(1);
  if (!current) return;
  if (providerName === "followupboss" && !shouldApplyFubStatus(current.status, mappedStatus)) return;
  const typedStatus = mappedStatus as typeof leads.$inferSelect.status;
  await updateLead(leadId, { status: typedStatus });
}

async function applyImportedAssignment(
  brokerageId: string,
  leadId: string,
  assignedAgentId: string | undefined,
): Promise<void> {
  if (!assignedAgentId) return;
  const [current] = await db
    .select({ assignedAgentId: leads.assignedAgentId })
    .from(leads)
    .where(and(eq(leads.id, leadId), eq(leads.brokerageId, brokerageId)))
    .limit(1);
  if (current && current.assignedAgentId !== assignedAgentId) {
    await updateLead(leadId, { assignedAgentId });
  }
}

export async function importAgentsFromCrm(
  brokerageId: string,
  providerName: string
): Promise<ImportAgentsResult> {
  const provider = getCrmProvider(providerName);
  if (!provider) {
    return { imported: 0, skipped: 0, agents: [], error: `Unknown CRM provider: ${providerName}` };
  }

  const connData = await getConnectionAndKey(brokerageId, providerName);
  if (!connData) {
    return { imported: 0, skipped: 0, agents: [], error: "No active CRM connection" };
  }

  const result = await provider.fetchAgents(connData.apiKey);
  if (!result.success || !result.data) {
    return { imported: 0, skipped: 0, agents: [], error: result.error };
  }

  const importedAgents: ImportAgentsResult["agents"] = [];
  let imported = 0;
  let skipped = 0;

  for (const crmAgent of result.data) {
    if (!crmAgent.email) {
      skipped++;
      continue;
    }

    const [existingMapping] = await db
      .select()
      .from(crmAgentMappings)
      .where(
        and(
          eq(crmAgentMappings.brokerageId, brokerageId),
          eq(crmAgentMappings.provider, providerName),
          eq(crmAgentMappings.externalAgentId, crmAgent.externalId)
        )
      )
      .limit(1);

    if (existingMapping) {
      await db
        .update(crmAgentMappings)
        .set({ isActive: crmAgent.isActive, lastSyncAt: new Date(), updatedAt: new Date() })
        .where(eq(crmAgentMappings.id, existingMapping.id));

      importedAgents.push({
        externalId: crmAgent.externalId,
        email: crmAgent.email,
        name: crmAgent.name,
        phone: crmAgent.phone,
        isNew: false,
        userId: existingMapping.userId,
      });
      skipped++;
      continue;
    }

    const [existingUser] = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.email, crmAgent.email.toLowerCase()),
          eq(users.brokerageId, brokerageId)
        )
      )
      .limit(1);

    let userId: string;
    let isNew = false;

    if (existingUser) {
      userId = existingUser.id;
      if (crmAgent.name && !existingUser.name) {
        await db
          .update(users)
          .set({ name: crmAgent.name, updatedAt: new Date() })
          .where(eq(users.id, existingUser.id));
      }
      if (crmAgent.phone && !existingUser.phone) {
        await db
          .update(users)
          .set({ phone: crmAgent.phone, updatedAt: new Date() })
          .where(eq(users.id, existingUser.id));
      }
    } else {
      const [unlinkedUser] = await db
        .select()
        .from(users)
        .where(
          and(
            eq(users.email, crmAgent.email.toLowerCase()),
            isNull(users.brokerageId)
          )
        )
        .limit(1);

      if (unlinkedUser) {
        userId = unlinkedUser.id;
        await db
          .update(users)
          .set({ brokerageId, role: "agent", updatedAt: new Date() })
          .where(eq(users.id, unlinkedUser.id));
      } else {
        const [otherBrokerageUser] = await db
          .select()
          .from(users)
          .where(eq(users.email, crmAgent.email.toLowerCase()))
          .limit(1);

        if (otherBrokerageUser) {
          skipped++;
          continue;
        }

        const [newUser] = await db
          .insert(users)
          .values({
            email: crmAgent.email.toLowerCase(),
            name: crmAgent.name,
            phone: crmAgent.phone,
            role: "agent",
            brokerageId,
            isActive: crmAgent.isActive,
          })
          .returning();
        userId = newUser.id;
        isNew = true;
        imported++;
      }
    }

    await db.insert(crmAgentMappings).values({
      brokerageId,
      provider: providerName,
      externalAgentId: crmAgent.externalId,
      userId,
      isActive: crmAgent.isActive,
      lastSyncAt: new Date(),
    });

    importedAgents.push({
      externalId: crmAgent.externalId,
      email: crmAgent.email,
      name: crmAgent.name,
      phone: crmAgent.phone,
      isNew,
      userId,
    });
  }

  await db
    .update(crmConnections)
    .set({
      lastSyncAt: new Date(),
      lastError: null,
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, connData.connection.id));
  await mergeCrmConnectionConfig(connData.connection.id, {
    agentCount: result.data.length,
    lastAgentSync: new Date().toISOString(),
  });

  return { imported, skipped, agents: importedAgents };
}

export async function detectLeadsFromCrm(
  brokerageId: string,
  providerName: string,
  opts?: { limit?: number; offset?: number }
): Promise<DetectLeadsResult> {
  const provider = getCrmProvider(providerName);
  if (!provider) {
    return { total: 0, leads: [], error: `Unknown CRM provider: ${providerName}` };
  }

  const connData = await getConnectionAndKey(brokerageId, providerName);
  if (!connData) {
    return { total: 0, leads: [], error: "No active CRM connection" };
  }

  const result = await provider.fetchLeads(connData.apiKey, {
    limit: opts?.limit ?? 50,
    offset: opts?.offset ?? 0,
  });

  if (!result.success || !result.data) {
    return { total: 0, leads: [], error: result.error };
  }

  return { total: result.data.total, leads: result.data.leads };
}

export async function importLeadsFromCrm(
  brokerageId: string,
  providerName: string,
  leadExternalIds: string[]
): Promise<ImportLeadsResult> {
  const provider = getCrmProvider(providerName);
  if (!provider) {
    return { imported: 0, skipped: 0, error: `Unknown CRM provider: ${providerName}` };
  }

  const connData = await getConnectionAndKey(brokerageId, providerName);
  if (!connData) {
    return { imported: 0, skipped: 0, error: "No active CRM connection" };
  }

  const result = await provider.fetchLeads(connData.apiKey, { limit: 200 });
  if (!result.success || !result.data) {
    return { imported: 0, skipped: 0, error: result.error };
  }

  const selectedLeads = result.data.leads.filter((l) => leadExternalIds.includes(l.externalId));
  const isFub = providerName === "followupboss";
  let imported = 0;
  let skippedCount = 0;

  for (const crmLead of selectedLeads) {
    let phone: string | null;

    if (isFub) {
      const existingByExternal = crmLead.externalId
        ? await db
            .select({ id: leads.id })
            .from(leads)
            .where(and(eq(leads.brokerageId, brokerageId), eq(leads.externalLeadId, crmLead.externalId)))
            .limit(1)
        : [];

      const evaluation = evaluateCrmLeadForImport(crmLead, {
        alreadyInLeadHandler: existingByExternal.length > 0,
      });

      if (evaluation.decision === "would_skip") {
        skippedCount++;
        continue;
      }
      phone = resolveImportPhone(crmLead, evaluation);
    } else {
      if (!crmLead.phone && !crmLead.email) {
        skippedCount++;
        continue;
      }
      phone = normalizePhone(crmLead.phone ?? "");
    }

    if (!phone) {
      skippedCount++;
      continue;
    }

    const assignedAgentHint = await resolveAssignedAgentHint(
      brokerageId,
      providerName,
      crmLead.assignedAgentExternalId,
    );
    const ingestResult = await ingestLeadFromImport({
      brokerageId,
      phone,
      name: crmLead.name,
      email: crmLead.email,
      source: providerName,
      sourceDetail: crmLead.source,
      externalLeadId: crmLead.externalId,
      sourceUpdatedAt: crmLead.updatedAt,
      budget: crmLead.budget,
      tags: crmLead.tags ?? [],
      notes: crmLead.notes,
      propertyAddress: crmLead.propertyAddress,
      ...(isFub ? { phoneDedupScope: "global" as const } : {}),
      consentStatus: "unknown",
      consentSource: "crm",
      triggerAi: false,
      assignedAgentHint,
    });

    await applyImportedAssignment(brokerageId, ingestResult.leadId, assignedAgentHint);
    await applyImportedStatus(brokerageId, providerName, ingestResult.leadId, crmLead.status);

    if (ingestResult.created) {
      imported++;
    } else {
      skippedCount++;
    }
  }

  await db
    .update(crmConnections)
    .set({ lastSyncAt: new Date(), lastError: null, updatedAt: new Date() })
    .where(eq(crmConnections.id, connData.connection.id));

  return { imported, skipped: skippedCount };
}

/**
 * Backfill leads from a CRM provider into LeadHandler.
 * Paginates provider.fetchLeads, dedupes by externalLeadId, and uses
 * ingestLeadFromImport with global phone dedup + unknown consent.
 */
export async function syncLeadsFromCrm(
  brokerageId: string,
  providerName: string,
  opts?: { maxLeads?: number; pageSize?: number; since?: string }
): Promise<SyncLeadsResult> {
  const runStartedAt = new Date();
  const maxLeads = Math.min(Math.max(opts?.maxLeads ?? 200, 1), 500);
  const pageSize = Math.min(Math.max(opts?.pageSize ?? 50, 1), 100);

  const empty: SyncLeadsResult = {
    imported: 0,
    updated: 0,
    skipped: 0,
    duplicates: 0,
    errors: 0,
    totalFetched: 0,
    skipReasons: {},
  };

  const provider = getCrmProvider(providerName);
  if (!provider) return { ...empty, error: `Unknown CRM provider: ${providerName}` };

  const connData = await getConnectionAndKey(brokerageId, providerName);
  if (!connData) return { ...empty, error: "No active CRM connection" };

  const result: SyncLeadsResult = { ...empty };
  const isFub = providerName === "followupboss";
  const isFubReconciliation = isFub && typeof opts?.since === "string" && !!opts.since;
  const connectionConfig = (connData.connection.config ?? {}) as Record<string, unknown>;
  const storedPage = connectionConfig.fubReconciliationPage && typeof connectionConfig.fubReconciliationPage === "object"
    ? connectionConfig.fubReconciliationPage as Record<string, unknown>
    : null;
  const resumeStoredPage = isFubReconciliation
    && storedPage?.since === opts?.since
    && typeof storedPage?.nextCursor === "string"
    && typeof storedPage?.highWater === "string";
  const highWater = resumeStoredPage
    ? String(storedPage!.highWater)
    : runStartedAt.toISOString();
  let nextCursor = resumeStoredPage ? String(storedPage!.nextCursor) : null;
  let offset = 0;
  let reconciliationComplete = false;

  const checkpointReconciliationPage = async (cursor: string): Promise<void> => {
    if (!isFubReconciliation) return;
    const pageState = JSON.stringify({
      since: opts!.since,
      nextCursor: cursor,
      highWater,
      checkpointedAt: new Date().toISOString(),
    });
    await db
      .update(crmConnections)
      .set({
        config: sql`(coalesce(${crmConnections.config}, '{}'::jsonb) - 'fubReconciliationPage') || jsonb_build_object('fubReconciliationPage', ${pageState}::jsonb)`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(crmConnections.id, connData.connection.id),
          sql`coalesce(${crmConnections.config}->>'fubReconciliationCursor', '') = ${opts!.since!}`,
        ),
      );
  };

  while (result.totalFetched < maxLeads) {
    const remaining = maxLeads - result.totalFetched;
    const limit = Math.min(pageSize, remaining);

    const page = await provider.fetchLeads(connData.apiKey, {
      limit,
      offset,
      since: opts?.since,
      ...(isFub && nextCursor ? { cursor: nextCursor } : {}),
    });
    if (!page.success || !page.data) {
      result.error = page.error ?? "Failed to fetch leads from provider";
      break;
    }

    const fetched = page.data.leads;
    if (fetched.length === 0) {
      if (isFub && page.data.hasMore) {
        result.error = "Follow Up Boss reported more people but returned an empty page";
      } else {
        reconciliationComplete = true;
      }
      break;
    }

    const errorsBeforePage = result.errors;

    for (const crmLead of fetched) {
      result.totalFetched++;

      try {
        const existing = crmLead.externalId
          ? await db
              .select({ id: leads.id })
              .from(leads)
              .where(and(eq(leads.brokerageId, brokerageId), eq(leads.externalLeadId, crmLead.externalId)))
              .limit(1)
          : [];

        const alreadyInLeadHandler = existing.length > 0;
        let phone: string | null;
        let isUpdate = alreadyInLeadHandler;

        if (isFub) {
          const evaluation = evaluateCrmLeadForImport(crmLead, { alreadyInLeadHandler });
          if (evaluation.decision === "would_skip") {
            result.skipped++;
            result.skipReasons[evaluation.reason] = (result.skipReasons[evaluation.reason] ?? 0) + 1;
            continue;
          }
          phone = resolveImportPhone(crmLead, evaluation);
          isUpdate = evaluation.decision === "would_update";
        } else {
          if (!crmLead.phone && !crmLead.email) {
            result.skipped++;
            result.skipReasons["No phone or email"] = (result.skipReasons["No phone or email"] ?? 0) + 1;
            continue;
          }
          phone = normalizePhone(crmLead.phone ?? "");
        }

        if (!phone) {
          result.skipped++;
          result.skipReasons["Phone could not be resolved"] = (result.skipReasons["Phone could not be resolved"] ?? 0) + 1;
          continue;
        }

        const assignedAgentHint = await resolveAssignedAgentHint(
          brokerageId,
          providerName,
          crmLead.assignedAgentExternalId,
        );
        const ingestResult = await ingestLeadFromImport({
          brokerageId,
          phone,
          name: crmLead.name,
          email: crmLead.email,
          source: providerName,
          sourceDetail: crmLead.source,
          externalLeadId: crmLead.externalId,
          sourceUpdatedAt: crmLead.updatedAt,
          budget: crmLead.budget,
          tags: crmLead.tags ?? [],
          notes: crmLead.notes,
          propertyAddress: crmLead.propertyAddress,
          ...(isFub ? { phoneDedupScope: "global" as const } : {}),
          consentStatus: "unknown",
          consentSource: "crm",
          triggerAi: false,
          assignedAgentHint,
        });

        await applyImportedAssignment(brokerageId, ingestResult.leadId, assignedAgentHint);
        await applyImportedStatus(brokerageId, providerName, ingestResult.leadId, crmLead.status);

        if (ingestResult.created) {
          result.imported++;
        } else if (isUpdate) {
          result.updated++;
        } else {
          result.duplicates++;
        }
      } catch (err) {
        result.errors++;
        console.warn(`[syncLeadsFromCrm] error on ${crmLead.externalId}:`, err);
      }
    }

    // A page containing an unprocessed row must be retried from the same
    // provider cursor. Advancing would permanently skip that lead.
    if (result.errors > errorsBeforePage) {
      result.error = isFub
        ? "One or more Follow Up Boss people could not be processed; reconciliation will retry this page"
        : "One or more CRM leads could not be processed";
      break;
    }

    if (isFub) {
      const providerCursor = page.data.nextCursor ?? null;
      if (page.data.hasMore && !providerCursor) {
        result.error = "Follow Up Boss reported more people without a continuation cursor";
        break;
      }
      nextCursor = providerCursor;
      result.nextCursor = providerCursor;
      if (providerCursor) {
        await checkpointReconciliationPage(providerCursor);
        continue;
      }
      reconciliationComplete = true;
      break;
    }

    if (fetched.length < limit) {
      reconciliationComplete = true;
      break;
    }
    offset += fetched.length;
  }

  result.reconciliationComplete = isFubReconciliation ? reconciliationComplete : undefined;

  await db
    .update(crmConnections)
    .set({
      lastSyncAt: new Date(),
      lastError: result.error ?? null,
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, connData.connection.id));
  await mergeCrmConnectionConfig(connData.connection.id, {
    lastLeadSync: new Date().toISOString(),
    lastLeadSyncImported: result.imported,
    lastLeadSyncSkipped: result.skipped,
  });
  if (isFubReconciliation && reconciliationComplete && !result.error && result.errors === 0) {
    await db
      .update(crmConnections)
      .set({
        config: sql`(coalesce(${crmConnections.config}, '{}'::jsonb) - 'fubReconciliationPage') || jsonb_build_object(
          'fubReconciliationCursor', ${highWater},
          'lastReconciliationAt', ${new Date().toISOString()}
        )`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(crmConnections.id, connData.connection.id),
          sql`coalesce(${crmConnections.config}->>'fubReconciliationCursor', '') = ${opts!.since!}`,
        ),
      );
  }

  return result;
}

/**
 * Run a diagnostic against the FUB API for the brokerage's connection.
 * Returns counts + a sample preview of decisions. Never returns the API key.
 */
export async function runFubDiagnostic(
  brokerageId: string,
  sampleSize: number = 10
): Promise<FubDiagnosticResult> {
  const empty: FubDiagnosticResult = {
    apiKeyValid: false,
    agentCount: 0,
    peopleTotal: 0,
    sample: [],
  };

  const provider = getCrmProvider("followupboss");
  if (!provider) return { ...empty, error: "Follow Up Boss provider not registered" };

  const connData = await getConnectionAndKey(brokerageId, "followupboss");
  if (!connData) return { ...empty, error: "No active Follow Up Boss connection" };

  const validation = await provider.validateCredentials(connData.apiKey);
  if (!validation.success) {
    const error = redactFubError(validation.error ?? "API key validation failed");
    await db.update(crmConnections).set({ lastError: error, updatedAt: new Date() }).where(eq(crmConnections.id, connData.connection.id));
    await mergeCrmConnectionConfig(connData.connection.id, {
      lastCredentialCheckAt: new Date().toISOString(),
      lastCredentialCheckStatus: "failed",
    });
    return { ...empty, apiKeyValid: false, error: validation.error ?? "API key validation failed" };
  }

  const agentCount = validation.data?.agentCount ?? 0;
  const size = Math.min(Math.max(sampleSize, 1), 50);

  const page = await provider.fetchLeads(connData.apiKey, { limit: size, offset: 0 });
  if (!page.success || !page.data) {
    const error = redactFubError(page.error ?? "FUB lead diagnostic failed");
    await db.update(crmConnections).set({ lastError: error, updatedAt: new Date() }).where(eq(crmConnections.id, connData.connection.id));
    await mergeCrmConnectionConfig(connData.connection.id, {
      lastCredentialCheckAt: new Date().toISOString(),
      lastCredentialCheckStatus: "verified",
      lastDiagnosticErrorAt: new Date().toISOString(),
    });
    return { apiKeyValid: true, agentCount, peopleTotal: 0, sample: [], error: page.error };
  }

  const externalIds = page.data.leads.map((l) => l.externalId).filter(Boolean);
  const existingSet = new Set<string>();
  if (externalIds.length > 0) {
    const { inArray } = await import("drizzle-orm");
    const existingRows = await db
      .select({ externalLeadId: leads.externalLeadId })
      .from(leads)
      .where(and(eq(leads.brokerageId, brokerageId), inArray(leads.externalLeadId, externalIds)));
    for (const r of existingRows) {
      if (r.externalLeadId) existingSet.add(r.externalLeadId);
    }
  }

  const sample: FubDiagnosticPreviewRow[] = page.data.leads.slice(0, size).map((l) => {
    const ev = evaluateCrmLeadForImport(l, { alreadyInLeadHandler: existingSet.has(l.externalId) });
    return {
      externalId: l.externalId,
      name: l.name,
      email: l.email,
      phone: l.phone,
      decision: ev.decision,
      reason: ev.reason,
      usedPlaceholderPhone: ev.usedPlaceholderPhone,
    };
  });

  await db.update(crmConnections).set({ lastError: null, updatedAt: new Date() }).where(eq(crmConnections.id, connData.connection.id));
  await mergeCrmConnectionConfig(connData.connection.id, {
    lastCredentialCheckAt: new Date().toISOString(),
    lastCredentialCheckStatus: "verified",
    lastDiagnosticAt: new Date().toISOString(),
    lastDiagnosticErrorAt: null,
    diagnosticPeopleTotal: page.data.total,
    diagnosticAgentCount: agentCount,
  });

  return {
    apiKeyValid: true,
    agentCount,
    peopleTotal: page.data.total,
    sample,
  };
}

export async function syncTagsFromCrm(
  brokerageId: string,
  providerName: string
): Promise<SyncTagsResult> {
  const provider = getCrmProvider(providerName);
  if (!provider) {
    return { synced: 0, tags: [], error: `Unknown CRM provider: ${providerName}` };
  }

  const connData = await getConnectionAndKey(brokerageId, providerName);
  if (!connData) {
    return { synced: 0, tags: [], error: "No active CRM connection" };
  }

  const result = await provider.fetchTags(connData.apiKey);
  if (!result.success || !result.data) {
    return { synced: 0, tags: [], error: result.error };
  }

  let synced = 0;
  for (const tag of result.data) {
    const [existing] = await db
      .select()
      .from(crmTags)
      .where(
        and(
          eq(crmTags.brokerageId, brokerageId),
          eq(crmTags.provider, providerName),
          eq(crmTags.externalTagId, tag.externalId)
        )
      )
      .limit(1);

    if (existing) {
      await db
        .update(crmTags)
        .set({ name: tag.name, isActive: true, updatedAt: new Date() })
        .where(eq(crmTags.id, existing.id));
    } else {
      await db.insert(crmTags).values({
        brokerageId,
        provider: providerName,
        externalTagId: tag.externalId,
        name: tag.name,
      });
      synced++;
    }
  }

  return { synced, tags: result.data };
}

export async function pushNoteTocrm(
  brokerageId: string,
  providerName: string,
  externalLeadId: string,
  note: string
): Promise<{ success: boolean; error?: string }> {
  const provider = getCrmProvider(providerName);
  if (!provider) return { success: false, error: "Unknown provider" };

  const connData = await getConnectionAndKey(brokerageId, providerName, { requireEnabled: true });
  if (!connData) return { success: false, error: "No active or enabled connection" };

  const result = await provider.pushNote(connData.apiKey, { externalLeadId, note });
  return { success: result.success, error: result.error };
}

export async function pushStatusToCrm(
  brokerageId: string,
  providerName: string,
  externalLeadId: string,
  status: string
): Promise<{ success: boolean; error?: string }> {
  const provider = getCrmProvider(providerName);
  if (!provider) return { success: false, error: "Unknown provider" };

  const connData = await getConnectionAndKey(brokerageId, providerName, { requireEnabled: true });
  if (!connData) return { success: false, error: "No active or enabled connection" };

  const result = await provider.pushStatus(connData.apiKey, { externalLeadId, status });
  return { success: result.success, error: result.error };
}

export async function syncAgentRoster(
  brokerageId: string,
  providerName: string
): Promise<AgentRosterSyncResult> {
  const provider = getCrmProvider(providerName);
  if (!provider) {
    return { newAgents: 0, deactivated: 0, reactivated: 0, error: "Unknown provider" };
  }

  const connData = await getConnectionAndKey(brokerageId, providerName);
  if (!connData) {
    return { newAgents: 0, deactivated: 0, reactivated: 0, error: "No active connection" };
  }

  const agentsResult = await provider.fetchAgents(connData.apiKey);
  if (!agentsResult.success || !agentsResult.data) {
    return { newAgents: 0, deactivated: 0, reactivated: 0, error: agentsResult.error };
  }

  const existingMappings = await db
    .select()
    .from(crmAgentMappings)
    .where(
      and(
        eq(crmAgentMappings.brokerageId, brokerageId),
        eq(crmAgentMappings.provider, providerName)
      )
    );

  const existingByExternalId = new Map(existingMappings.map((m) => [m.externalAgentId, m]));
  const crmExternalIds = new Set(agentsResult.data.map((a) => a.externalId));

  let newAgents = 0;
  let deactivated = 0;
  let reactivated = 0;

  for (const crmAgent of agentsResult.data) {
    if (!crmAgent.email) continue;

    const existing = existingByExternalId.get(crmAgent.externalId);

    if (existing) {
      if (!existing.isActive && crmAgent.isActive) {
        await db
          .update(crmAgentMappings)
          .set({ isActive: true, lastSyncAt: new Date(), updatedAt: new Date() })
          .where(eq(crmAgentMappings.id, existing.id));
        await db
          .update(users)
          .set({ isActive: true, updatedAt: new Date() })
          .where(eq(users.id, existing.userId));
        reactivated++;
      } else if (existing.isActive && !crmAgent.isActive) {
        await db
          .update(crmAgentMappings)
          .set({ isActive: false, lastSyncAt: new Date(), updatedAt: new Date() })
          .where(eq(crmAgentMappings.id, existing.id));
        await db
          .update(users)
          .set({ isActive: false, updatedAt: new Date() })
          .where(eq(users.id, existing.userId));
        deactivated++;
      } else {
        await db
          .update(crmAgentMappings)
          .set({ lastSyncAt: new Date(), updatedAt: new Date() })
          .where(eq(crmAgentMappings.id, existing.id));
      }
    } else {
      const [existingUser] = await db
        .select()
        .from(users)
        .where(
          and(
            eq(users.email, crmAgent.email.toLowerCase()),
            eq(users.brokerageId, brokerageId)
          )
        )
        .limit(1);

      let userId: string;
      if (existingUser) {
        userId = existingUser.id;
      } else {
        const [unlinkedUser] = await db
          .select()
          .from(users)
          .where(
            and(
              eq(users.email, crmAgent.email.toLowerCase()),
              isNull(users.brokerageId)
            )
          )
          .limit(1);

        if (unlinkedUser) {
          userId = unlinkedUser.id;
          await db.update(users).set({ brokerageId, role: "agent", updatedAt: new Date() }).where(eq(users.id, unlinkedUser.id));
        } else {
          const [otherBrokerageUser] = await db
            .select()
            .from(users)
            .where(eq(users.email, crmAgent.email.toLowerCase()))
            .limit(1);

          if (otherBrokerageUser) {
            continue;
          }

          const [newUser] = await db
            .insert(users)
            .values({
              email: crmAgent.email.toLowerCase(),
              name: crmAgent.name,
              phone: crmAgent.phone,
              role: "agent",
              brokerageId,
              isActive: crmAgent.isActive,
            })
            .returning();
          userId = newUser.id;
        }
      }

      await db.insert(crmAgentMappings).values({
        brokerageId,
        provider: providerName,
        externalAgentId: crmAgent.externalId,
        userId,
        isActive: crmAgent.isActive,
        lastSyncAt: new Date(),
      });
      newAgents++;
    }
  }

  for (const mapping of existingMappings) {
    if (mapping.isActive && !crmExternalIds.has(mapping.externalAgentId)) {
      await db
        .update(crmAgentMappings)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(crmAgentMappings.id, mapping.id));
      deactivated++;
    }
  }

  await db
    .update(crmConnections)
    .set({
      lastSyncAt: new Date(),
      lastError: null,
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, connData.connection.id));
  await mergeCrmConnectionConfig(connData.connection.id, {
    agentCount: agentsResult.data.length,
    lastRosterSync: new Date().toISOString(),
  });

  return { newAgents, deactivated, reactivated };
}

export async function getCrmImportedAgents(brokerageId: string, providerName: string) {
  const mappings = await db
    .select({
      mappingId: crmAgentMappings.id,
      externalAgentId: crmAgentMappings.externalAgentId,
      isActive: crmAgentMappings.isActive,
      lastSyncAt: crmAgentMappings.lastSyncAt,
      userId: users.id,
      userName: users.name,
      userEmail: users.email,
      userPhone: users.phone,
      userIsActive: users.isActive,
      userRole: users.role,
    })
    .from(crmAgentMappings)
    .innerJoin(users, eq(crmAgentMappings.userId, users.id))
    .where(
      and(
        eq(crmAgentMappings.brokerageId, brokerageId),
        eq(crmAgentMappings.provider, providerName)
      )
    );

  return mappings;
}

export async function updateAgentMappingStatus(
  brokerageId: string,
  providerName: string,
  updates: { externalId: string; isActive: boolean; name?: string; phone?: string }[]
): Promise<{ updated: number }> {
  let updated = 0;

  for (const update of updates) {
    const [mapping] = await db
      .select()
      .from(crmAgentMappings)
      .where(
        and(
          eq(crmAgentMappings.brokerageId, brokerageId),
          eq(crmAgentMappings.provider, providerName),
          eq(crmAgentMappings.externalAgentId, update.externalId)
        )
      )
      .limit(1);

    if (mapping) {
      await db
        .update(crmAgentMappings)
        .set({ isActive: update.isActive, updatedAt: new Date() })
        .where(eq(crmAgentMappings.id, mapping.id));

      const userUpdates: Record<string, unknown> = { isActive: update.isActive, updatedAt: new Date() };
      if (update.name !== undefined) userUpdates.name = update.name;
      if (update.phone !== undefined) userUpdates.phone = update.phone;

      await db
        .update(users)
        .set(userUpdates)
        .where(eq(users.id, mapping.userId));

      updated++;
    }
  }

  return { updated };
}

export async function getCrmTags(brokerageId: string, providerName: string) {
  return db
    .select()
    .from(crmTags)
    .where(
      and(
        eq(crmTags.brokerageId, brokerageId),
        eq(crmTags.provider, providerName)
      )
    );
}

function mapCrmStatusToLeadStatus(crmStatus: string): string | undefined {
  const map: Record<string, string> = {
    "New": "new",
    "new": "new",
    "Contacted": "contacted",
    "contacted": "contacted",
    "Qualified": "qualified",
    "qualified": "qualified",
    "Prospect": "assigned",
    "prospect": "assigned",
    "Active Client": "converted",
    "active_client": "converted",
    "active": "converted",
    "Past Client": "closed",
    "past_client": "closed",
    "closed": "closed",
    "Trash": "dead",
    "trash": "dead",
    "dead": "dead",
    "assigned": "assigned",
    "converted": "converted",
  };
  return map[crmStatus];
}

function normalizePhone(raw: string): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.length > 10) return `+${digits}`;
  return raw.trim();
}

export interface PushLeadToCrmData {
  leadId?: string | null;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  source?: string | null;
  intent?: string;
  budget?: string;
  timeline?: string;
  area?: string;
  notes?: string;
  propertyAddress?: string;
  tags?: string[];
}

export async function pushLeadToCrm(
  brokerageId: string,
  lead: PushLeadToCrmData
): Promise<{ pushed: boolean; provider?: string; externalLeadId?: string; error?: string }> {
  const connections = await db
    .select()
    .from(crmConnections)
    .where(
      and(
        eq(crmConnections.brokerageId, brokerageId),
        eq(crmConnections.status, "connected")
      )
    )
    .limit(1);

  if (connections.length === 0) {
    return { pushed: false, error: "No active CRM connection" };
  }

  const connection = connections[0];
  const config = (connection.config ?? {}) as Record<string, unknown>;
  if (config.enabled === false) {
    return { pushed: false, provider: connection.provider, error: "CRM integration is disabled" };
  }

  if (!connection.accessTokenEnc) {
    return { pushed: false, provider: connection.provider, error: "No API key stored" };
  }

  const provider = getCrmProvider(connection.provider);
  if (!provider) {
    return { pushed: false, provider: connection.provider, error: `Unknown provider: ${connection.provider}` };
  }

  let apiKey: string;
  try {
    apiKey = connection.provider === "followupboss"
      ? (await resolveFubCredential(connection)).credential
      : decrypt(connection.accessTokenEnc);
  } catch {
    return { pushed: false, provider: connection.provider, error: "Failed to decrypt API key" };
  }

  const nameParts = (lead.name ?? "").trim().split(/\s+/);
  const firstName = nameParts[0] || undefined;
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : undefined;

  const noteLines: string[] = [];
  if (lead.intent) noteLines.push(`Intent: ${lead.intent}`);
  if (lead.budget) noteLines.push(`Budget: ${lead.budget}`);
  if (lead.timeline) noteLines.push(`Timeline: ${lead.timeline}`);
  if (lead.area) noteLines.push(`Area: ${lead.area}`);
  const meta = (lead as unknown as Record<string, unknown>).metadata as Record<string, unknown> | undefined;
  if (meta?.financing) {
    let financingNote = `Financing: ${meta.financing}`;
    if (meta.preapproval_amount) financingNote += ` ($${Number(meta.preapproval_amount).toLocaleString()})`;
    if (meta.lender_name) financingNote += ` — ${meta.lender_name}`;
    noteLines.push(financingNote);
  }
  if (lead.notes) noteLines.push(lead.notes);

  const result = await provider.pushLead(apiKey, {
    firstName,
    lastName,
    phone: lead.phone ?? undefined,
    email: lead.email ?? undefined,
    source: lead.source ?? "LeadHandler",
    tags: lead.tags ?? ["LeadHandler", "Qualified"],
    notes: noteLines.length > 0 ? noteLines.join("\n") : undefined,
    propertyAddress: lead.propertyAddress,
    budget: lead.budget,
  });

  if (!result.success) {
    await db
      .update(crmConnections)
      .set({ lastError: result.error ?? "Push failed", updatedAt: new Date() })
      .where(eq(crmConnections.id, connection.id));
    return { pushed: false, provider: connection.provider, error: result.error };
  }

  const externalLeadId = result.data?.externalId?.trim();
  if (externalLeadId && lead.leadId) {
    await db
      .update(leads)
      .set({ externalLeadId, updatedAt: new Date() })
      .where(
        and(
          eq(leads.id, lead.leadId),
          eq(leads.brokerageId, brokerageId),
          isNull(leads.externalLeadId),
        ),
      );
  }

  return { pushed: true, provider: connection.provider, externalLeadId };
}
