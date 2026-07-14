import { db } from "@/lib/db";
import { leads, users, brokerages, notificationLogs, messages } from "@/lib/db/schema";
import { and, eq, desc, gte } from "drizzle-orm";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";
import { renderEmailShell, detailBox, calloutBox, escapeHtml } from "@/lib/email/shell";
import { formatPhone } from "@/lib/sms/formatters";
import { appUrl } from "@/lib/app-url";
import { createInAppNotification } from "./in-app";
import { sendAgentSms } from "./agent-sms-send";
import { buildAgentLeadRoutedSms } from "./agent-sms-templates";

const ASSIGNMENT_PURPOSE = "agent_qualified_lead" as const;

function buildAssignmentEmailHtml(opts: {
  agentName: string;
  leadName: string;
  leadPhone: string;
  leadEmail: string | null;
  source: string | null;
  score: number | null;
  latestMessage: string | null;
  link: string;
  brokerageName: string;
}): string {
  const rows: Array<{ label: string; value: string }> = [];
  if (opts.leadEmail) rows.push({ label: "Email", value: opts.leadEmail });
  if (opts.source) rows.push({ label: "Source", value: opts.source });
  if (opts.score != null) rows.push({ label: "Score", value: `${opts.score}/100` });

  const detailHtml = rows.length > 0 ? detailBox({ accent: "info", rows }) : "";
  const latestHtml = opts.latestMessage
    ? calloutBox({ accent: "info", label: "Latest message", text: opts.latestMessage.slice(0, 280) })
    : "";

  const body = `
    <p style="margin: 0 0 16px; color: #475569; font-size: 14px;">Hi ${escapeHtml(opts.agentName)} — a lead was just assigned to you.</p>
    ${detailHtml}
    ${latestHtml}
  `;

  return renderEmailShell({
    preheader: `${opts.leadName} (${opts.leadPhone}) was assigned to you.`,
    headerLabel: "Assigned",
    eyebrow: "Assigned to you",
    title: opts.leadName,
    subtitle: formatPhone(opts.leadPhone),
    body,
    cta: { label: "Open Lead", href: opts.link },
    footer: { kind: "brokerage", brokerageName: opts.brokerageName },
  });
}

/**
 * Notify a newly-assigned agent (manual reassignment via leads PATCH).
 * - Idempotent: skipped if the same agent already has a sent assignment notification log for this lead.
 * - Suppresses self-assignments.
 * - Notifies previous agent (if any, and not the same person) with an in-app rerouted notice (no SMS/email).
 */
