import { db } from "@/lib/db";
import { users, brokerages } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";
import { renderEmailShell, escapeHtml } from "@/lib/email/shell";
import { createInAppNotification, createInAppNotificationForBrokerage } from "./in-app";
import { sendNotificationSms } from "./sms-delivery-log";
import { getAppUrl } from "@/lib/app-url";

// Default to the marketing apex (leadhandler.ai) — both /login and /signup
// live there. Production deploys can still override with NEXT_PUBLIC_APP_URL.
const APP_URL = getAppUrl();

export async function sendAgentWelcome(opts: {
  agentId: string;
  agentName: string;
  agentEmail: string;
  agentPhone?: string | null;
  brokerageId: string;
  brokerageName: string;
}) {
  // We do not currently mint a Clerk invitation for agents — they create their
  // own Clerk account using the same email we just registered them with, and
  // syncRoleToClerk binds the new Clerk user back to this DB row on first login.
  const signInUrl = `${APP_URL}/login`;
  const signUpUrl = `${APP_URL}/signup`;

  const smsBody = [
    `Welcome to ${opts.brokerageName} on LeadHandler! 🎉`,
    ``,
    `Create your account or sign in to view your assigned leads.`,
    `Use this email when you sign up: ${opts.agentEmail}`,
    ``,
    `Sign up: ${signUpUrl}`,
    `Sign in: ${signInUrl}`,
    ``,
    `You'll receive qualified leads via text — reply CLAIM to claim a lead.`,
    ``,
    `Questions? Reply to this message or contact your broker.`,
  ].join("\n");

  if (opts.agentPhone) {
    const [brokerage] = await db
      .select({
        twilioFromNumber: brokerages.twilioFromNumber,
        twilioMessagingServiceSid: brokerages.twilioMessagingServiceSid,
      })
      .from(brokerages)
      .where(eq(brokerages.id, opts.brokerageId))
      .limit(1);

    if (brokerage?.twilioFromNumber || brokerage?.twilioMessagingServiceSid) {
      try {
        await sendNotificationSms({
          purpose: "agent_welcome",
          to: opts.agentPhone,
          body: smsBody,
          from: brokerage.twilioFromNumber ?? undefined,
          messagingServiceSid: brokerage.twilioMessagingServiceSid ?? null,
          brokerageId: opts.brokerageId,
          recipientUserId: opts.agentId,
        });
        console.info(`[comms] Welcome SMS sent to agent ${opts.agentId}`);
      } catch (err) {
        console.error("[comms] Failed to send welcome SMS:", err);
      }
    }
  }

  const emailHtml = buildWelcomeEmailHtml({
    agentName: opts.agentName,
    agentEmail: opts.agentEmail,
    brokerageName: opts.brokerageName,
    signInUrl,
    signUpUrl,
  });

  try {
    await sendEmail({
      to: opts.agentEmail,
      subject: `Welcome to ${opts.brokerageName} on LeadHandler`,
      html: emailHtml,
      text: `Welcome to ${opts.brokerageName} on LeadHandler! Create your account or sign in to view your assigned leads. Use this email when you sign up: ${opts.agentEmail}. Sign up: ${signUpUrl}  Sign in: ${signInUrl}`,
      replyTo: EMAIL_SUPPORT,
    });
    console.info(`[comms] Welcome email sent to ${opts.agentEmail}`);
  } catch (err) {
    console.error("[comms] Failed to send welcome email:", err);
  }

  createInAppNotification({
    userId: opts.agentId,
    brokerageId: opts.brokerageId,
    type: "agent_welcome",
    title: `Welcome to ${opts.brokerageName}!`,
    body: "You'll receive lead notifications via SMS. Reply CLAIM to claim leads.",
  }).catch((e) => console.warn("[comms] Failed to create agent welcome in-app notification:", e instanceof Error ? e.message : e));
}

