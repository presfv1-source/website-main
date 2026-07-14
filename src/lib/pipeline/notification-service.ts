import { db } from "@/lib/db";
import { leads, messages, users, brokerages, notificationLogs } from "@/lib/db/schema";
import { eq, and, asc } from "drizzle-orm";
import { sendEmail, EMAIL_SUPPORT, sendInternalAlert } from "@/lib/email";
import { renderEmailShell, formatBrokerageTimestamp, leadDeepLink } from "@/lib/email/shell";
import { formatPhone } from "@/lib/sms/formatters";
import { sendSms } from "@/lib/twilio";
import { buildHandoffPacket, handoffPacketToEmailSection, handoffPacketToSmsSection } from "@/lib/handoff/packet";
import type { HandoffPacket } from "@/lib/handoff/packet";
import { computeLeadScore } from "@/lib/pipeline/scoring";
import type { Lead, Message } from "@/lib/types";
import { appUrl } from "@/lib/app-url";
import { sendAgentSms } from "@/lib/notifications/agent-sms-send";
import { buildAgentLeadRoutedSms } from "@/lib/notifications/agent-sms-templates";
import { resolveOwnerChannels, getUserNotificationPrefs } from "@/lib/notifications/preferences";
import { logSkippedNotification } from "@/lib/notifications/log-skip";

void handoffPacketToSmsSection;

const BULLET_SYSTEM_PROMPT = `You are summarizing a real estate lead qualification conversation. Extract exactly 3 bullet points highlighting the most important qualification signals (budget, timeline, location, pre-approval status, motivation). Each bullet must be under 12 words. Return only the 3 bullets as plain lines, no numbers, no dashes, no preamble.`;

async function generateBullets(transcript: string): Promise<string[]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return ["Qualification details available in conversation"];

  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: BULLET_SYSTEM_PROMPT },
          { role: "user", content: transcript },
        ],
        max_tokens: 150,
        temperature: 0.3,
      }),
    });

    if (!res.ok) {
      console.error("[notification-service] OpenAI bullet generation failed:", res.status);
      return ["Qualification details available in conversation"];
    }

    const data = await res.json();
    const raw = data.choices?.[0]?.message?.content ?? "";
    const bullets = raw
      .split("\n")
      .map((l: string) => l.replace(/^[-•*]\s*/, "").trim())
      .filter(Boolean)
      .slice(0, 3);

    return bullets.length > 0 ? bullets : ["Qualification details available in conversation"];
  } catch (err) {
    console.error("[notification-service] OpenAI bullet generation error:", err);
    return ["Qualification details available in conversation"];
  }
}

function buildQualifiedLeadEmailHtml(opts: {
  leadName: string;
  leadPhone: string;
  leadId: string;
  score: number;
  bullets: string[];
  agentName: string;
  timestamp: string;
  handoffHtml?: string;
  brokerageName?: string | null;
}): string {
  const bulletHtml = opts.bullets
    .map((b) => `<p style="margin: 0 0 8px; color: #1e293b; font-size: 14px;">\u2022 ${b}</p>`)
    .join("");

  const body = `
    <div style="background: #f0fdf4; border-left: 3px solid #16a34a; padding: 16px 20px; margin-bottom: 20px; border-radius: 4px;">
      ${bulletHtml}
    </div>
    ${opts.handoffHtml ?? ""}
    <p style="margin: 16px 0 0; color: #94a3b8; font-size: 13px;">Assigned to: ${opts.agentName} · ${opts.timestamp}</p>
  `;

  return renderEmailShell({
    variant: "success",
    preheader: `${opts.leadName} · ${formatPhone(opts.leadPhone)}`,
    headerLabel: "Qualified Lead",
    eyebrow: "New qualified lead",
    title: opts.leadName,
    subtitle: formatPhone(opts.leadPhone),
    body,
    cta: { label: "View Full Conversation", href: leadDeepLink(opts.leadId) },
    footer: opts.brokerageName
      ? { kind: "brokerage", brokerageName: opts.brokerageName }
      : { kind: "note", text: "LeadHandler.ai" },
  });
}

function buildQualifiedLeadSmsBody(opts: {
  leadName: string;
  leadId: string;
  score: number;
  bullets: string[];
  handoffSection?: string;
}): string {
  const parts = [
    `New qualified lead via LeadHandler:`,
    opts.leadName,
    opts.bullets.map((b) => `\u2022 ${b}`).join("\n"),
  ];
  if (opts.handoffSection) {
    parts.push(opts.handoffSection);
  }
  parts.push(`View: ${appUrl(`/app/lead-link?id=${encodeURIComponent(opts.leadId)}`)}`);
  return parts.join("\n");
}

