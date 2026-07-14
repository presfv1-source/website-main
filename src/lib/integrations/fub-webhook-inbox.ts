import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { crmAgentMappings, crmConnections, leads } from "@/lib/db/schema";
import { updateLead } from "@/lib/db/queries";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import {
  extractFubAssignedAgentExternalId,
  isStaleFubUpdate,
  mapFubStageToLeadStatus,
  shouldApplyFubStatus,
  validFubModifiedAt,
} from "@/lib/integrations/fub-mapping";
import { mergeCrmConnectionConfig } from "@/lib/integrations/crm-connection-health";
import { describeFubHttpFailure, redactFubError } from "@/lib/integrations/fub-errors";
import { resolveFubCredential } from "@/lib/integrations/fub-credentials";
import { fubFetch } from "@/lib/integrations/providers/followupboss";
import { fubPeopleResourcePaths } from "@/lib/integrations/fub-webhook-contract";

export type FubWebhookInboxPayload = {
  version: 1;
  brokerageId: string;
  event: "peopleCreated" | "peopleUpdated";
  notification: Record<string, unknown>;
  receivedAt: string;
};

function normalizePhone(raw: string | undefined | null): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.length > 10) return `+${digits}`;
  return raw.trim();
}

function extractPerson(body: Record<string, unknown>) {
  const person = (body.person ?? body.data ?? body) as Record<string, unknown>;

  const phones: string[] = [];
  if (typeof person.phone === "string" && person.phone.trim()) phones.push(person.phone);
  if (Array.isArray(person.phones)) {
    for (const p of person.phones) {
      const val = typeof p === "string" ? p : (p as Record<string, unknown>)?.value;
      if (typeof val === "string" && val.trim()) phones.push(val);
    }
  }

  const emails: string[] = [];
  if (typeof person.email === "string" && person.email.trim()) emails.push(person.email);
  if (Array.isArray(person.emails)) {
    for (const e of person.emails) {
      const val = typeof e === "string" ? e : (e as Record<string, unknown>)?.value;
      if (typeof val === "string" && val.trim()) emails.push(val);
    }
  }

  const name = [person.firstName, person.lastName].filter(Boolean).join(" ").trim()
    || (typeof person.name === "string" ? person.name.trim() : undefined);
  const fubSource = typeof person.source === "string" ? person.source : undefined;
  const fubId = person.id ?? person.personId ?? person.contactId;
  const externalLeadId = fubId ? String(fubId) : undefined;
  const tags = Array.isArray(person.tags)
    ? person.tags
      .map((tag: unknown) => typeof tag === "string" ? tag : (tag as Record<string, unknown>)?.name)
      .filter(Boolean) as string[]
    : undefined;
  const notes = typeof person.notes === "string" ? person.notes : undefined;
  const propertyAddress = typeof person.streetAddress === "string"
    ? person.streetAddress
    : typeof person.address === "string" ? person.address : undefined;
  const price = person.price ?? person.budget ?? person.priceRange;
  const budget = typeof price === "string"
    ? price
    : typeof price === "number" ? `$${price.toLocaleString()}` : undefined;
  const stage = typeof person.stage === "string" ? person.stage : undefined;
  const assignedAgentExternalId = extractFubAssignedAgentExternalId(person);

  return {
    person,
    phones,
    emails,
    name,
    fubSource,
    externalLeadId,
    tags,
    notes,
    propertyAddress,
    budget,
    stage,
    assignedAgentExternalId,
  };
}

async function resolveAssignedAgentHint(brokerageId: string, externalAgentId: string | undefined) {
  if (!externalAgentId) return undefined;
  const [mapping] = await db
    .select({ userId: crmAgentMappings.userId })
    .from(crmAgentMappings)
    .where(
      and(
        eq(crmAgentMappings.brokerageId, brokerageId),
        eq(crmAgentMappings.provider, "followupboss"),
        eq(crmAgentMappings.externalAgentId, externalAgentId),
        eq(crmAgentMappings.isActive, true),
      ),
    )
    .limit(1);
  return mapping?.userId;
}