export async function notifyManualLeadAssignment(opts: {
  leadId: string;
  newAgentId: string;
  previousAgentId: string | null;
  actorUserId: string | null;
}): Promise<void> {
  // We do NOT early-return on self-assignment here. The previous-agent reroute
  // notice still needs to fire even when an agent assigns the lead to themself.
  // The new-agent notification is suppressed individually below.
  const isSelfAssignment =
    opts.actorUserId !== null && opts.actorUserId === opts.newAgentId;

  try {
    const [lead] = await db.select().from(leads).where(eq(leads.id, opts.leadId)).limit(1);
    if (!lead) return;

    const [agent] = await db.select().from(users).where(eq(users.id, opts.newAgentId)).limit(1);
    if (!agent) return;

    const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, lead.brokerageId)).limit(1);
    if (!brokerage) return;

    // Per-event dedup window only: protects against accidental double-PATCH within
    // 60s, but never suppresses a genuine later reassignment to the same agent
    // (e.g., bounced back from another agent days later). Skipped on
    // self-assignment because we won't be sending new-agent notifications anyway.
    let suppressNewAgent = isSelfAssignment;
    if (!suppressNewAgent) {
      const dedupSince = new Date(Date.now() - 60_000);
      const existing = await db
        .select({ id: notificationLogs.id })
        .from(notificationLogs)
        .where(
          and(
            eq(notificationLogs.leadId, opts.leadId),
            eq(notificationLogs.recipientUserId, opts.newAgentId),
            eq(notificationLogs.purpose, ASSIGNMENT_PURPOSE),
            eq(notificationLogs.status, "sent"),
            gte(notificationLogs.sentAt, dedupSince),
          ),
        )
        .limit(1);
      if (existing.length > 0) {
        suppressNewAgent = true;
      }
    }

    const [latest] = await db
      .select({ body: messages.body, direction: messages.direction })
      .from(messages)
      .where(eq(messages.leadId, opts.leadId))
      .orderBy(desc(messages.createdAt))
      .limit(1);
    const link = appUrl(`/app/lead-link?id=${encodeURIComponent(opts.leadId)}`);
    const leadName = lead.name ?? "Unknown";
    const score = lead.aiScore ?? null;

    const smsBody = buildAgentLeadRoutedSms({
      lead: {
        id: lead.id,
        name: leadName,
        phone: lead.phone,
        source: lead.source,
        budget: lead.budget,
        timeline: lead.timeline,
        area: lead.propertyInterest,
        metadata: (lead.metadata ?? {}) as Record<string, unknown>,
      },
    });

    if (
      !suppressNewAgent &&
      agent.phone &&
      (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)
    ) {
      await sendAgentSms({
        template: "agentLeadRouted",
        leadId: lead.id,
        brokerageId: brokerage.id,
        agentId: agent.id,
        agentPhone: agent.phone,
        body: smsBody,
        from: brokerage.twilioFromNumber ?? null,
        messagingServiceSid: brokerage.twilioMessagingServiceSid ?? null,
      });
    }

    if (!suppressNewAgent && agent.email) {
      const html = buildAssignmentEmailHtml({
        agentName: agent.name ?? "there",
        leadName,
        leadPhone: lead.phone,
        leadEmail: lead.email ?? null,
        source: lead.source ?? null,
        score,
        latestMessage: latest?.body ?? null,
        link,
        brokerageName: brokerage.name,
      });
      try {
        const subject = `Lead assigned: ${leadName}`;
        const result = await sendEmail({
          to: agent.email,
          subject,
          html,
          text: smsBody,
          replyTo: EMAIL_SUPPORT,
        });
        await db.insert(notificationLogs).values({
          leadId: lead.id,
          brokerageId: brokerage.id,
          recipientUserId: agent.id,
          recipientPhone: agent.phone ?? null,
          purpose: ASSIGNMENT_PURPOSE,
          channel: "email",
          status: result ? "sent" : "failed",
          subject,
          body: html.length > 60000 ? html.slice(0, 60000) : html,
        }).catch(() => {});
      } catch (err) {
        console.warn("[assignment] Email failed:", err instanceof Error ? err.message : err);
      }
    }

    if (!suppressNewAgent) {
      await createInAppNotification({
        userId: agent.id,
        brokerageId: brokerage.id,
        type: "lead_assigned",
        title: `Lead assigned: ${leadName}`,
        body: latest?.body ? latest.body.slice(0, 160) : `Source: ${lead.source ?? "—"}`,
        leadId: lead.id,
      });
    }

    // Always notify the previous agent that the lead was reassigned away (even
    // if they were the one who reassigned it themselves — it confirms the action
    // and helps prevent timeline confusion).
    if (
      opts.previousAgentId &&
      opts.previousAgentId !== opts.newAgentId
    ) {
      await createInAppNotification({
        userId: opts.previousAgentId,
        brokerageId: brokerage.id,
        type: "lead_rerouted",
        title: `Lead reassigned: ${leadName}`,
        body: `This lead is now assigned to ${agent.name ?? "another agent"}. No action needed.`,
        leadId: lead.id,
      });
    }
  } catch (err) {
    console.error("[assignment] notifyManualLeadAssignment failed:", err);
  }
}
