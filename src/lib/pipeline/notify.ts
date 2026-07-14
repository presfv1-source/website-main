import { getUserById, getAgentsForBrokerage, getBrokerageById, getLeadById } from "@/lib/db/queries";
import { sendNotificationSms } from "@/lib/notifications/sms-delivery-log";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";
import { renderEmailShell, detailBox, calloutBox } from "@/lib/email/shell";
import { formatPhone } from "@/lib/sms/formatters";
import { getUserNotificationPrefs, shouldNotify, resolveOwnerChannels } from "@/lib/notifications/preferences";
import type { EventType } from "@/lib/notifications/preferences";
import { logSkippedNotification } from "@/lib/notifications/log-skip";
import { sendAgentSms } from "@/lib/notifications/agent-sms-send";
import { buildAgentLeadRoutedSms } from "@/lib/notifications/agent-sms-templates";
import { buildOwnerLeadSummarySms } from "@/lib/notifications/owner-sms-templates";
import { createClaimToken } from "@/lib/notifications/claim";
import { humanizeCommitmentDetail, humanizeText } from "@/lib/humanize-status";

import { getAppUrl } from "@/lib/app-url";

const APP_URL = getAppUrl();

async function resolveMessagingServiceSid(
  brokerageId: string | undefined | null,
): Promise<string | null> {
  if (!brokerageId) return null;
  try {
    const brokerage = await getBrokerageById(brokerageId);
    return brokerage?.twilioMessagingServiceSid ?? null;
  } catch {
    return null;
  }
}

type LeadVariant = "qualified" | "needs_action" | "escalation" | "new_lead";

function variantConfig(v: LeadVariant): {
  shellVariant: "default" | "success" | "ops";
  headerLabel: string;
  eyebrow: string;
  boxAccent: "default" | "success" | "ops" | "info";
} {
  switch (v) {
    case "qualified":
      return { shellVariant: "success", headerLabel: "Qualified Lead", eyebrow: "Qualified lead", boxAccent: "success" };
    case "escalation":
      return { shellVariant: "ops", headerLabel: "Escalation", eyebrow: "Escalation", boxAccent: "ops" };
    case "needs_action":
      return { shellVariant: "default", headerLabel: "Needs Attention", eyebrow: "Lead needs attention", boxAccent: "ops" };
    default:
      return { shellVariant: "default", headerLabel: "New Lead", eyebrow: "New lead", boxAccent: "default" };
  }
}

function buildLeadEmailHtml(opts: {
  variant: LeadVariant;
  leadName: string;
  leadPhone: string;
  score?: number | null;
  details: string[];
  reason?: string | null;
  note?: string | null;
  leadDeepLink?: string | null;
  brokerageName?: string | null;
}): string {
  const cfg = variantConfig(opts.variant);

  const rows = opts.details
    .map((line) => {
      const idx = line.indexOf(":");
      if (idx > 0) {
        const label = line.slice(0, idx).trim();
        const value = line.slice(idx + 1).trim();
        if (label.toLowerCase() === "callback_window") {
          return { label: "Callback", value: humanizeCommitmentDetail(line) };
        }
        return { label: humanizeText(label), value: humanizeText(value) };
      }
      return { label: "Detail", value: humanizeText(line) };
    });

  const detailHtml = rows.length > 0 ? detailBox({ accent: cfg.boxAccent, rows }) : "";
  const reasonHtml = opts.reason
    ? calloutBox({ accent: "ops", label: "Reason", text: humanizeText(opts.reason) })
    : "";
  const noteHtml = opts.note
    ? calloutBox({ accent: "default", label: "Note", text: humanizeText(opts.note) })
    : "";

  const subtitle = formatPhone(opts.leadPhone);

  return renderEmailShell({
    variant: cfg.shellVariant,
    preheader: `${opts.leadName} · ${formatPhone(opts.leadPhone)}`,
    headerLabel: cfg.headerLabel,
    eyebrow: cfg.eyebrow,
    title: opts.leadName,
    subtitle,
    body: `${detailHtml}${reasonHtml}${noteHtml}`,
    cta: opts.leadDeepLink ? { label: "Open Lead", href: opts.leadDeepLink } : undefined,
    footer: opts.brokerageName
      ? { kind: "brokerage", brokerageName: opts.brokerageName }
      : { kind: "note", text: "LeadHandler.ai" },
  });
}

