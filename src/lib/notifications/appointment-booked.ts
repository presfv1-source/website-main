import { db } from "@/lib/db";
import { leads, users, brokerages, notificationLogs } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";
import { renderEmailShell, detailBox, calloutBox } from "@/lib/email/shell";
import { formatPhone, formatSmsInlineLink } from "@/lib/sms/formatters";
import { sendNotificationSms } from "./sms-delivery-log";
import { createInAppNotification } from "./in-app";
import { getUserNotificationPrefs, shouldNotify, resolveOwnerChannels } from "./preferences";
import { logSkippedNotification } from "./log-skip";

import { getAppUrl } from "@/lib/app-url";

const APP_URL = getAppUrl();

export async function notifyAppointmentBooked(opts: {
  leadId: string;
  preferredTime?: string | null;
  commitmentDetail?: string | null;
}): Promise<void> {
  try {
    const [lead] = await db
      .select()
      .from(leads)
      .where(eq(leads.id, opts.leadId))
      .limit(1);

    if (!lead) {
      console.warn(`[appointment-booked] Lead ${opts.leadId} not found`);
      return;
    }

    const existingMeta = (lead.metadata as Record<string, unknown>) ?? {};
    if (existingMeta.appointmentBookedNotifiedAt) {
      console.info(`[appointment-booked] Already notified for lead ${opts.leadId}`);
      return;
    }

    const claimedAt = new Date().toISOString();
    const claimResult = await db
      .update(leads)
      .set({
        metadata: sql`COALESCE(${leads.metadata}, '{}'::jsonb) || ${sql.raw(`'${JSON.stringify({ appointmentBookedNotifiedAt: claimedAt })}'::jsonb`)}`,
        updatedAt: new Date(),
      })
      .where(
        sql`${leads.id} = ${opts.leadId} AND (${leads.metadata} IS NULL OR ${leads.metadata}->>'appointmentBookedNotifiedAt' IS NULL)`
      )
      .returning({ id: leads.id });

    if (claimResult.length === 0) {
      console.info(`[appointment-booked] Lost claim race for lead ${opts.leadId}`);
      return;
    }

    const [brokerage] = await db
      .select()
      .from(brokerages)
      .where(eq(brokerages.id, lead.brokerageId))
      .limit(1);

    if (!brokerage) {
      console.warn(`[appointment-booked] Brokerage not found for lead ${opts.leadId}`);
      return;
    }

    const members = await db
      .select()
      .from(users)
      .where(eq(users.brokerageId, brokerage.id));

    const owner = members.find((m) => m.role === "owner");
    const assignedAgent = lead.assignedAgentId
      ? members.find((m) => m.id === lead.assignedAgentId) ?? null
      : null;

    const leadLink = `${APP_URL}/app/lead-link?id=${encodeURIComponent(lead.id)}`;
    const leadSmsLink = formatSmsInlineLink(leadLink);
    const leadName = lead.name ?? formatPhone(lead.phone);
    const prettyPhone = formatPhone(lead.phone);

    const meta = (lead.metadata as Record<string, unknown>) ?? {};
    const preferredTime =
      opts.preferredTime ??
      (typeof meta.preferredTime === "string" ? (meta.preferredTime as string) : null);
    const detail =
      opts.commitmentDetail ??
      (typeof meta.commitmentDetail === "string" ? (meta.commitmentDetail as string) : null);

    const whenLine = preferredTime
      ? `When: ${preferredTime.includes("AM") || preferredTime.includes("PM") ? preferredTime : `the ${preferredTime}`}`
      : detail
        ? `Note: ${detail}`
        : null;

    const summaryLines = [
      lead.budget ? `Budget: ${lead.budget}` : null,
      lead.timeline ? `Timeline: ${lead.timeline}` : null,
      lead.propertyInterest ? `Area: ${lead.propertyInterest}` : null,
    ].filter(Boolean) as string[];

    const smsBody = [
      `Appointment booked`,
      `${leadName} - ${prettyPhone}`,
      whenLine,
      summaryLines.length > 0 ? summaryLines.join(" | ") : null,
      ``,
      `Open lead: ${leadSmsLink}`,
    ]
      .filter(Boolean)
      .join("\n");

    const emailHtml = buildAppointmentEmailHtml({
      leadName,
      leadPhone: prettyPhone,
      whenLine,
      summaryLines,
      leadDeepLink: leadLink,
      brokerageName: brokerage.name,
    });

    const emailText = [
      `Appointment booked!`,
      `${leadName} (${prettyPhone})`,
      whenLine ? `Scheduled follow-up: ${whenLine.replace(/^When:\s*/i, "")}` : null,
      ...summaryLines,
      ``,
      `Open lead: ${leadLink}`,
    ]
      .filter(Boolean)
      .join("\n");

    const subject = `Callback scheduled: ${leadName}`;

    const recipients: Array<{ user: typeof users.$inferSelect; label: string }> = [];
    if (assignedAgent) recipients.push({ user: assignedAgent, label: "assigned agent" });
    if (owner && owner.id !== assignedAgent?.id) recipients.push({ user: owner, label: "owner" });

    if (recipients.length === 0) {
      console.info(`[appointment-booked] No recipients for lead ${opts.leadId}`);
      return;
    }

    for (const { user, label } of recipients) {
      const prefs = await getUserNotificationPrefs(user.id);
      const isOwner = label === "owner";
      const channels = isOwner
        ? resolveOwnerChannels(user, brokerage, "appointment_booked", prefs)
        : null;

      const smsAllowed = channels
        ? channels.sms.send
        : !!((brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid) && user.phone && shouldNotify(prefs, "appointment_booked", "sms"));
      const emailAllowed = channels
        ? channels.email.send
        : !!(user.email && shouldNotify(prefs, "appointment_booked", "email"));

      if (smsAllowed) {
        try {
          await sendNotificationSms({
            purpose: "appointment_booked",
            to: user.phone!,
            body: smsBody,
            from: brokerage.twilioFromNumber ?? undefined,
            messagingServiceSid: brokerage.twilioMessagingServiceSid,
            brokerageId: brokerage.id,
            leadId: lead.id,
            recipientUserId: user.id,
          });
          console.info(`[appointment-booked] SMS sent to ${label} ${user.id} for lead ${lead.id}`);
        } catch (err) {
          console.error(`[appointment-booked] SMS to ${label} failed:`, err);
        }
      } else {
        // Record every skip. The owner path carries a structured reason from
        // resolveOwnerChannels; the agent path (channels === null) has to
        // derive one from the same predicate that gated `smsAllowed` so a
        // missing phone / disabled channel / no sending number is auditable in
        // notification_logs instead of vanishing silently.
        const skipReason =
          channels?.sms.reason ??
          (!(brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)
            ? "no_sending_channel"
            : !user.phone
              ? "agent_missing_phone"
              : "channel_disabled_by_pref");
        await logSkippedNotification({
          leadId: lead.id,
          brokerageId: brokerage.id,
          recipientUserId: user.id,
          recipientPhone: user.phone ?? null,
          channel: "sms",
          purpose: "appointment_booked",
          skipReason,
          body: smsBody,
        });
      }

      if (emailAllowed) {
        try {
          const result = await sendEmail({
            to: user.email!,
            subject,
            html: emailHtml,
            text: emailText,
            replyTo: EMAIL_SUPPORT,
          });
          await db.insert(notificationLogs).values({
            leadId: lead.id,
            brokerageId: brokerage.id,
            recipientUserId: user.id,
            purpose: "appointment_booked",
            channel: "email",
            status: result ? "sent" : "failed",
            errorMessage: result ? null : "sendEmail returned null",
            subject,
            body: emailHtml,
          }).catch(() => {});
          console.info(`[appointment-booked] Email ${result ? "sent" : "failed"} to ${label} ${user.email} for lead ${lead.id}`);
        } catch (err) {
          console.error(`[appointment-booked] Email to ${label} failed:`, err);
          await db.insert(notificationLogs).values({
            leadId: lead.id,
            brokerageId: brokerage.id,
            recipientUserId: user.id,
            purpose: "appointment_booked",
            channel: "email",
            status: "failed",
            errorMessage: err instanceof Error ? err.message : String(err),
            subject,
            body: emailHtml,
          }).catch(() => {});
        }
      } else if (channels?.email.reason) {
        await logSkippedNotification({
          leadId: lead.id,
          brokerageId: brokerage.id,
          recipientUserId: user.id,
          channel: "email",
          purpose: "appointment_booked",
          skipReason: channels.email.reason,
          subject,
        });
      }

      if (shouldNotify(prefs, "appointment_booked", "in_app")) {
        createInAppNotification({
          userId: user.id,
          brokerageId: brokerage.id,
          type: "appointment_booked",
          title: `Appointment booked: ${leadName}`,
          body: whenLine ?? "Callback scheduled. Open the lead for details.",
          leadId: lead.id,
        }).catch(() => {});
      }
    }

  } catch (err) {
    console.error("[appointment-booked] Unexpected failure:", err);
  }
}

