import * as Sentry from "@sentry/nextjs";
import { asc, and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { brokerages, crmConnections, leads, messages } from "@/lib/db/schema";
import { decrypt } from "@/lib/encryption";
import { getCrmProvider, type CrmProvider, type CrmSyncResult } from "./crm-provider";
import {
  enqueueAndRunCrmWritebackJob,
  type CrmWritebackPayload,
} from "./crm-writeback-queue";
import "@/lib/integrations/crm-sync";

type WritebackResult =
  | { attempted: false; skipped: string }
  | { attempted: true; success: boolean; error?: string };

type WritebackSeed = {
  lead: typeof leads.$inferSelect;
  brokerageId: string;
};

type WritebackContext = WritebackSeed & {
  connectionId: string;
  provider: CrmProvider;
  apiKey: string;
  externalLeadId: string;
};

/**
 * Resolve eligibility without decrypting credentials or calling the provider.
 * This lets us persist the durable job before the first failure-prone action.
 */
async function getWritebackSeed(leadId: string): Promise<WritebackSeed | null> {
  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!lead?.externalLeadId) return null;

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

  return { lead, brokerageId: lead.brokerageId };
}

/** Re-resolve credentials for every attempt so reconnects/rotations recover queued jobs. */
async function getWritebackContext(leadId: string): Promise<WritebackContext | null> {
  const seed = await getWritebackSeed(leadId);
  if (!seed || !seed.lead.externalLeadId) return null;

  const [connection] = await db
    .select()
    .from(crmConnections)
    .where(and(eq(crmConnections.brokerageId, seed.brokerageId), eq(crmConnections.status, "connected")))
    .limit(1);
  if (!connection?.accessTokenEnc) return null;

  const provider = getCrmProvider(connection.provider);
  if (!provider) return null;

  return {
    ...seed,
    connectionId: connection.id,
    provider,
    apiKey: decrypt(connection.accessTokenEnc),
    externalLeadId: seed.lead.externalLeadId,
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
}

async function markConnectionFailure(brokerageId: string, connectionId: string | null, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  await db
    .update(crmConnections)
    .set({ lastError: message.slice(0, 2000), updatedAt: new Date() })
    .where(
      connectionId
        ? eq(crmConnections.id, connectionId)
        : and(eq(crmConnections.brokerageId, brokerageId), eq(crmConnections.status, "connected")),
    );
}

/** Called only by the durable queue runner. Throws so backoff/dead-letter state is persisted. */
export async function executeCrmWritebackPayload(payload: CrmWritebackPayload): Promise<void> {
  let connectionId: string | null = null;
  try {
    const ctx = await getWritebackContext(payload.leadId);
    if (!ctx) throw new Error("CRM write-back connection is no longer available");
    connectionId = ctx.connectionId;

    if (payload.operation.kind === "note") {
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
    await markConnectionFailure(payload.brokerageId, connectionId, err).catch((healthErr) =>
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
      version: 1,
      leadId,
      brokerageId: seed.brokerageId,
      label: "qualification_summary",
      sourceVersion: sourceVersion(seed.lead),
      operation: { kind: "note", note },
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
      version: 1,
      leadId,
      brokerageId: seed.brokerageId,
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
      version: 1,
      leadId,
      brokerageId: seed.brokerageId,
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
      version: 1,
      leadId,
      brokerageId: seed.brokerageId,
      label: "status_transition",
      sourceVersion: sourceVersion(seed.lead),
      operation: { kind: "status", stage },
    });
  });
}