export async function sendBrokerLaunchNotification(brokerageId: string) {
  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (!brokerage) return;

  const members = await db
    .select()
    .from(users)
    .where(eq(users.brokerageId, brokerageId));
  const owner = members.find((m) => m.role === "owner");

  if (!owner) return;

  await db
    .update(brokerages)
    .set({ launchedAt: new Date(), updatedAt: new Date() })
    .where(eq(brokerages.id, brokerageId));

  const dashUrl = `${APP_URL}/app/dashboard`;

  if (owner.phone && (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)) {
    try {
      await sendNotificationSms({
        purpose: "broker_launch",
        to: owner.phone,
        body: [
          `🚀 You're Live on LeadHandler!`,
          ``,
          `${brokerage.name} is now set up and ready to receive leads.`,
          ``,
          `✅ Phone number provisioned`,
          `✅ Team members added`,
          `✅ Routing configured`,
          ``,
          `For the next 48 hours, you'll get notified of every event so you can see the system in action.`,
          ``,
          `View your dashboard: ${dashUrl}`,
        ].join("\n"),
        from: brokerage.twilioFromNumber ?? undefined,
        messagingServiceSid: brokerage.twilioMessagingServiceSid,
        brokerageId,
        recipientUserId: owner.id,
      });
    } catch (err) {
      console.error("[comms] Failed to send launch SMS:", err);
    }
  }

  const emailHtml = buildLaunchEmailHtml({
    brokerageName: brokerage.name,
    dashUrl,
  });

  try {
    await sendEmail({
      to: owner.email,
      subject: `${brokerage.name} is live on LeadHandler`,
      html: emailHtml,
      text: `${brokerage.name} is now live on LeadHandler! View your dashboard: ${dashUrl}`,
      replyTo: EMAIL_SUPPORT,
    });
  } catch (err) {
    console.error("[comms] Failed to send launch email:", err);
  }

  createInAppNotification({
    userId: owner.id,
    brokerageId,
    type: "launch",
    title: "You're Live on LeadHandler!",
    body: "Your brokerage is set up and ready to receive leads. For the next 48 hours, you'll receive enhanced notifications.",
  }).catch((e) => console.warn("[comms] Failed to create launch in-app notification:", e instanceof Error ? e.message : e));
}

export async function sendLaunchAnnouncementToAgents(brokerageId: string, message?: string) {
  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (!brokerage?.twilioFromNumber && !brokerage?.twilioMessagingServiceSid) return { sent: 0 };

  const agents = await db
    .select()
    .from(users)
    .where(eq(users.brokerageId, brokerageId));

  const activeAgents = agents.filter((a) => a.isActive && a.role !== "owner" && a.phone);

  const defaultMessage = [
    `📢 ${brokerage.name} is now using LeadHandler!`,
    ``,
    `You'll start receiving qualified leads via text. When you get a lead notification, reply CLAIM to claim it. First to reply gets it!`,
    ``,
    `Sign in: ${APP_URL}/login`,
    ``,
    `Questions? Reply to this message.`,
  ].join("\n");

  const body = message || defaultMessage;
  let sent = 0;

  for (const agent of activeAgents) {
    try {
      await sendNotificationSms({
        purpose: "launch_announcement",
        to: agent.phone!,
        body,
        from: brokerage.twilioFromNumber ?? undefined,
        messagingServiceSid: brokerage.twilioMessagingServiceSid,
        brokerageId,
        recipientUserId: agent.id,
      });
      sent++;
    } catch (err) {
      console.error(`[comms] Failed to send launch announcement to agent ${agent.id}:`, err);
    }
  }

  createInAppNotificationForBrokerage({
    brokerageId,
    type: "launch",
    title: "Launch announcement sent",
    body: `${brokerage.name} launch announcement sent to ${sent} agents.`,
  }).catch((e) => console.warn("[comms] Failed to create launch announcement in-app notification:", e instanceof Error ? e.message : e));

  return { sent };
}

export function isTrustModePeriod(launchedAt: Date | null): boolean {
  if (!launchedAt) return false;
  const hoursSinceLaunch = (Date.now() - launchedAt.getTime()) / (1000 * 60 * 60);
  return hoursSinceLaunch < 48;
}

