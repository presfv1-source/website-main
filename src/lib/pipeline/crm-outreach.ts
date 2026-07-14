import { db } from "@/lib/db";
import { leads, brokerages, users } from "@/lib/db/schema";
import { eq, and, ne, asc } from "drizzle-orm";
import { getLeadMessages, insertMessage, updateLead } from "@/lib/db/queries";
import { generateReplyAndExtract, isFullyQualified } from "@/lib/llm";
import { computeLeadScore } from "./scoring";
import { routeLead } from "./routing";
import { sendSms } from "@/lib/twilio";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { sendQualificationNotifications } from "./notification-service";
import type { Lead, Message } from "@/lib/types";

export async function sendCrmLeadOutreach(leadId: string, brokerageId: string) {
  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!lead) {
    console.warn("[crm-outreach] Lead not found:", leadId);
    return;
  }

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, brokerageId)).limit(1);
  if (!brokerage) {
    console.warn("[crm-outreach] Brokerage not found:", brokerageId);
    return;
  }

  if (brokerage.messagingPaused) {
    console.info("[crm-outreach] Messaging paused for brokerage:", brokerageId);
    return;
  }

  if (lead.optedOut) {
    console.info("[crm-outreach] Lead opted out:", leadId);
    return;
  }

  if (!brokerage.twilioFromNumber) {
    console.warn("[crm-outreach] No Twilio number for brokerage:", brokerageId);
    return;
  }

  if (isFullyQualified(lead as unknown as Lead)) {
    console.info("[crm-outreach] Lead already fully qualified, skipping outreach:", leadId);

    const score = computeLeadScore(lead as unknown as Lead);
    await updateLead(leadId, {
      status: "qualified",
      aiScore: score.total,
      aiConfidence: score.confidence,
      aiSummary: `CRM import — fully qualified. Score: ${score.total}`,
    });

    try {
      await routeLead(brokerageId, leadId);
    } catch (e) {
      console.warn("[crm-outreach] Routing failed:", e);
    }

    sendQualificationNotifications(leadId).catch((err) =>
      console.error("[crm-outreach] Qualification notifications failed (non-blocking):", err)
    );
    return;
  }

  const existingMessages = await getLeadMessages(leadId, 50);

  const brokerageAgents = await db.select({ name: users.name, isActive: users.isActive, role: users.role })
    .from(users)
    .where(and(eq(users.brokerageId, brokerageId), eq(users.isActive, true), ne(users.role, "owner")))
    .orderBy(asc(users.name));
  const activeAgentNames = brokerageAgents
    .filter(a => a.name)
    .map(a => a.name!.split(" ")[0]);

  const result = await generateReplyAndExtract({
    lead: lead as unknown as Lead,
    messages: existingMessages as unknown as Message[],
    brokerageConfig: {
      name: brokerage.name,
      aiProvider: brokerage.aiProvider,
      aiModel: brokerage.aiModel,
      aiSystemPrompt: brokerage.aiSystemPrompt,
      qualificationPrompt: brokerage.qualificationPrompt,
      firstMessageTemplate: brokerage.firstMessageTemplate,
      followUpTemplate: brokerage.followUpTemplate,
      market: brokerage.marketArea,
      cta: brokerage.cta,
      businessHours: brokerage.businessHours,
      specialties: brokerage.specialties,
      timezone: brokerage.timezone,
      agentNames: activeAgentNames,
    },
  });

  const replyText = result.replyText;
  if (!replyText) {
    console.warn("[crm-outreach] No reply generated for lead:", leadId);
    return;
  }

  const gate = await canSendOutbound({
    leadId,
    brokerageId,
    sendingNumber: brokerage.twilioFromNumber ?? null,
  });
  if (!gate.allowed) {
    console.warn(`[crm-outreach] gate_drop reason=${gate.reason} brokerageId=${brokerageId} leadId=${leadId}`);
    return;
  }

  // First-message compliance disclosure + firstMessageSentAt bookkeeping are
  // centralized in the send layer (sendSms). We pass the raw reply and log the
  // body that was actually sent.
  let smsSid: string | undefined;
  let sentBody = replyText;
  try {
    const smsResult = await sendSms({
      to: lead.phone,
      body: replyText,
      from: brokerage.twilioFromNumber,
      messagingServiceSid: brokerage.twilioMessagingServiceSid,
      leadId,
    });
    smsSid = smsResult.sid;
    sentBody = smsResult.body ?? replyText;
  } catch (e) {
    console.error("[crm-outreach] Failed to send SMS:", e);
    throw e;
  }

  await insertMessage({
    leadId,
    brokerageId,
    direction: "outbound",
    body: sentBody,
    fromNumber: brokerage.twilioFromNumber,
    toNumber: lead.phone,
    twilioSid: smsSid,
    isAiGenerated: true,
  });

  const metaUpdate: Record<string, unknown> = { ...(lead.metadata as Record<string, unknown> ?? {}) };
  if (result.extracted.intent) metaUpdate.intent = result.extracted.intent;
  if (result.extracted.area) metaUpdate.area = result.extracted.area;
  if (result.extracted.financing) metaUpdate.financing = result.extracted.financing;

  await updateLead(leadId, {
    status: "contacted",
    lastContactAt: new Date(),
    metadata: metaUpdate,
  });

  console.info("[crm-outreach] Initial outreach sent for lead:", leadId);
}
