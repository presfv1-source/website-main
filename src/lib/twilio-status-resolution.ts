import { eq, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { messages, notificationLogs } from "@/lib/db/schema";

export type StatusResolveSource =
  | "messages_sid"
  | "notification_sid"
  | "metadata_sid"
  | "phone_fallback"
  | "none";

export interface StatusResolveResult {
  leadId: string | null;
  brokerageId: string | null;
  matchedVia: StatusResolveSource;
}

export async function resolveTwilioStatusOwners(
  messageSid: string,
  toNumber: string | undefined,
): Promise<StatusResolveResult> {
  const [message] = await db
    .select({ leadId: messages.leadId, brokerageId: messages.brokerageId })
    .from(messages)
    .where(eq(messages.twilioSid, messageSid))
    .limit(1);
  if (message) return { ...message, matchedVia: "messages_sid" };

  const [notification] = await db
    .select({ leadId: notificationLogs.leadId, brokerageId: notificationLogs.brokerageId })
    .from(notificationLogs)
    .where(eq(notificationLogs.twilioSid, messageSid))
    .limit(1);
  if (notification) return { ...notification, matchedVia: "notification_sid" };

  const [legacyMessage] = await db
    .select({ leadId: messages.leadId, brokerageId: messages.brokerageId })
    .from(messages)
    .where(
      or(
        sql`${messages.metadata}->>'twilioSid' = ${messageSid}`,
        sql`${messages.metadata}->>'sid' = ${messageSid}`,
      )!,
    )
    .limit(1);
  if (legacyMessage) return { ...legacyMessage, matchedVia: "metadata_sid" };

  // A recipient phone alone is never sufficient to select a tenant. The API
  // route may use it only after independently resolving the sending number.
  return {
    leadId: null,
    brokerageId: null,
    matchedVia: toNumber ? "phone_fallback" : "none",
  };
}
