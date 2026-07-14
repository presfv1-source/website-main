import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { crmConnections, leads, brokerages } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import { updateLead } from "@/lib/db/queries";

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

  const name = [person.firstName, person.lastName].filter(Boolean).join(" ").trim() ||
               (typeof person.name === "string" ? person.name.trim() : undefined);

  const fubSource = typeof person.source === "string" ? person.source : undefined;
  const fubId = person.id ?? person.personId ?? person.contactId;
  const externalLeadId = fubId ? String(fubId) : undefined;

  const tags = Array.isArray(person.tags)
    ? person.tags.map((t: unknown) => typeof t === "string" ? t : (t as Record<string, unknown>)?.name).filter(Boolean) as string[]
    : undefined;

  const notes = typeof person.notes === "string" ? person.notes : undefined;

  const propertyAddress =
    typeof person.streetAddress === "string" ? person.streetAddress :
    typeof person.address === "string" ? person.address : undefined;

  const priceStr = person.price ?? person.budget ?? person.priceRange;
  const budget = typeof priceStr === "string" ? priceStr :
                 typeof priceStr === "number" ? `$${priceStr.toLocaleString()}` : undefined;

  const stage = typeof person.stage === "string" ? person.stage : undefined;

  return { person, phones, emails, name, fubSource, externalLeadId, tags, notes, propertyAddress, budget, stage };
}

function mapFubStageToStatus(stage: string): string | undefined {
  const map: Record<string, string> = {
    "New": "new",
    "Contacted": "contacted",
    "Qualified": "qualified",
    "Prospect": "assigned",
    "Active Client": "converted",
    "Past Client": "closed",
    "Trash": "dead",
  };
  return map[stage];
}

async function verifyWebhookSecret(request: NextRequest, brokerageId: string): Promise<boolean> {
  const [brokerage] = await db
    .select({ webhookSecret: brokerages.webhookSecret })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  const storedSecret = brokerage?.webhookSecret;
  if (!storedSecret) {
    console.warn("[fub/webhook] Missing stored webhook secret for brokerage:", brokerageId);
    return false;
  }

  const providedSecret =
    request.headers.get("x-webhook-secret") ??
    request.headers.get("x-fub-signature") ??
    request.nextUrl.searchParams.get("secret");

  return providedSecret === storedSecret;
}

export async function POST(request: NextRequest) {
  const brokerageId = request.nextUrl.searchParams.get("brokerageId");

  if (!brokerageId) {
    return NextResponse.json({ error: "Missing brokerageId" }, { status: 400 });
  }

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(brokerageId)) {
    return NextResponse.json({ error: "Invalid brokerageId format" }, { status: 400 });
  }

  const [connection] = await db
    .select()
    .from(crmConnections)
    .where(and(eq(crmConnections.brokerageId, brokerageId), eq(crmConnections.provider, "followupboss")))
    .limit(1);

  if (!connection || connection.status !== "connected") {
    return NextResponse.json({ error: "No active Follow Up Boss connection" }, { status: 404 });
  }

  if (!(await verifyWebhookSecret(request, brokerageId))) {
    console.warn("[fub/webhook] Invalid webhook secret for brokerage:", brokerageId);
    return NextResponse.json({ error: "Invalid webhook secret" }, { status: 401 });
  }

  const config = (connection.config ?? {}) as Record<string, unknown>;
  if (config.enabled === false) {
    return NextResponse.json({ ok: true, skipped: "integration_disabled" });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const event = (body.event as string) ?? "";
    console.info("[fub/webhook] event=%s brokerageId=%s", event || "<unknown>", brokerageId);
    const { phones, emails, name, fubSource, externalLeadId, tags, notes, propertyAddress, budget, stage } = extractPerson(body);

    if (event === "usersCreated" || event === "usersUpdated") {
      try {
        const { syncAgentRoster } = await import("@/lib/integrations/crm-sync");
        await syncAgentRoster(brokerageId, "followupboss");
      } catch (e) {
        console.warn("[fub/webhook] Agent roster sync failed:", e);
      }
      await db
        .update(crmConnections)
        .set({ lastSyncAt: new Date(), lastError: null, updatedAt: new Date() })
        .where(eq(crmConnections.id, connection.id));
      return NextResponse.json({ ok: true, action: "agent_roster_synced" });
    }

    if (event === "peopleUpdated" && externalLeadId) {
      const [existingLead] = await db
        .select()
        .from(leads)
        .where(and(eq(leads.brokerageId, brokerageId), eq(leads.externalLeadId, externalLeadId)))
        .limit(1);

      if (existingLead) {
        const crmUpdatedAt = body.updatedAt
          ? new Date(body.updatedAt as string)
          : (body.person as Record<string, unknown>)?.updatedAt
            ? new Date((body.person as Record<string, unknown>).updatedAt as string)
            : new Date();
        const localUpdatedAt = existingLead.updatedAt ? new Date(existingLead.updatedAt) : new Date(0);

        if (crmUpdatedAt < localUpdatedAt) {
          await db
            .update(crmConnections)
            .set({ lastSyncAt: new Date(), lastError: null, updatedAt: new Date() })
            .where(eq(crmConnections.id, connection.id));
          return NextResponse.json({ ok: true, leadId: existingLead.id, action: "skipped_stale" });
        }

        await ingestLeadFromImport({
          brokerageId,
          phone: existingLead.phone,
          name: name ?? undefined,
          email: emails[0] ?? undefined,
          source: "followupboss",
          externalLeadId,
          tags: tags ?? undefined,
          notes,
          targetLeadId: existingLead.id,
          allowOverwrite: false,
          triggerAi: false,
        });

        if (stage) {
          const mappedStatus = mapFubStageToStatus(stage);
          if (mappedStatus) {
            const typedStatus = mappedStatus as "new" | "contacted" | "qualified" | "assigned" | "needs_action" | "human_review" | "converted" | "dead" | "appointment" | "closed" | "handed_off" | "lost" | "qualifying" | "do_not_contact" | "committed";
            await updateLead(existingLead.id, { status: typedStatus });
          }
        }

        await db
          .update(crmConnections)
          .set({ lastSyncAt: new Date(), lastError: null, updatedAt: new Date() })
          .where(eq(crmConnections.id, connection.id));

        return NextResponse.json({ ok: true, leadId: existingLead.id, action: "updated" });
      }
    }

    const phone = normalizePhone(phones[0]);
    if (!phone) {
      console.warn("[fub/webhook] No phone in payload:", JSON.stringify(body).slice(0, 200));
      return NextResponse.json({ ok: true, skipped: "no_phone" });
    }

    const result = await ingestLeadFromImport({
      brokerageId,
      phone,
      name: name || undefined,
      email: emails[0],
      source: "followupboss",
      sourceDetail: fubSource,
      externalLeadId,
      notes,
      propertyAddress,
      budget,
      tags,
      consentStatus: "unknown",
      consentSource: "crm",
      consentSourceUrl: typeof body.url === "string" ? body.url : "fub:webhook",
      consentTextVersion: "fub-import-v1",
      consentCapturedBy: "webhook:followupboss",
      triggerAi: false,
    });

    await db
      .update(crmConnections)
      .set({ lastSyncAt: new Date(), lastError: null, updatedAt: new Date() })
      .where(eq(crmConnections.id, connection.id));

    return NextResponse.json({ ok: true, leadId: result.leadId, created: result.created });
  } catch (e) {
    console.error("[fub/webhook] Error processing:", e);

    await db
      .update(crmConnections)
      .set({ lastError: e instanceof Error ? e.message : String(e), updatedAt: new Date() })
      .where(eq(crmConnections.id, connection.id));

    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