async function resolveWebhookPeople(
  body: Record<string, unknown>,
  connection: typeof crmConnections.$inferSelect,
): Promise<Record<string, unknown>[]> {
  if (body.person && typeof body.person === "object") {
    return [body.person as Record<string, unknown>];
  }
  if (body.data && typeof body.data === "object" && (body.data as Record<string, unknown>).id != null) {
    return [body.data as Record<string, unknown>];
  }
  if (body.id != null || body.personId != null || body.contactId != null) return [body];

  const paths = fubPeopleResourcePaths(body);
  if (paths.length === 0) throw new Error("Follow Up Boss webhook did not identify a valid people resource");
  const credential = await resolveFubCredential(connection);
  const people: Record<string, unknown>[] = [];
  for (const path of paths) {
    const response = await fubFetch(credential.credential, path);
    if (!response.ok) {
      throw new Error(describeFubHttpFailure("Webhook resource fetch", response.status, response.headers.get("retry-after")));
    }
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    const page = Array.isArray(data.people) ? data.people : [];
    people.push(...page.filter(
      (person): person is Record<string, unknown> => !!person && typeof person === "object",
    ));
  }
  return people;
}

async function processWebhookPerson(input: {
  brokerageId: string;
  event: "peopleCreated" | "peopleUpdated";
  notification: Record<string, unknown>;
  personRecord: Record<string, unknown>;
}) {
  const { brokerageId, event, notification, personRecord } = input;
  const {
    person,
    phones,
    emails,
    name,
    fubSource,
    externalLeadId,
    tags,
    notes,
    propertyAddress,
    budget,
    stage,
    assignedAgentExternalId,
  } = extractPerson({ person: personRecord });
  const sourceUpdatedAt = validFubModifiedAt(
    person.updatedAt ?? person.updated ?? notification.updatedAt ?? notification.updated ?? notification.eventCreated,
  );
  const assignedAgentHint = await resolveAssignedAgentHint(brokerageId, assignedAgentExternalId);

  if (!externalLeadId) return { action: "skipped_missing_external_id" };

  if (event === "peopleUpdated") {
    const [existingLead] = await db
      .select()
      .from(leads)
      .where(and(eq(leads.brokerageId, brokerageId), eq(leads.externalLeadId, externalLeadId)))
      .limit(1);

    if (existingLead) {
      const existingMetadata = (existingLead.metadata ?? {}) as Record<string, unknown>;
      if (isStaleFubUpdate(existingMetadata.source_updated_at, sourceUpdatedAt)) {
        return { action: "skipped_stale", leadId: existingLead.id };
      }

      await ingestLeadFromImport({
        brokerageId,
        phone: existingLead.phone,
        name: name ?? undefined,
        email: emails[0] ?? undefined,
        source: "followupboss",
        externalLeadId,
        sourceUpdatedAt,
        tags: tags ?? undefined,
        notes,
        targetLeadId: existingLead.id,
        allowOverwrite: false,
        triggerAi: false,
        assignedAgentHint,
      });

      if (assignedAgentHint && existingLead.assignedAgentId !== assignedAgentHint) {
        await updateLead(existingLead.id, { assignedAgentId: assignedAgentHint });
      }

      if (stage) {
        const mappedStatus = mapFubStageToLeadStatus(stage);
        if (mappedStatus && shouldApplyFubStatus(existingLead.status, mappedStatus)) {
          await updateLead(existingLead.id, { status: mappedStatus as typeof leads.$inferSelect.status });
        }
      }
      return { action: "updated", leadId: existingLead.id };
    }
  }

  const phone = normalizePhone(phones[0]);
  if (!phone) return { action: "skipped_no_phone" };

  const result = await ingestLeadFromImport({
    brokerageId,
    phone,
    name: name || undefined,
    email: emails[0],
    source: "followupboss",
    sourceDetail: fubSource,
    externalLeadId,
    sourceUpdatedAt,
    notes,
    propertyAddress,
    budget,
    tags,
    consentStatus: "unknown",
    consentSource: "crm",
    consentSourceUrl: typeof notification.uri === "string" ? notification.uri : "fub:webhook",
    consentTextVersion: "fub-import-v1",
    consentCapturedBy: "webhook:followupboss",
    triggerAi: false,
    assignedAgentHint,
  });

  if (assignedAgentHint) {
    const [currentAssignment] = await db
      .select({ assignedAgentId: leads.assignedAgentId })
      .from(leads)
      .where(and(eq(leads.id, result.leadId), eq(leads.brokerageId, brokerageId)))
      .limit(1);
    if (currentAssignment && currentAssignment.assignedAgentId !== assignedAgentHint) {
      await updateLead(result.leadId, { assignedAgentId: assignedAgentHint });
    }
  }

  if (stage) {
    const mappedStatus = mapFubStageToLeadStatus(stage);
    if (mappedStatus) {
      const [current] = await db
        .select({ status: leads.status })
        .from(leads)
        .where(and(eq(leads.id, result.leadId), eq(leads.brokerageId, brokerageId)))
        .limit(1);
      if (current && shouldApplyFubStatus(current.status, mappedStatus)) {
        await updateLead(result.leadId, { status: mappedStatus as typeof leads.$inferSelect.status });
      }
    }
  }

  return { action: result.created ? "created" : "deduplicated", leadId: result.leadId };
}