function buildAppointmentEmailHtml(opts: {
  leadName: string;
  leadPhone: string;
  whenLine: string | null;
  summaryLines: string[];
  leadDeepLink: string;
  brokerageName: string;
}): string {
  const whenBlock = opts.whenLine
    ? calloutBox({
        accent: "success",
        label: "Scheduled follow-up",
        text: opts.whenLine.replace(/^When:\s*/i, ""),
      })
    : "";

  const detailHtml =
    opts.summaryLines.length > 0
      ? detailBox({
          accent: "success",
          rows: opts.summaryLines.map((line) => {
            const [label, ...rest] = line.split(":");
            return { label: label.trim(), value: rest.join(":").trim() };
          }),
        })
      : "";

  const body = `${whenBlock}${detailHtml}`;

  return renderEmailShell({
    variant: "success",
    preheader: `Callback scheduled with ${opts.leadName}${opts.whenLine ? ` - ${opts.whenLine}` : ""}`,
    headerLabel: "Callback Scheduled",
    eyebrow: "Callback scheduled",
    title: opts.leadName,
    subtitle: opts.leadPhone,
    body,
    cta: { label: "Open Lead", href: opts.leadDeepLink },
    footer: { kind: "brokerage", brokerageName: opts.brokerageName },
  });
}
