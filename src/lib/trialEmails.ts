import { sendEmail, EMAIL_SUPPORT } from "./email";
import { renderEmailShell, calloutBox } from "./email/shell";

const BRAND = "LeadHandler";
const APP_URL = "https://leadhandler.ai";

function trialFooter(): { kind: "canspam"; settingsUrl: string } {
  return { kind: "canspam", settingsUrl: `${APP_URL}/app/settings` };
}

export async function sendTrialDay3Email(to: string, brokerageName: string) {
  const body = `
    <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 20px;">
      You're 3 days into your trial. Here's a quick tip to get the most out of LeadHandler:
    </p>
    ${calloutBox({
      accent: "default",
      label: "Connect your lead sources",
      text: "Use your lead intake link to start sending leads into LeadHandler from your website, CRM, or ad platforms. Every lead gets an instant AI-powered text reply.",
    })}
    <p style="color: #94a3b8; font-size: 13px; margin: 16px 0 0;">
      Questions? Reply to this email — we read every one.
    </p>
  `;

  const html = renderEmailShell({
    preheader: `How's your first 3 days, ${brokerageName}?`,
    headerLabel: "Trial · Day 3",
    eyebrow: "Trial check-in",
    title: `How's it going, ${brokerageName}?`,
    body,
    cta: { label: "View Lead Intake Setup", href: `${APP_URL}/app/settings` },
    footer: trialFooter(),
  });

  return sendEmail({
    to,
    subject: `Day 3: Getting started with ${BRAND}`,
    html,
    replyTo: EMAIL_SUPPORT,
  });
}