/**
 * Background-only FUB processor. The HTTP webhook never calls this function;
 * it only persists an authenticated notification in inbound_jobs. Provider
 * reads and lead mutations therefore inherit the canonical retry/recovery
 * state machine instead of extending the provider's request lifetime.
 */
export async function processFubWebhookInboxPayload(payload: FubWebhookInboxPayload): Promise<{
  brokerageId: string;
  processed: number;
  results: Array<{ action: string; leadId?: string }>;
}> {
  const [connection] = await db
    .select()
    .from(crmConnections)
    .where(
      and(
        eq(crmConnections.brokerageId, payload.brokerageId),
        eq(crmConnections.provider, "followupboss"),
      ),
    )
    .limit(1);

  if (!connection || connection.status !== "connected") {
    throw new Error("No active Follow Up Boss connection");
  }
  const config = (connection.config ?? {}) as Record<string, unknown>;
  if (config.enabled === false) {
    return { brokerageId: payload.brokerageId, processed: 0, results: [{ action: "skipped_integration_disabled" }] };
  }

  try {
    const people = await resolveWebhookPeople(payload.notification, connection);
    if (people.length === 0) throw new Error("Follow Up Boss webhook resource returned no people");

    const results = [];
    for (const personRecord of people) {
      results.push(await processWebhookPerson({
        brokerageId: payload.brokerageId,
        event: payload.event,
        notification: payload.notification,
        personRecord,
      }));
    }

    await db
      .update(crmConnections)
      .set({ lastSyncAt: new Date(), lastError: null, updatedAt: new Date() })
      .where(eq(crmConnections.id, connection.id));
    await mergeCrmConnectionConfig(connection.id, {
      lastInboundAt: payload.receivedAt,
      lastInboundEvent: payload.event,
      lastInboundSkipReason: results.every((result) => result.action.startsWith("skipped_"))
        ? results.map((result) => result.action).join(",")
        : null,
    });

    return { brokerageId: payload.brokerageId, processed: results.length, results };
  } catch (error) {
    const safeError = redactFubError(error);
    await db
      .update(crmConnections)
      .set({ lastError: safeError, updatedAt: new Date() })
      .where(eq(crmConnections.id, connection.id));
    throw new Error(safeError);
  }
}