/**
 * Maximum size (in characters) of a notification body persisted to
 * `notification_logs.body`. Email HTML templates can be several KB; capping at
 * 64KB keeps the column from bloating the database while still preserving the
 * vast majority of real-world payloads in full. Bodies exceeding the limit are
 * truncated with a trailing marker. Existing rows are unaffected.
 */
const MAX_LOGGED_BODY_CHARS = 64 * 1024;

function truncateBodyForLog(body: string | undefined): string | null {
  if (body == null) return null;
  if (body.length <= MAX_LOGGED_BODY_CHARS) return body;
  const droppedCount = body.length - MAX_LOGGED_BODY_CHARS;
  const marker = `\n…[truncated ${droppedCount} chars]`;
  const sliceLen = Math.max(0, MAX_LOGGED_BODY_CHARS - marker.length);
  return body.slice(0, sliceLen) + marker;
}

async function logNotification(
  leadId: string,
  recipientUserId: string | null,
  channel: "email" | "sms",
  status: "sent" | "failed",
  errorMessage?: string,
  subject?: string,
  body?: string,
  extra?: {
    brokerageId?: string | null;
    recipientPhone?: string | null;
    purpose?: string | null;
    twilioSid?: string | null;
    deliveryStatus?: string | null;
  }
) {
  try {
    await db.insert(notificationLogs).values({
      leadId,
      brokerageId: extra?.brokerageId ?? null,
      recipientUserId,
      recipientPhone: extra?.recipientPhone ?? null,
      purpose: extra?.purpose ?? null,
      channel,
      status,
      errorMessage: errorMessage ?? null,
      subject: subject ?? null,
      body: truncateBodyForLog(body),
      twilioSid: extra?.twilioSid ?? null,
      deliveryStatus: extra?.deliveryStatus ?? null,
      deliveryUpdatedAt: extra?.deliveryStatus ? new Date() : null,
    });
  } catch (err) {
    console.error("[notification-service] Failed to log notification:", err);
  }
}

export interface QualifiedLeadRecipient {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  isOwner: boolean;
}

interface ComputeRecipientsInput {
  brokeragePlan: string | null | undefined;
  agent: { id: string; name: string | null; email: string; phone: string | null } | null;
  owner: { id: string; name: string | null; email: string; phone: string | null; role: string } | null;
}

/**
 * Build the recipient list for qualified-lead notifications.
 *
 * Owners are always included for their own brokerage's qualified leads
 * regardless of plan tier — the old starter-plan suppression that silently
 * dropped owners has been removed. The assigned agent (if any) is included
 * once; the owner is appended only if distinct from the agent.
 */
export function computeQualifiedLeadRecipients(
  input: ComputeRecipientsInput,
): QualifiedLeadRecipient[] {
  const recipients: QualifiedLeadRecipient[] = [];
  const { agent, owner } = input;

  if (agent) {
    recipients.push({
      userId: agent.id,
      name: agent.name ?? "Agent",
      email: agent.email,
      phone: agent.phone,
      isOwner: owner?.id === agent.id,
    });
  }

  if (owner && owner.id !== agent?.id) {
    recipients.push({
      userId: owner.id,
      name: owner.name ?? "Owner",
      email: owner.email,
      phone: owner.phone,
      isOwner: true,
    });
  }

  return recipients;
}

