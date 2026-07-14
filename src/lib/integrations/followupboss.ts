import { eq, and } from "drizzle-orm";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { getCrmProvider, registerCrmProvider } from "./crm-provider";
import { resolveFubCredential } from "./fub-credentials";
import { redactFubError } from "./fub-errors";
import { followUpBossProvider } from "./providers/followupboss";

registerCrmProvider(followUpBossProvider);

interface FubLeadData {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  source?: string | null;
  intent?: string | null;
  budget?: string | null;
  timeline?: string | null;
  area?: string | null;
  notes?: string | null;
}

export async function pushLeadToFub(
  brokerageId: string,
  lead: FubLeadData
): Promise<{ pushed: boolean; error?: string }> {
  const connections = await db
    .select()
    .from(crmConnections)
    .where(
      and(
        eq(crmConnections.brokerageId, brokerageId),
        eq(crmConnections.provider, "followupboss"),
        eq(crmConnections.status, "connected")
      )
    )
    .limit(1);

  if (connections.length === 0) {
    return { pushed: false, error: "No active FUB connection" };
  }

  const connection = connections[0];

  const config = (connection.config ?? {}) as Record<string, unknown>;
  if (config.enabled === false) {
    return { pushed: false, error: "FUB integration is disabled" };
  }

  if (!connection.accessTokenEnc) {
    return { pushed: false, error: "No API key stored" };
  }

  let providerCredential: string;
  try {
    providerCredential = (await resolveFubCredential(connection)).credential;
  } catch (error) {
    return { pushed: false, error: redactFubError(error) };
  }

  const nameParts = (lead.name ?? "").trim().split(/\s+/);
  const firstName = nameParts[0] || undefined;
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : undefined;

  const provider = getCrmProvider("followupboss");
  if (provider) {
    const description: string[] = [];
    if (lead.intent) description.push(`Intent: ${lead.intent}`);
    if (lead.budget) description.push(`Budget: ${lead.budget}`);
    if (lead.timeline) description.push(`Timeline: ${lead.timeline}`);
    if (lead.area) description.push(`Area: ${lead.area}`);
    if (lead.notes) description.push(`Notes: ${lead.notes}`);

    const result = await provider.pushLead(providerCredential, {
      firstName,
      lastName,
      phone: lead.phone ?? undefined,
      email: lead.email ?? undefined,
      tags: ["LeadHandler"],
      notes: description.length > 0 ? description.join("\n") : undefined,
      propertyAddress: lead.area ?? undefined,
    });

    if (result.success) {
      await db
        .update(crmConnections)
        .set({ lastSyncAt: new Date(), lastError: null, updatedAt: new Date() })
        .where(eq(crmConnections.id, connection.id));
      return { pushed: true };
    } else {
      await db
        .update(crmConnections)
        .set({ lastError: `Push failed: ${result.error}`, updatedAt: new Date() })
        .where(eq(crmConnections.id, connection.id));
      try {
        const { sendInternalAlert } = await import("../email");
        await sendInternalAlert(
          "CRM Sync Failed — Follow Up Boss",
          `Brokerage: ${brokerageId}\nError: ${result.error}`
        );
      } catch { }
      return { pushed: false, error: result.error };
    }
  }

  return { pushed: false, error: "Provider not registered" };
}

export async function pushNoteToFub(
  brokerageId: string,
  externalLeadId: string,
  note: string
): Promise<{ success: boolean; error?: string }> {
  const { pushNoteTocrm } = await import("./crm-sync");
  return pushNoteTocrm(brokerageId, "followupboss", externalLeadId, note);
}

export async function pushStatusToFub(
  brokerageId: string,
  externalLeadId: string,
  status: string
): Promise<{ success: boolean; error?: string }> {
  const { pushStatusToCrm } = await import("./crm-sync");
  return pushStatusToCrm(brokerageId, "followupboss", externalLeadId, status);
}
