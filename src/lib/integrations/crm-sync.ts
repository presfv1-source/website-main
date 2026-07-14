import { db } from "@/lib/db";
import { users, crmConnections, crmAgentMappings, crmTags, leads } from "@/lib/db/schema";
import { eq, and, isNull } from "drizzle-orm";
import { decrypt } from "@/lib/encryption";
import { getCrmProvider, registerCrmProvider } from "./crm-provider";
import type { CrmAgent, CrmLead, CrmTag } from "./crm-provider";
import { followUpBossProvider } from "./providers/followupboss";
import { kvcoreProvider } from "./providers/kvcore";
import { sierraProvider } from "./providers/sierra";
import { liondeskProvider } from "./providers/liondesk";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import { updateLead } from "@/lib/db/queries";
import { evaluateCrmLeadForImport, resolveImportPhone } from "./fub-import-helpers";
import type { ImportEvaluation } from "./fub-import-helpers";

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

  const apiKey = decrypt(connection.accessTokenEnc);
  return { connection, apiKey };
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
      config: {
        ...(connData.connection.config as Record<string, unknown> ?? {}),
        agentCount: result.data.length,
        lastAgentSync: new Date().toISOString(),
      },
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, connData.connection.id));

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

    const ingestResult = await ingestLeadFromImport({
      brokerageId,
      phone,
      name: crmLead.name,
      email: crmLead.email,
      source: providerName,
      sourceDetail: crmLead.source,
      externalLeadId: crmLead.externalId,
      budget: crmLead.budget,
      tags: crmLead.tags ?? [],
      notes: crmLead.notes,
      propertyAddress: crmLead.propertyAddress,
      ...(isFub ? { phoneDedupScope: "global" as const } : {}),
      consentStatus: "unknown",
      consentSource: "crm",
      triggerAi: false,
    });

    const mappedStatus = crmLead.status ? mapCrmStatusToLeadStatus(crmLead.status) : undefined;
    if (mappedStatus) {
      const typedStatus = mappedStatus as "new" | "contacted" | "qualified" | "assigned" | "needs_action" | "human_review" | "converted" | "dead" | "appointment" | "closed" | "handed_off" | "lost" | "qualifying" | "do_not_contact" | "committed";
      await updateLead(ingestResult.leadId, { status: typedStatus });
    }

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
  opts?: { maxLeads?: number; pageSize?: number }
): Promise<SyncLeadsResult> {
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
  let offset = 0;

  while (result.totalFetched < maxLeads) {
    const remaining = maxLeads - result.totalFetched;
    const limit = Math.min(pageSize, remaining);

    const page = await provider.fetchLeads(connData.apiKey, { limit, offset });
    if (!page.success || !page.data) {
      result.error = page.error ?? "Failed to fetch leads from provider";
      break;
    }

    const fetched = page.data.leads;
    if (fetched.length === 0) break;

    const isFub = providerName === "followupboss";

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

        const ingestResult = await ingestLeadFromImport({
          brokerageId,
          phone,
          name: crmLead.name,
          email: crmLead.email,
          source: providerName,
          sourceDetail: crmLead.source,
          externalLeadId: crmLead.externalId,
          budget: crmLead.budget,
          tags: crmLead.tags ?? [],
          notes: crmLead.notes,
          propertyAddress: crmLead.propertyAddress,
          ...(isFub ? { phoneDedupScope: "global" as const } : {}),
          consentStatus: "unknown",
          consentSource: "crm",
          triggerAi: false,
        });

        const mappedStatus = crmLead.status ? mapCrmStatusToLeadStatus(crmLead.status) : undefined;
        if (mappedStatus) {
          const typedStatus = mappedStatus as "new" | "contacted" | "qualified" | "assigned" | "needs_action" | "human_review" | "converted" | "dead" | "appointment" | "closed" | "handed_off" | "lost" | "qualifying" | "do_not_contact" | "committed";
          await updateLead(ingestResult.leadId, { status: typedStatus });
        }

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

    if (fetched.length < limit) break;
    offset += limit;
  }

  await db
    .update(crmConnections)
    .set({
      lastSyncAt: new Date(),
      lastError: result.error ?? null,
      config: {
        ...(connData.connection.config as Record<string, unknown> ?? {}),
        lastLeadSync: new Date().toISOString(),
        lastLeadSyncImported: result.imported,
        lastLeadSyncSkipped: result.skipped,
      },
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, connData.connection.id));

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
    return { ...empty, apiKeyValid: false, error: validation.error ?? "API key validation failed" };
  }

  const agentCount = validation.data?.agentCount ?? 0;
  const size = Math.min(Math.max(sampleSize, 1), 50);

  const page = await provider.fetchLeads(connData.apiKey, { limit: size, offset: 0 });
  if (!page.success || !page.data) {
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
      config: {
        ...(connData.connection.config as Record<string, unknown> ?? {}),
        agentCount: agentsResult.data.length,
        lastRosterSync: new Date().toISOString(),
      },
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, connData.connection.id));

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
    apiKey = decrypt(connection.accessTokenEnc);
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
      .where(and(eq(leads.id, lead.leadId), isNull(leads.externalLeadId)));
  }

  return { pushed: true, provider: connection.provider, externalLeadId };
}