async function sendEmailIfAllowed(opts: {
  userId: string | null;
  email: string | null | undefined;
  event: EventType;
  subject: string;
  html: string;
  text: string;
}): Promise<void> {
  if (!opts.email) return;
  if (opts.userId) {
    const prefs = await getUserNotificationPrefs(opts.userId);
    if (!shouldNotify(prefs, opts.event, "email")) return;
  }
  try {
    await sendEmail({
      to: opts.email,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      replyTo: EMAIL_SUPPORT,
    });
  } catch (err) {
    console.warn("[notify] Email send failed:", err instanceof Error ? err.message : err);
  }
}

export async function notifyAgentNeedsAction(opts: {
  agentId: string | null;
  leadName: string;
  leadPhone: string;
  reason?: string;
  brokeragePhone: string;
  brokerageId?: string;
  score?: number | null;
  leadId?: string;
  intent?: string | null;
  area?: string | null;
  budget?: string | null;
  timeline?: string | null;
  keyDetail?: string | null;
}) {
  try {
    const { recipientPhone, recipientLabel, recipientId, recipientEmail } = await resolveRecipient(opts.agentId, opts.brokerageId);

    if (!recipientPhone && !recipientEmail) {
      console.info(`[notify] No valid recipient found for lead ${opts.leadName}, skipping notification`);
      return;
    }

    const lead = opts.leadId ? await getLeadById(opts.leadId).catch(() => null) : null;
    const leadMeta = (lead?.metadata ?? {}) as Record<string, unknown>;
    const intent = opts.intent ?? (leadMeta.voiceIntent as string | undefined) ?? (leadMeta.intent as string | undefined) ?? null;
    const area = opts.area ?? lead?.propertyInterest ?? null;
    const budget = opts.budget ?? lead?.budget ?? null;
    const timeline = opts.timeline ?? lead?.timeline ?? null;
    const summaryParts = [intent, area, budget, timeline].filter(Boolean) as string[];
    const leadDeepLink = opts.leadId ? `${APP_URL}/app/lead-link?id=${encodeURIComponent(opts.leadId)}` : null;

    const message = [
      `🔔 Lead needs your attention!`,
      `Name: ${opts.leadName}`,
      `Phone: ${formatPhone(opts.leadPhone)}`,
      summaryParts.length > 0 ? summaryParts.join(", ") : null,
      opts.reason ? `Reason: ${humanizeText(opts.reason)}` : null,
      opts.keyDetail ? `Note: ${opts.keyDetail}` : null,
      leadDeepLink ? `View: ${leadDeepLink}` : null,
    ].filter(Boolean).join("\n");

    if (opts.brokeragePhone && recipientPhone && opts.leadId) {
      const allow = recipientId
        ? shouldNotify(await getUserNotificationPrefs(recipientId), "escalation", "sms")
        : true;
      if (allow) {
        try {
          const messagingServiceSid = await resolveMessagingServiceSid(opts.brokerageId);
          const routedBody = buildAgentLeadRoutedSms({
            lead: {
              id: opts.leadId,
              name: opts.leadName,
              phone: opts.leadPhone,
              source: lead?.source ?? null,
              intent,
              budget,
              timeline,
              area,
              metadata: (lead?.metadata ?? {}) as Record<string, unknown>,
            },
          });
          await sendAgentSms({
            template: "agentLeadRouted",
            leadId: opts.leadId,
            brokerageId: opts.brokerageId ?? null,
            agentId: recipientId ?? opts.agentId ?? "",
            agentPhone: recipientPhone,
            body: routedBody,
            from: opts.brokeragePhone,
            messagingServiceSid,
          });
          console.info(`[notify] Routed SMS sent to ${recipientLabel} (${recipientPhone}) for lead ${opts.leadName}`);
        } catch (smsErr) {
          console.warn("[notify] Needs-action SMS failed (email may still send):", smsErr instanceof Error ? smsErr.message : smsErr);
        }
      }
    }

    const brokerage = opts.brokerageId ? await getBrokerageById(opts.brokerageId) : null;
    const html = buildLeadEmailHtml({
      variant: "needs_action",
      leadName: opts.leadName,
      leadPhone: opts.leadPhone,
      score: opts.score ?? null,
      details: summaryParts,
      reason: opts.reason,
      note: opts.keyDetail,
      leadDeepLink,
      brokerageName: brokerage?.name ?? null,
    });

    await sendEmailIfAllowed({
      userId: recipientId,
      email: recipientEmail,
      event: "escalation",
      subject: `Lead needs attention: ${opts.leadName}`,
      html,
      text: message,
    });
  } catch (err) {
    console.warn("[notify] Failed to send agent notification (non-blocking):", err instanceof Error ? err.message : err);
  }
}

