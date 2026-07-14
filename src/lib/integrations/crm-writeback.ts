import * as Sentry from "@sentry/nextjs";
import { asc, and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { brokerages, crmConnections, leads, messages } from "@/lib/db/schema";
import { decrypt } from "@/lib/encryption";
import { getCrmProvider, type CrmProvider, type CrmSyncResult } from "./crm-provider";
import {
  enqueueAndRunCrmWritebackJob,
  type CrmWritebackPayload,
} from "./crm-writeback-queue";
import "@/lib/integrations/crm-sync";
import { resolveFubCredential } from "./fub-credentials";
import { mergeCrmConnectionConfig } from "./crm-connection-health";
import { redactFubError } from "./fub-errors";
import {
  crmWritebackAffinityMismatch,
  type CrmWritebackAffinity,
} from "./crm-writeback-affinity";

type WritebackResult =
  | { attempted: false; skipped: string }
  | { attempted: true; success: boolean; error?: string };

type WritebackSeed = {
  lead: typeof leads.$inferSelect;
  brokerageId: string;
} & CrmWritebackAffinity;

type WritebackContext = {
  lead: typeof leads.$inferSelect;
  brokerageId: string;
  connectionId: string;
  accountId: string | null;
  provider: CrmProvider;
  apiKey: string;
  externalLeadId: string;
};

/**
 * Resolve eligibility without decrypting credentials or calling the provider.
 * This lets us persist the durable job before the first failure-prone action.
 */
async function getWritebackSeed(
  leadId: string,
  requireExternalLeadId = true,
  expectedBrokerageId?: string,
): Promise<WritebackSeed | null> {
  const [lead] = await db
    .select()
    .from(leads)
    .where(
      expectedBrokerageId
        ? and(eq(leads.id, leadId), eq(leads.brokerageId, expectedBrokerageId))
        : eq(leads.id, leadId),
    )
    .limit(1);
  if (!lead || (requireExternalLeadId && !lead.externalLeadId)) return null;

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, lead.brokerageId)).limit(1);
  if (!brokerage || brokerage.crmAutoWriteback === false) return null;

  const [connection] = await db
    .select()
    .from(crmConnections)
    .where(and(eq(crmConnections.brokerageId, lead.brokerageId), eq(crmConnections.status, "connected")))
    .limit(1);
  if (!connection?.accessTokenEnc) return null;

  const config = (connection.config ?? {}) as Record<string, unknown>;
  if (config.enabled === false || !getCrmProvider(connection.provider)) return null;
  const accountId = connection.externalAccountId
    ?? (typeof config.fubAccountId === "string" ? config.fubAccountId : null);
  if (connection.provider === "followupboss" && !accountId) return null;
  const metadata = (lead.metadata ?? {}) as Record<string, unknown>;
  const recordedProvider = typeof metadata.crm_external_provider === "string"
    ? metadata.crm_external_provider
    : lead.source && getCrmProvider(lead.source)
      ? lead.source
      : null;
  if (recordedProvider && recordedProvider !== connection.provider) return null;

  return {
    lead,
    brokerageId: lead.brokerageId,
    connectionId: connection.id,
    provider: connection.provider,
    accountId,
  };
}

/** Re-resolve credentials for every attempt so reconnects/rotations recover queued jobs. */
async function getWritebackContext(
  payload: CrmWritebackPayload,
): Promise<WritebackContext | null> {
  if (payload.version !== 2 || !payload.connectionId || !payload.provider) {
    throw new Error("CRM write-back job is missing durable provider affinity");
  }
  const requireExternalLeadId = payload.operation.kind !== "lead";
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, payload.leadId), eq(leads.brokerageId, payload.brokerageId)))
    .limit(1);
  if (!lead || (requireExternalLeadId && !lead.externalLeadId)) return null;

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, lead.brokerageId)).limit(1);
  if (!brokerage || brokerage.crmAutoWriteback === false) return null;

  const [connection] = await db
    .select()
    .from(crmConnections)
    .where(eq(crmConnections.id, payload.connectionId))
    .limit(1);
  if (!connection?.accessTokenEnc) return null;

  const config = (connection.config ?? {}) as Record<string, unknown>;
  if (config.enabled === false) return null;
  const currentAccountId = connection.externalAccountId
    ?? (typeof config.fubAccountId === "string" ? config.fubAccountId : null);
  const mismatch = crmWritebackAffinityMismatch(
    payload.brokerageId,
    {
      connectionId: payload.connectionId,
      provider: payload.provider,
      accountId: payload.accountId,
    },
    {
      connectionId: connection.id,
      brokerageId: connection.brokerageId,
      provider: connection.provider,
      accountId: currentAccountId,
      status: connection.status,
    },
  );
  if (mismatch) throw new Error(`CRM write-back destination changed (${mismatch}); refusing retry`);

  const provider = getCrmProvider(connection.provider);
  if (!provider) return null;

  const metadata = (lead.metadata ?? {}) as Record<string, unknown>;
  const recordedProvider = typeof metadata.crm_external_provider === "string"
    ? metadata.crm_external_provider
    : lead.source && getCrmProvider(lead.source)
      ? lead.source
      : null;
  if (recordedProvider && recordedProvider !== connection.provider) {
    throw new Error("CRM write-back lead provider changed; refusing retry");
  }

  const credential = connection.provider === "followupboss"
    ? (await resolveFubCredential(connection)).credential
    : decrypt(connection.accessTokenEnc);

  return {
    lead,
    brokerageId: lead.brokerageId,
    connectionId: connection.id,
    accountId: currentAccountId,
    provider,
    apiKey: credential,
    externalLeadId: lead.externalLeadId ?? "",
  };
}