export async function sendQualificationNotifications(leadId: string): Promise<void> {
  const [lead] = await db
    .select()
    .from(leads)
    .where(eq(leads.id, leadId))
    .limit(1);

  if (!lead) {
    console.warn(`[notification-service] Lead ${leadId} not found`);
    return;
  }

  if (lead.status !== "qualified") {
    console.info(`[notification-service] Lead ${leadId} status is "${lead.status}", not "qualified" — skipping`);
    await logSkippedNotification({
      leadId,
      channel: "email",
      purpose: "qualification_notification",
      skipReason: `lead_not_qualified:${lead.status}`,
    });
    return;
  }

  const existingLogs = await db
    .select({ id: notificationLogs.id })
    .from(notificationLogs)
    .where(and(eq(notificationLogs.leadId, leadId), eq(notificationLogs.status, "sent")))
    .limit(1);

  if (existingLogs.length > 0) {
    console.info(`[notification-service] Notifications already sent for lead ${leadId} — skipping`);
    await logSkippedNotification({
      leadId,
      channel: "email",
      purpose: "qualification_notification",
      skipReason: "deduped_already_sent",
    });
    return;
  }

  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, lead.brokerageId))
    .limit(1);

  if (!brokerage) {
    console.warn(`[notification-service] Brokerage not found for lead ${leadId}`);
    await logSkippedNotification({
      leadId,
      channel: "email",
      purpose: "qualification_notification",
      skipReason: "brokerage_not_found",
    });
    return;
  }

  let agent: typeof users.$inferSelect | null = null;
  if (lead.assignedAgentId) {
    const [a] = await db.select().from(users).where(eq(users.id, lead.assignedAgentId)).limit(1);
    agent = a ?? null;
  }

  const brokerageMembers = await db
    .select()
    .from(users)
    .where(eq(users.brokerageId, brokerage.id));
  const owner = brokerageMembers.find((m) => m.role === "owner");

  let bullets = lead.qualificationSummary as string[] | null;

  if (!bullets || bullets.length === 0) {
    const leadMessages = await db
      .select()
      .from(messages)
      .where(eq(messages.leadId, leadId))
      .orderBy(asc(messages.createdAt));

    if (leadMessages.length > 0) {
      const transcript = leadMessages
        .map((m) => {
          const sender = m.direction === "inbound" ? "Lead" : "Agent";
          return `${sender}: ${m.body}`;
        })
        .join("\n");

      bullets = await generateBullets(transcript);

      await db
        .update(leads)
        .set({ qualificationSummary: bullets, updatedAt: new Date() })
        .where(eq(leads.id, leadId));
    } else {
      bullets = ["Qualification details available in conversation"];
    }
  }

  const leadName = lead.name ?? "Unknown";
  const leadPhone = lead.phone;
  const score = lead.aiScore ?? 0;
  const agentName = agent?.name ?? "Unassigned";
  const brokeragePhone = brokerage.twilioFromNumber;
  const brokerageMessagingServiceSid = brokerage.twilioMessagingServiceSid ?? null;

  const packetLead: Lead & {
    metadata?: Record<string, unknown>;
    qualificationSummary?: string[] | null;
    nbaAction?: string | null;
    nbaReason?: string | null;
    nbaComputedAt?: string | null;
    missingFields?: string[] | null;
    riskLevel?: string | null;
    qualificationPct?: number | null;
  } = {
    id: lead.id,
    name: lead.name ?? "",
    phone: lead.phone,
    email: lead.email ?? "",
    status: lead.status as Lead["status"],
    source: lead.source ?? "",
    assignedAgentId: lead.assignedAgentId ?? null,
    assignedToName: agent?.name ?? undefined,
    brokerageId: lead.brokerageId,
    aiSummary: lead.aiSummary ?? null,
    intent: (lead.metadata as Record<string, unknown>)?.intent as string | null ?? null,
    area: lead.propertyInterest ?? null,
    timeline: lead.timeline ?? null,
    budget: lead.budget ?? null,
    ownershipState: lead.ownershipState as Lead["ownershipState"],
    metadata: (lead.metadata as Record<string, unknown>) ?? {},
    nbaAction: lead.nbaAction ?? null,
    nbaReason: lead.nbaReason ?? null,
    nbaComputedAt: lead.nbaComputedAt?.toISOString() ?? null,
    missingFields: (lead.missingFields as string[] | null) ?? [],
    riskLevel: lead.riskLevel ?? null,
    qualificationPct: lead.qualificationPct ?? null,
    qualificationSummary: (lead.qualificationSummary as string[] | null) ?? null,
    createdAt: lead.createdAt.toISOString(),
    updatedAt: lead.updatedAt.toISOString(),
    agentFeedback: lead.agentFeedback as "good" | "bad" | null ?? null,
  };

  const notifLeadMessages = await db
    .select()
    .from(messages)
    .where(eq(messages.leadId, leadId))
    .orderBy(asc(messages.createdAt));

  const packetMessages: Message[] = notifLeadMessages.map((m) => ({
    id: m.id,
    leadId: m.leadId,
    direction: m.direction as Message["direction"],
    body: m.body,
    isAiGenerated: m.isAiGenerated ?? false,
    sentByUserId: m.sentByUserId ?? null,
    createdAt: m.createdAt.toISOString(),
  }));

  const snapshotRaw = lead.handoffPacketSnapshot as Record<string, unknown> | null;
  let handoffPacket: HandoffPacket;
  if (snapshotRaw && typeof snapshotRaw.leadId === "string") {
    handoffPacket = snapshotRaw as unknown as HandoffPacket;
  } else {
    const packetScore = computeLeadScore(packetLead);
    handoffPacket = buildHandoffPacket(packetLead, packetScore, packetMessages, null);
  }
  const handoffHtml = handoffPacketToEmailSection(handoffPacket);
  const handoffSms = handoffPacketToSmsSection(handoffPacket);

  const recipients = computeQualifiedLeadRecipients({
    brokeragePlan: brokerage.plan,
    agent: agent
      ? { id: agent.id, name: agent.name, email: agent.email, phone: agent.phone }
      : null,
    owner: owner
      ? { id: owner.id, name: owner.name, email: owner.email, phone: owner.phone, role: "owner" }
      : null,
  });

  const timezone = brokerage.timezone ?? "America/Chicago";
  const timestamp = formatBrokerageTimestamp(new Date(), timezone);

  const emailSubject = `Qualified lead: ${leadName}`;
  const emailText = `New qualified lead: ${leadName} (${formatPhone(leadPhone)}). ${bullets!.join(". ")}`;

  const emailHtml = buildQualifiedLeadEmailHtml({
    leadName,
    leadPhone,
    leadId,
    score,
    bullets: bullets!,
    agentName,
    timestamp,
    handoffHtml,
    brokerageName: brokerage.name,
  });

  for (const recipient of recipients) {
    // Track per-channel outcomes so we can detect a *partial* handoff failure
    // (one channel delivered, the other errored). A partial failure is the
    // dangerous case: the recipient may believe they were fully notified when
    // half the handoff never arrived. We raise a non-blocking admin warning
    // for it below — intentional skips (prefs, dedupe, committed race) are NOT
    // failures and do not count here.
    let emailDelivered = false;
    let emailFailed = false;
    let smsDelivered = false;
    let smsFailed = false;

    // For owner-targeted alerts, run channel/pref resolution through the
    // shared resolver and persist a structured skip row for any channel
    // that's blocked. Agent-only recipients keep their existing logic.
    let ownerChannels: Awaited<ReturnType<typeof resolveOwnerChannels>> | null = null;
    if (recipient.isOwner) {
      const ownerPrefs = await getUserNotificationPrefs(recipient.userId);
      ownerChannels = resolveOwnerChannels(
        { id: recipient.userId, phone: recipient.phone, email: recipient.email },
        { twilioFromNumber: brokeragePhone, twilioMessagingServiceSid: brokerageMessagingServiceSid },
        "qualified_lead",
        ownerPrefs,
      );
    }

    const shouldSendEmail = ownerChannels ? ownerChannels.email.send : true;
    if (!shouldSendEmail && ownerChannels?.email.reason) {
      await logSkippedNotification({
        leadId,
        brokerageId: brokerage.id,
        recipientUserId: recipient.userId,
        recipientEmail: recipient.email,
        channel: "email",
        purpose: "qualification_notification",
        skipReason: ownerChannels.email.reason,
        subject: emailSubject,
      });
    }

    if (shouldSendEmail) {
      try {
        const emailResult = await sendEmail({
          to: recipient.email,
          subject: emailSubject,
          html: emailHtml,
          text: emailText,
          replyTo: EMAIL_SUPPORT,
        });

        if (emailResult) {
          emailDelivered = true;
          await logNotification(leadId, recipient.userId, "email", "sent", undefined, emailSubject, emailHtml);
          console.info(`[notification-service] Email sent to ${recipient.email} for lead ${leadId}`);
        } else {
          emailFailed = true;
          await logNotification(leadId, recipient.userId, "email", "failed", "sendEmail returned null", emailSubject, emailHtml);
          console.warn(`[notification-service] Email to ${recipient.email} returned null (provider error or not configured)`);
          try {
            await sendInternalAlert(
              "Notification Email Delivery Failed",
              `Recipient: ${recipient.email}\nLead: ${leadName} (${leadId})\nCause: Email provider returned null (delivery error or not configured)`
            );
          } catch { }
        }
      } catch (err) {
        emailFailed = true;
        console.error(`[notification-service] Email failed for ${recipient.email}:`, err);
        await logNotification(leadId, recipient.userId, "email", "failed", String(err), emailSubject, emailHtml);
        try {
          await sendInternalAlert(
            "Notification Email Send Failed",
            `Recipient: ${recipient.email}\nLead: ${leadName} (${leadId})\nError: ${err instanceof Error ? err.message : String(err)}`
          );
        } catch { }
      }
    }

    // SMS: for owners, the resolver decided already. For agents, keep the
    // existing brokerage-channel guard.
    const shouldAttemptSms = ownerChannels
      ? ownerChannels.sms.send
      : !!(recipient.phone && (brokeragePhone || brokerageMessagingServiceSid));

    if (!shouldAttemptSms && ownerChannels?.sms.reason) {
      await logSkippedNotification({
        leadId,
        brokerageId: brokerage.id,
        recipientUserId: recipient.userId,
        recipientPhone: recipient.phone,
        channel: "sms",
        purpose: "qualification_notification",
        skipReason: ownerChannels.sms.reason,
      });
    }

    if (shouldAttemptSms) {
      // Task #176: agent SMS now uses the lean `agentLeadRouted` template
      // and routes through the idempotent dispatcher. The owner still gets
      // the same routed-style notification — they're the routing target
      // when there's no assigned agent. The qualified-then-committed race
      // is handled inside `sendAgentSms`, which suppresses
      // `agentLeadRouted` if `agentCommitmentLocked` already landed.
      // At this point in the function `lead.status === "qualified"` (we
      // bailed earlier otherwise), so we only need to consult
      // `conversationState` to detect a same-flow commitment race. The
      // dispatcher's `agentCommitmentLocked` stamp is the second guard.
      const recipientIsAgent = !!agent && recipient.userId === agent.id;
      const skipBecauseCommitted =
        recipientIsAgent && (lead.conversationState ?? "") === "committed";

      if (skipBecauseCommitted) {
        console.info(
          `[notification-service] Skipping agentLeadRouted SMS for lead ${leadId} — already committed`,
        );
      } else {
        const routedBody = buildAgentLeadRoutedSms({
          lead: {
            id: leadId,
            name: leadName,
            phone: leadPhone,
            source: lead.source,
            budget: lead.budget,
            timeline: lead.timeline,
            area: lead.propertyInterest,
            metadata: (lead.metadata ?? {}) as Record<string, unknown>,
          },
        });

        const dispatch = await sendAgentSms({
          template: "agentLeadRouted",
          leadId,
          brokerageId: brokerage.id,
          agentId: recipient.userId,
          agentPhone: recipient.phone!,
          body: routedBody,
          from: brokeragePhone ?? null,
          messagingServiceSid: brokerageMessagingServiceSid,
        });

        const smsExtra = {
          brokerageId: brokerage.id,
          recipientPhone: recipient.phone,
          purpose: "qualification_notification",
        };

        if (dispatch.sent) {
          smsDelivered = true;
          await logNotification(leadId, recipient.userId, "sms", "sent", undefined, undefined, routedBody, smsExtra);
          console.info(`[notification-service] Routed SMS sent to ${recipient.phone} for lead ${leadId}`);
        } else if (dispatch.reason === "duplicate_window" || dispatch.reason === "superseded_by_commit") {
          // Intentional skip — not a delivery failure.
          console.info(`[notification-service] Routed SMS skipped (${dispatch.reason}) for lead ${leadId}`);
        } else {
          smsFailed = true;
          await logNotification(
            leadId,
            recipient.userId,
            "sms",
            "failed",
            dispatch.reason ?? "send_failed",
            undefined,
            routedBody,
            smsExtra,
          );
          console.warn(`[notification-service] Routed SMS to ${recipient.phone} not queued: ${dispatch.reason}`);
        }
      }
    }

    // ── Partial handoff-failure detection (non-blocking) ──
    // If one channel delivered but the other errored, the recipient got only
    // half the handoff. Surface a distinct admin warning so ops can manually
    // close the loop — we do NOT throw or retry here, the delivered channel
    // already reached the recipient.
    const partialFailure =
      (emailDelivered && smsFailed) || (smsDelivered && emailFailed);
    if (partialFailure) {
      const delivered = emailDelivered ? "email" : "SMS";
      const failed = emailFailed ? "email" : "SMS";
      console.warn(
        `[notification-service] PARTIAL handoff failure for lead ${leadId} → recipient ${recipient.userId}: ${delivered} delivered but ${failed} failed`,
      );
      try {
        await sendInternalAlert(
          "Partial Handoff Notification Failure",
          `A qualified-lead handoff was only partially delivered.\n\n` +
            `Lead: ${leadName} (${leadId})\n` +
            `Recipient: ${recipient.email ?? recipient.userId}${recipient.phone ? ` / ${recipient.phone}` : ""}\n` +
            `Delivered: ${delivered}\n` +
            `Failed: ${failed}\n\n` +
            `The recipient received the handoff on one channel only. Follow up manually to ensure they have the full lead context.`,
        );
      } catch { }
    }
  }
}