export async function notifyAgentQualifiedLead(opts: {
  agentId: string | null;
  leadName: string;
  leadPhone: string;
  summary?: string;
  brokeragePhone: string;
  brokerageId?: string;
  score?: number | null;
  leadId?: string;
  intent?: string | null;
  area?: string | null;
  budget?: string | null;
  timeline?: string | null;
  keyDetail?: string | null;
}) {
  try {
    const { recipientPhone, recipientLabel, recipientId, recipientEmail } = await resolveRecipient(opts.agentId, opts.brokerageId);

    if (!recipientPhone && !recipientEmail) {
      console.info(`[notify] No valid recipient found for qualified lead ${opts.leadName}, skipping`);
      return;
    }

    const lead = opts.leadId ? await getLeadById(opts.leadId).catch(() => null) : null;
    const leadMeta = (lead?.metadata ?? {}) as Record<string, unknown>;
    const intent = opts.intent ?? (leadMeta.voiceIntent as string | undefined) ?? (leadMeta.intent as string | undefined) ?? null;
    const area = opts.area ?? lead?.propertyInterest ?? null;
    const budget = opts.budget ?? lead?.budget ?? null;
    const timeline = opts.timeline ?? lead?.timeline ?? null;
    const summaryParts = [intent, area, budget, timeline].filter(Boolean) as string[];
    const leadDeepLink = opts.leadId ? `${APP_URL}/app/lead-link?id=${encodeURIComponent(opts.leadId)}` : null;

    const message = [
      `✅ Qualified lead ready for you!`,
      `Name: ${opts.leadName}`,
      `Phone: ${formatPhone(opts.leadPhone)}`,
      summaryParts.length > 0 ? summaryParts.join(", ") : null,
      opts.summary ? `Info: ${humanizeText(opts.summary).slice(0, 120)}` : null,
      opts.keyDetail ? `Note: ${opts.keyDetail}` : null,
      leadDeepLink ? `View: ${leadDeepLink}` : null,
    ].filter(Boolean).join("\n");

    if (opts.brokeragePhone && recipientPhone && opts.leadId) {
      const allow = recipientId
        ? shouldNotify(await getUserNotificationPrefs(recipientId), "qualified_lead", "sms")
        : true;
      if (allow) {
        try {
          const messagingServiceSid = await resolveMessagingServiceSid(opts.brokerageId);
          const routedBody = buildAgentLeadRoutedSms({
            lead: {
              id: opts.leadId,
              name: opts.leadName,
              phone: opts.leadPhone,
              source: lead?.source ?? null,
              intent,
              budget,
              timeline,
              area,
              metadata: (lead?.metadata ?? {}) as Record<string, unknown>,
            },
          });
          await sendAgentSms({
            template: "agentLeadRouted",
            leadId: opts.leadId,
            brokerageId: opts.brokerageId ?? null,
            agentId: recipientId ?? opts.agentId ?? "",
            agentPhone: recipientPhone,
            body: routedBody,
            from: opts.brokeragePhone,
            messagingServiceSid,
          });
          console.info(`[notify] Qualified lead SMS sent to ${recipientLabel} for lead ${opts.leadName}`);
        } catch (smsErr) {
          console.warn("[notify] Qualified-lead SMS failed (email may still send):", smsErr instanceof Error ? smsErr.message : smsErr);
        }
      }
    }

    const brokerage = opts.brokerageId ? await getBrokerageById(opts.brokerageId) : null;
    const html = buildLeadEmailHtml({
      variant: "qualified",
      leadName: opts.leadName,
      leadPhone: opts.leadPhone,
      score: opts.score ?? null,
      details: [
        ...summaryParts,
        ...(opts.summary ? [`Info: ${humanizeText(opts.summary).slice(0, 200)}`] : []),
      ],
      note: opts.keyDetail,
      leadDeepLink,
      brokerageName: brokerage?.name ?? null,
    });

    await sendEmailIfAllowed({
      userId: recipientId,
      email: recipientEmail,
      event: "qualified_lead",
      subject: `Qualified lead: ${opts.leadName}`,
      html,
      text: message,
    });
  } catch (err) {
    console.warn("[notify] Failed to send qualified lead notification (non-blocking):", err instanceof Error ? err.message : err);
  }
}