async function safeWrite(label: string, leadId: string, fn: () => Promise<WritebackResult>): Promise<WritebackResult> {
  try {
    return await fn();
  } catch (err) {
    console.warn(`[crm-writeback] ${label} failed for lead=${leadId}:`, err instanceof Error ? err.message : err);
    Sentry.captureException(err instanceof Error ? err : new Error(String(err)), {
      tags: { area: "crm-writeback", label },
      extra: { leadId },
    });
    return { attempted: true, success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function leadFacts(lead: typeof leads.$inferSelect): string[] {
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  return [
    lead.name ? `Name: ${lead.name}` : null,
    lead.phone ? `Phone: ${lead.phone}` : null,
    lead.email ? `Email: ${lead.email}` : null,
    lead.source ? `Source: ${lead.source}` : null,
    meta.intent ? `Intent: ${meta.intent}` : null,
    lead.propertyInterest ? `Area: ${lead.propertyInterest}` : null,
    lead.budget ? `Budget: ${lead.budget}` : null,
    lead.timeline ? `Timeline: ${lead.timeline}` : null,
    lead.aiSummary ? `AI summary: ${lead.aiSummary}` : null,
  ].filter(Boolean) as string[];
}

function sourceVersion(lead: typeof leads.$inferSelect): string {
  const value = lead.updatedAt;
  return value instanceof Date ? value.toISOString() : String(value ?? "unknown");
}

async function persistAndAttempt(seed: WritebackSeed, payload: CrmWritebackPayload): Promise<WritebackResult> {
  const result = await enqueueAndRunCrmWritebackJob(payload);
  if (!result.success && result.queued) {
    console.warn(
      `[crm-writeback] ${payload.label} queued for retry lead=${seed.lead.id} job=${result.jobId}: ${result.error ?? "provider failure"}`,
    );
  }
  return result;
}

function requireProviderSuccess(result: CrmSyncResult<void>, action: string): void {
  if (!result.success) throw new Error(result.error || `${action} failed`);
}

async function markConnectionSuccess(connectionId: string) {
  await db
    .update(crmConnections)
    .set({ lastSyncAt: new Date(), lastError: null, updatedAt: new Date() })
    .where(eq(crmConnections.id, connectionId));
  await mergeCrmConnectionConfig(connectionId, {
    lastWritebackAt: new Date().toISOString(),
    lastWritebackErrorAt: null,
  });
}

async function markConnectionFailure(connectionId: string | null, err: unknown) {
  if (!connectionId) return;
  const message = redactFubError(err);
  await db
    .update(crmConnections)
    .set({ lastError: message.slice(0, 2000), updatedAt: new Date() })
    .where(eq(crmConnections.id, connectionId));
  await mergeCrmConnectionConfig(connectionId, {
    lastWritebackErrorAt: new Date().toISOString(),
  });
}

function durableDestination(seed: WritebackSeed): CrmWritebackAffinity {
  return {
    connectionId: seed.connectionId,
    provider: seed.provider,
    accountId: seed.accountId,
  };
}

/** Called only by the durable queue runner. Throws so backoff/dead-letter state is persisted. */
export async function executeCrmWritebackPayload(payload: CrmWritebackPayload): Promise<void> {
  let connectionId: string | null = null;
  try {
    const ctx = await getWritebackContext(payload);
    if (!ctx) throw new Error("CRM write-back connection is no longer available");
    connectionId = ctx.connectionId;

    if (payload.operation.kind === "lead") {
      let externalLeadId = ctx.lead.externalLeadId;
      if (!externalLeadId) {
        const result = await ctx.provider.pushLead(ctx.apiKey, payload.operation.data);
        if (!result.success) throw new Error(result.error || "CRM lead write-back failed");
        const providerExternalLeadId = result.data?.externalId?.trim();
        if (!providerExternalLeadId) throw new Error("CRM lead write-back returned no external lead id");
        externalLeadId = providerExternalLeadId;
        const updated = await db
          .update(leads)
          .set({
            externalLeadId,
            metadata: {
              ...((ctx.lead.metadata ?? {}) as Record<string, unknown>),
              crm_external_provider: ctx.provider.name,
            },
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(leads.id, payload.leadId),
              eq(leads.brokerageId, payload.brokerageId),
              isNull(leads.externalLeadId),
            ),
          )
          .returning({ externalLeadId: leads.externalLeadId });
        if (!updated[0]?.externalLeadId) {
          const [fresh] = await db
            .select({ externalLeadId: leads.externalLeadId })
            .from(leads)
            .where(and(eq(leads.id, payload.leadId), eq(leads.brokerageId, payload.brokerageId)))
            .limit(1);
          if (!fresh?.externalLeadId) throw new Error("CRM lead id could not be attached to the LeadHandler lead");
        }
      }
      await markConnectionSuccess(ctx.connectionId);
      // Follow-up jobs have their own deterministic keys and durable retries.
      await writeQualificationSummary(payload.leadId);
      await writeStatusTransition(payload.leadId, payload.operation.targetStage);
      return;
    } else if (payload.operation.kind === "note") {
      const result = await ctx.provider.pushNote(ctx.apiKey, {
        externalLeadId: ctx.externalLeadId,
        note: payload.operation.note,
      });
      requireProviderSuccess(result, "CRM note write-back");
    } else if (payload.operation.kind === "status") {
      const result = await ctx.provider.pushStatus(ctx.apiKey, {
        externalLeadId: ctx.externalLeadId,
        status: payload.operation.stage,
      });
      requireProviderSuccess(result, "CRM status write-back");
    } else if (ctx.provider.pushAppointment) {
      const result = await ctx.provider.pushAppointment(ctx.apiKey, {
        externalLeadId: ctx.externalLeadId,
        startIso: payload.operation.startIso,
        endIso: payload.operation.endIso,
        description: payload.operation.description,
      });
      if (!result.success) {
        const fallback = await ctx.provider.pushNote(ctx.apiKey, {
          externalLeadId: ctx.externalLeadId,
          note: `Appointment booked: ${payload.operation.startIso} - ${payload.operation.endIso}\n${payload.operation.description}`,
        });
        requireProviderSuccess(
          fallback,
          `CRM appointment write-back (${result.error ?? "appointment endpoint failed"}; note fallback also failed)`,
        );
      }
    } else {
      const fallback = await ctx.provider.pushNote(ctx.apiKey, {
        externalLeadId: ctx.externalLeadId,
        note: `Appointment booked: ${payload.operation.startIso} - ${payload.operation.endIso}\n${payload.operation.description}`,
      });
      requireProviderSuccess(fallback, "CRM appointment note write-back");
    }

    await markConnectionSuccess(ctx.connectionId);
  } catch (err) {
    await markConnectionFailure(connectionId, err).catch((healthErr) =>
      console.warn(
        `[crm-writeback] Failed to persist connection error for brokerage=${payload.brokerageId}:`,
        healthErr instanceof Error ? healthErr.message : healthErr,
      ),
    );
    throw err;
  }
}

export async function writeQualificationSummary(leadId: string): Promise<WritebackResult> {
  return safeWrite("qualification_summary", leadId, async () => {
    const seed = await getWritebackSeed(leadId);
    if (!seed) return { attempted: false, skipped: "not_available" };
    const note = ["LeadHandler qualification summary", "", ...leadFacts(seed.lead)].join("\n");
    return persistAndAttempt(seed, {
      version: 2,
      leadId,
      brokerageId: seed.brokerageId,
      ...durableDestination(seed),
      label: "qualification_summary",
      sourceVersion: sourceVersion(seed.lead),
      operation: { kind: "note", note },
    });
  });
}

export async function writeManualNote(leadId: string, note: string): Promise<WritebackResult> {
  return safeWrite("manual_note", leadId, async () => {
    const seed = await getWritebackSeed(leadId);
    if (!seed) return { attempted: false, skipped: "not_available" };
    return persistAndAttempt(seed, {
      version: 2,
      leadId,
      brokerageId: seed.brokerageId,
      ...durableDestination(seed),
      label: "manual_note",
      sourceVersion: `${sourceVersion(seed.lead)}:${note}`,
      operation: { kind: "note", note },
    });
  });
}

export async function writeLeadToCrm(leadId: string, targetStage: string): Promise<WritebackResult> {
  return safeWrite("lead_export", leadId, async () => {
    const seed = await getWritebackSeed(leadId, false);
    if (!seed) return { attempted: false, skipped: "not_available" };
    if (seed.lead.externalLeadId) {
      await writeQualificationSummary(leadId);
      await writeStatusTransition(leadId, targetStage);
      return { attempted: true, success: true };
    }

    const nameParts = (seed.lead.name ?? "").trim().split(/\s+/);
    const metadata = (seed.lead.metadata ?? {}) as Record<string, unknown>;
    const noteLines = [
      typeof metadata.intent === "string" ? `Intent: ${metadata.intent}` : null,
      seed.lead.budget ? `Budget: ${seed.lead.budget}` : null,
      seed.lead.timeline ? `Timeline: ${seed.lead.timeline}` : null,
      seed.lead.propertyInterest ? `Area: ${seed.lead.propertyInterest}` : null,
      seed.lead.aiSummary || null,
    ].filter(Boolean) as string[];

    return persistAndAttempt(seed, {
      version: 2,
      leadId,
      brokerageId: seed.brokerageId,
      ...durableDestination(seed),
      label: "lead_export",
      sourceVersion: sourceVersion(seed.lead),
      operation: {
        kind: "lead",
        targetStage,
        data: {
          firstName: nameParts[0] || undefined,
          lastName: nameParts.length > 1 ? nameParts.slice(1).join(" ") : undefined,
          phone: seed.lead.phone ?? undefined,
          email: seed.lead.email ?? undefined,
          source: seed.lead.source ?? "LeadHandler",
          tags: ["LeadHandler", "Qualified"],
          notes: noteLines.length > 0 ? noteLines.join("\n") : undefined,
          propertyAddress: seed.lead.propertyInterest ?? undefined,
          budget: seed.lead.budget ?? undefined,
        },
      },
    });
  });
}

export async function writeTranscript(leadId: string, reason: string): Promise<WritebackResult> {
  return safeWrite("transcript", leadId, async () => {
    const seed = await getWritebackSeed(leadId);
    if (!seed) return { attempted: false, skipped: "not_available" };
    const rows = await db
      .select()
      .from(messages)
      .where(eq(messages.leadId, leadId))
      .orderBy(asc(messages.createdAt));
    const transcript = rows
      .map((message) => {
        const who = message.direction === "inbound" ? "Lead" : message.isAiGenerated ? "AI assistant" : "Team";
        return `${who}: ${message.body}`;
      })
      .join("\n");
    const note = [`LeadHandler transcript (${reason})`, "", transcript || "No messages recorded yet."].join("\n");
    return persistAndAttempt(seed, {
      version: 2,
      leadId,
      brokerageId: seed.brokerageId,
      ...durableDestination(seed),
      label: "transcript",
      sourceVersion: sourceVersion(seed.lead),
      operation: { kind: "note", note },
    });
  });
}

export async function writeAppointment(
  leadId: string,
  startIso: string,
  endIso: string,
  description: string,
): Promise<WritebackResult> {
  return safeWrite("appointment", leadId, async () => {
    const seed = await getWritebackSeed(leadId);
    if (!seed) return { attempted: false, skipped: "not_available" };
    return persistAndAttempt(seed, {
      version: 2,
      leadId,
      brokerageId: seed.brokerageId,
      ...durableDestination(seed),
      label: "appointment",
      sourceVersion: sourceVersion(seed.lead),
      operation: { kind: "appointment", startIso, endIso, description },
    });
  });
}

export async function writeStatusTransition(leadId: string, stage: string): Promise<WritebackResult> {
  return safeWrite("status_transition", leadId, async () => {
    const seed = await getWritebackSeed(leadId);
    if (!seed) return { attempted: false, skipped: "not_available" };
    return persistAndAttempt(seed, {
      version: 2,
      leadId,
      brokerageId: seed.brokerageId,
      ...durableDestination(seed),
      label: "status_transition",
      sourceVersion: sourceVersion(seed.lead),
      operation: { kind: "status", stage },
    });
  });
}