function buildWelcomeEmailHtml(opts: {
  agentName: string;
  agentEmail: string;
  brokerageName: string;
  signInUrl: string;
  signUpUrl: string;
}): string {
  const body = `
    <p style="margin: 0 0 12px; color: #475569; font-size: 15px; line-height: 1.6;">
      ${escapeHtml(opts.brokerageName)} has added you to LeadHandler.
      <strong>Create your account or sign in to view your assigned leads.</strong>
    </p>
    <div style="background: #fef3c7; border-left: 3px solid #d97706; padding: 12px 16px; margin-bottom: 20px; font-size: 13px; color: #78350f; border-radius: 4px;">
      When you sign up, use this email so we can link your account: <strong>${escapeHtml(opts.agentEmail)}</strong>
    </div>
    <div style="background: #f8fafc; border-left: 3px solid #0f172a; padding: 16px 20px; margin-bottom: 24px; border-radius: 4px;">
      <p style="margin: 0 0 8px; color: #1e293b; font-size: 14px;"><strong>1.</strong> You'll receive qualified leads via SMS</p>
      <p style="margin: 0 0 8px; color: #1e293b; font-size: 14px;"><strong>2.</strong> Reply CLAIM to claim leads sent to you</p>
      <p style="margin: 0 0 8px; color: #1e293b; font-size: 14px;"><strong>3.</strong> First to claim gets the lead</p>
      <p style="margin: 0; color: #1e293b; font-size: 14px;"><strong>4.</strong> Use the dashboard to view conversations and manage leads</p>
    </div>
    <div>
      <a href="${opts.signInUrl}" style="display: inline-block; background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-size: 14px; font-weight: 600; margin-left: 8px;">Sign in</a>
    </div>
  `;
  return renderEmailShell({
    preheader: `Create your LeadHandler account to start receiving leads from ${opts.brokerageName}.`,
    headerLabel: "Welcome",
    eyebrow: "Welcome to the team",
    title: `Hi ${opts.agentName}!`,
    body,
    cta: { label: "Create your account", href: opts.signUpUrl },
    footer: { kind: "brokerage", brokerageName: opts.brokerageName },
  });
}

function buildLaunchEmailHtml(opts: { brokerageName: string; dashUrl: string }): string {
  // PRESERVED EXACTLY: the ✅ checklist and the Trust Mode Active callout
  // are part of the launch experience and must not be redesigned.
  const body = `
    <p style="margin: 0 0 20px; color: #475569; font-size: 15px; line-height: 1.6;">
      Your brokerage is set up and ready to receive leads. Here's what happens next:
    </p>
    <div style="background: #f8fafc; border-left: 3px solid #16a34a; padding: 16px 20px; margin-bottom: 24px; border-radius: 4px;">
      <p style="margin: 0 0 8px; color: #1e293b; font-size: 14px;">✅ Phone number provisioned</p>
      <p style="margin: 0 0 8px; color: #1e293b; font-size: 14px;">✅ Team members configured</p>
      <p style="margin: 0 0 8px; color: #1e293b; font-size: 14px;">✅ Lead routing active</p>
      <p style="margin: 0; color: #1e293b; font-size: 14px;">✅ AI qualification ready</p>
    </div>
    <div style="background: #eff6ff; border-left: 3px solid #3b82f6; padding: 16px 20px; margin-bottom: 24px; border-radius: 4px;">
      <p style="margin: 0; color: #1e40ad; font-size: 14px; font-weight: 600;">Trust Mode Active</p>
      <p style="margin: 4px 0 0; color: #1e40ad; font-size: 13px;">For the next 48 hours, you'll receive notifications for every event so you can see the system in action. After that, we'll scale back to essentials only.</p>
    </div>
  `;
  return renderEmailShell({
    preheader: `${opts.brokerageName} is live on LeadHandler.`,
    headerLabel: "Launch Day",
    eyebrow: "You're live",
    title: `🚀 ${opts.brokerageName} is Live!`,
    body,
    cta: { label: "View Dashboard", href: opts.dashUrl },
    footer: { kind: "brokerage", brokerageName: opts.brokerageName },
  });
}