export async function notifyEscalation(opts: {
  escalationTarget: string;
  leadName: string;
  leadPhone: string;
  waitingMinutes: number;
  assignedAgentName?: string;
  brokeragePhone: string;
  messagingServiceSid?: string | null;
  brokerageId?: string | null;
  leadId?: string | null;
  assignedAgentId?: string | null;
  escalationTargetUserId?: string | null;
}) {
  try {
    const message = [
      `⚠️ Escalation: Lead waiting ${opts.waitingMinutes}+ min`,
      `Name: ${opts.leadName}`,
      `Phone: ${formatPhone(opts.leadPhone)}`,
      opts.assignedAgentName ? `Assigned to: ${opts.assignedAgentName}` : null,
      `No agent response yet. Please follow up.`,
    ].filter(Boolean).join("\n");

    const targetAllow = opts.escalationTargetUserId
      ? shouldNotify(await getUserNotificationPrefs(opts.escalationTargetUserId), "escalation", "sms")
      : true;

    if (opts.brokeragePhone && targetAllow) {
      await sendNotificationSms({
        purpose: "escalation",
        to: opts.escalationTarget,
        body: message,
        from: opts.brokeragePhone,
        messagingServiceSid: opts.messagingServiceSid ?? null,
        brokerageId: opts.brokerageId ?? null,
        leadId: opts.leadId ?? null,
        recipientUserId: opts.escalationTargetUserId ?? opts.assignedAgentId ?? null,
      });
      console.info(`[notify] Escalation sent to ${opts.escalationTarget} for lead ${opts.leadName} (waiting ${opts.waitingMinutes}min)`);
    }

    if (opts.assignedAgentId) {
      const agent = await getUserById(opts.assignedAgentId);
      if (agent?.email) {
        const leadDeepLink = opts.leadId ? `${APP_URL}/app/lead-link?id=${encodeURIComponent(opts.leadId)}` : null;
        const brokerage = opts.brokerageId ? await getBrokerageById(opts.brokerageId) : null;
        const html = buildLeadEmailHtml({
          variant: "escalation",
          leadName: opts.leadName,
          leadPhone: opts.leadPhone,
          details: opts.assignedAgentName ? [`Assigned to: ${opts.assignedAgentName}`] : [],
          reason: `No agent response in ${opts.waitingMinutes}+ minutes. Please follow up.`,
          leadDeepLink,
          brokerageName: brokerage?.name ?? null,
        });
        await sendEmailIfAllowed({
          userId: opts.assignedAgentId,
          email: agent.email,
          event: "escalation",
          subject: `Escalation: ${opts.leadName} waiting ${opts.waitingMinutes}+ min`,
          html,
          text: message,
        });
      }
    }
  } catch (err) {
    console.warn("[notify] Failed to send escalation notification:", err instanceof Error ? err.message : err);
  }
}