export async function sendTrialDay7Email(
  to: string,
  brokerageName: string,
  leadCount: number,
  qualifiedCount: number
) {
  const hasActivity = leadCount > 0;

  const statsTable = hasActivity
    ? `
    <table style="width: 100%; border-collapse: separate; border-spacing: 6px 0; margin-bottom: 20px;">
      <tr>
        <td style="width: 50%; background: #f8fafc; border-radius: 8px; padding: 16px; text-align: center;">
          <p style="margin: 0; font-size: 28px; font-weight: 700; color: #0f172a;">${leadCount}</p>
          <p style="margin: 4px 0 0; font-size: 12px; color: #94a3b8;">Leads Received</p>
        </td>
        <td style="width: 50%; background: #f8fafc; border-radius: 8px; padding: 16px; text-align: center;">
          <p style="margin: 0; font-size: 28px; font-weight: 700; color: #16a34a;">${qualifiedCount}</p>
          <p style="margin: 4px 0 0; font-size: 12px; color: #94a3b8;">Qualified</p>
        </td>
      </tr>
    </table>
  `
    : "";

  const body = `
    <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 20px;">
      ${
        hasActivity
          ? `Nice work, ${brokerageName}. Here's what happened in your first week:`
          : `${brokerageName}, you still have 7 days left in your trial. Send in some leads and see how the AI qualifies them.`
      }
    </p>
    ${statsTable}
    <p style="color: #94a3b8; font-size: 13px; margin: 16px 0 0;">
      Your trial runs for 7 more days. No charge until it ends.
    </p>
  `;

  const html = renderEmailShell({
    preheader: hasActivity
      ? `${leadCount} lead${leadCount !== 1 ? "s" : ""} this week with ${BRAND}`
      : `Send your first leads to ${BRAND}`,
    headerLabel: "Trial · Week 1",
    eyebrow: "Trial check-in",
    title: `Your first week with ${BRAND}`,
    body,
    cta: { label: "View Dashboard", href: `${APP_URL}/app/dashboard` },
    footer: trialFooter(),
  });

  return sendEmail({
    to,
    subject: hasActivity
      ? `Week 1: ${leadCount} lead${leadCount !== 1 ? "s" : ""} qualified`
      : `Week 1: ${BRAND} is ready when you are`,
    html,
    replyTo: EMAIL_SUPPORT,
  });
}

export async function sendTrialDay10Email(to: string, brokerageName: string) {
  const body = `
    <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 20px;">
      ${brokerageName}, your trial ends in 4 days. LeadHandler Pro is built as one complete brokerage plan.
    </p>
    <div style="background: #0f172a; border-radius: 12px; padding: 20px; margin-bottom: 20px;">
      <p style="color: white; font-size: 16px; font-weight: 700; margin: 0 0 4px;">LeadHandler Pro</p>
      <p style="color: white; font-size: 24px; font-weight: 700; margin: 0 0 8px;">$2,000<span style="font-size: 14px; font-weight: 400; color: #cbd5e1;">/mo base</span></p>
      <p style="color: #cbd5e1; font-size: 12px; margin: 0; line-height: 1.4;">Includes 5 agent seats. Additional agents are $397/mo each.</p>
    </div>
    <p style="color: #94a3b8; font-size: 13px; margin: 16px 0 0;">
      No action needed if you want to continue — your card on file will be charged when the trial ends.
    </p>
  `;

  const html = renderEmailShell({
    preheader: `4 days left on your ${BRAND} trial`,
    headerLabel: "Trial · 4 Days Left",
    eyebrow: "Choose your plan",
    title: "4 days left on your trial",
    body,
    cta: { label: "Choose Your Plan", href: `${APP_URL}/app/billing` },
    footer: trialFooter(),
  });

  return sendEmail({
    to,
    subject: "4 days left — choose your plan",
    html,
    replyTo: EMAIL_SUPPORT,
  });
}

export async function sendTrialDay12Email(to: string, brokerageName: string, chargeDate: string) {
  const body = `
    <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 16px;">
      ${brokerageName}, your free trial ends on <strong>${chargeDate}</strong>.
      Your card will be charged for your selected plan on that date.
    </p>
    <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 16px;">
      If you'd like to cancel or change plans, you can do that from your billing page before the trial ends.
    </p>
    <p style="color: #94a3b8; font-size: 13px; margin: 8px 0 0;">
      Questions? Reply to this email anytime.
    </p>
  `;

  const html = renderEmailShell({
    preheader: `Your ${BRAND} trial ends on ${chargeDate}`,
    headerLabel: "Trial · 2 Days Left",
    eyebrow: "Trial ending soon",
    title: "Trial ends in 2 days",
    body,
    cta: { label: "Manage Billing", href: `${APP_URL}/app/billing` },
    footer: trialFooter(),
  });

  return sendEmail({
    to,
    subject: `Trial ends in 2 days — ${chargeDate}`,
    html,
    replyTo: EMAIL_SUPPORT,
  });
}

export async function sendTrialExpiredEmail(to: string, brokerageName: string) {
  const body = `
    <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 16px;">
      ${brokerageName}, your 14-day ${BRAND} trial is over.
      Your leads, conversations, and settings are all saved — just pick a plan to reactivate.
    </p>
    ${calloutBox({
      accent: "default",
      label: "What you'll keep",
      text: "All your lead data and conversations · Agent and routing configuration · Your dedicated business texting number",
    })}
    <p style="color: #94a3b8; font-size: 13px; margin: 16px 0 0;">
      Need help? Contact us at <a href="mailto:support@leadhandler.ai" style="color: #64748b;">support@leadhandler.ai</a>
    </p>
  `;

  const html = renderEmailShell({
    preheader: `Reactivate ${BRAND} anytime — your data is saved.`,
    headerLabel: "Trial Ended",
    eyebrow: "Trial expired",
    title: "Your trial has ended",
    body,
    cta: { label: "Reactivate Now", href: `${APP_URL}/app/billing` },
    footer: trialFooter(),
  });

  return sendEmail({
    to,
    subject: `Your ${BRAND} trial has ended — reactivate anytime`,
    html,
    replyTo: EMAIL_SUPPORT,
  });
}