export async function notifyOwnerNewLeadSummary(opts: {
  brokerageId: string;
  brokeragePhone: string;
  leadName: string;
  leadPhone: string;
  source: string;
  sourceDetail?: string;
  budget?: string;
  timeline?: string;
  area?: string;
  intent?: string;
  summary?: string;
  hotReason?: string;
  leadId?: string;
}) {
  try {
    const members = await getAgentsForBrokerage(opts.brokerageId);
    const owner = members.find((m) => m.role === "owner");

    if (!owner?.phone && !owner?.email) {
      console.info(`[notify] No owner contact found for brokerage ${opts.brokerageId}, skipping lead summary`);
      return;
    }

    const isQualified = opts.summary?.startsWith("[QUALIFIED]");
    const isNeedsAction = opts.summary?.startsWith("[NEEDS ATTENTION]");

    let variant: LeadVariant;
    let event: EventType;
    let subjectPrefix: string;
    if (isQualified) {
      variant = "qualified";
      event = "qualified_lead";
      subjectPrefix = "Qualified lead";
    } else if (isNeedsAction) {
      variant = "needs_action";
      event = "escalation";
      subjectPrefix = "Needs attention";
    } else {
      variant = "new_lead";
      event = "new_lead";
      subjectPrefix = "New lead";
    }

    const cleanSummary = opts.summary
      ? humanizeText(opts.summary.replace(/^\[(QUALIFIED|NEEDS ATTENTION)\]\s*/i, "")).slice(0, 120)
      : undefined;
    let claimLink: string | null = null;
    if (opts.leadId && (isQualified || isNeedsAction)) {
      try {
        const claimToken = await createClaimToken(opts.leadId, owner.id);
        claimLink = `${APP_URL}/c/${claimToken}`;
      } catch (err) {
        // Never fall back to the legacy raw lead-id claim URL. If a secure
        // token cannot be created, the message directs the owner to the app.
        console.warn(
          `[notify] Could not create secure owner claim token for lead ${opts.leadId}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }

    const smsBody = buildOwnerLeadSummarySms({
      leadName: opts.leadName,
      leadPhone: opts.leadPhone,
      intent: opts.intent,
      budget: opts.budget,
      timeline: opts.timeline,
      area: opts.area,
      summary: opts.summary,
      hotReason: opts.hotReason,
      claimUrl: claimLink,
    });

    const ownerPrefs = await getUserNotificationPrefs(owner.id);
    const brokerageForChannels = await getBrokerageById(opts.brokerageId);
    const channels = resolveOwnerChannels(
      { id: owner.id, phone: owner.phone, email: owner.email },
      brokerageForChannels,
      event,
      ownerPrefs,
    );

    if (channels.sms.send) {
      const messagingServiceSid = await resolveMessagingServiceSid(opts.brokerageId);
      await sendNotificationSms({
        purpose: "owner_lead_summary",
        to: owner.phone!,
        body: smsBody,
        from: opts.brokeragePhone,
        messagingServiceSid,
        brokerageId: opts.brokerageId,
        recipientUserId: owner.id,
      });
      console.info(`[notify] Owner lead summary SMS sent to ${owner.id} (${owner.phone}) for lead ${opts.leadName}`);
    } else if (channels.sms.reason) {
      await logSkippedNotification({
        leadId: opts.leadId ?? null,
        brokerageId: opts.brokerageId,
        recipientUserId: owner.id,
        recipientPhone: owner.phone ?? null,
        channel: "sms",
        purpose: "owner_lead_summary",
        skipReason: channels.sms.reason,
        body: smsBody,
      });
    }

    if (channels.email.send) {
      const detailLines: string[] = [];
      if (opts.intent) detailLines.push(`Intent: ${opts.intent}`);
      if (opts.budget) detailLines.push(`Budget: ${opts.budget}`);
      if (opts.timeline) detailLines.push(`Timeline: ${opts.timeline}`);
      if (opts.area) detailLines.push(`Area: ${opts.area}`);
      if (cleanSummary) detailLines.push(`Summary: ${cleanSummary}`);
      if (opts.hotReason) detailLines.push(`Hot signal: ${humanizeText(opts.hotReason)}`);

      const leadDeepLink = opts.leadId ? `${APP_URL}/app/lead-link?id=${encodeURIComponent(opts.leadId)}` : `${APP_URL}/app/leads`;
      const html = buildLeadEmailHtml({
        variant,
        leadName: opts.leadName,
        leadPhone: opts.leadPhone,
        details: detailLines,
        leadDeepLink,
        brokerageName: brokerageForChannels?.name ?? null,
      });
      try {
        await sendEmail({
          to: owner.email!,
          subject: `${subjectPrefix}: ${opts.leadName}`,
          html,
          text: smsBody,
          replyTo: EMAIL_SUPPORT,
        });
        console.info(`[notify] Owner lead summary email sent to ${owner.email} for lead ${opts.leadName}`);
      } catch (err) {
        console.warn("[notify] Owner email failed:", err instanceof Error ? err.message : err);
      }
    } else if (channels.email.reason) {
      await logSkippedNotification({
        leadId: opts.leadId ?? null,
        brokerageId: opts.brokerageId,
        recipientUserId: owner.id,
        channel: "email",
        purpose: "owner_lead_summary",
        skipReason: channels.email.reason,
        subject: `${subjectPrefix}: ${opts.leadName}`,
      });
    }
  } catch (err) {
    console.warn("[notify] Failed to send owner lead summary (non-blocking):", err instanceof Error ? err.message : err);
  }
}

async function resolveRecipient(
  agentId: string | null | undefined,
  brokerageId: string | undefined
): Promise<{
  recipientPhone: string | null;
  recipientEmail: string | null;
  recipientId: string | null;
  recipientLabel: string;
}> {
  let recipientPhone: string | null = null;
  let recipientEmail: string | null = null;
  let recipientId: string | null = null;
  let recipientLabel = "unknown";

  if (agentId) {
    const agent = await getUserById(agentId);
    if (agent) {
      recipientPhone = agent.phone ?? null;
      recipientEmail = agent.email ?? null;
      recipientId = agent.id;
      recipientLabel = `agent ${agentId}`;
    }
  }

  if (!recipientPhone && !recipientEmail && brokerageId) {
    const members = await getAgentsForBrokerage(brokerageId);
    const owner = members.find((m) => m.role === "owner");
    if (owner) {
      recipientPhone = owner.phone ?? null;
      recipientEmail = owner.email ?? null;
      recipientId = owner.id;
      recipientLabel = `owner ${owner.id}`;
    }
  }

  return { recipientPhone, recipientEmail, recipientId, recipientLabel };
}
