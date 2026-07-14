import { Resend } from "resend";
import {
  renderEmailShell,
  calloutBox,
  recommendedActionForTwilioError,
  formatBrokerageTimestamp,
  leadDeepLink,
  escapeHtml,
} from "@/lib/email/shell";
import { formatPhone } from "@/lib/sms/formatters";
import { humanizeText, containsTechnicalCode } from "@/lib/humanize-status";

let connectionSettings: any;

async function getCredentials() {
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY
    ? "repl " + process.env.REPL_IDENTITY
    : process.env.WEB_REPL_RENEWAL
      ? "depl " + process.env.WEB_REPL_RENEWAL
      : null;

  if (!xReplitToken) {
    throw new Error("X_REPLIT_TOKEN not found for repl/depl");
  }

  connectionSettings = await fetch(
    "https://" + hostname + "/api/v2/connection?include_secrets=true&connector_names=resend",
    {
      headers: {
        Accept: "application/json",
        X_REPLIT_TOKEN: xReplitToken,
      },
    }
  )
    .then((res) => res.json())
    .then((data) => data.items?.[0]);

  if (!connectionSettings || !connectionSettings.settings.api_key) {
    throw new Error("Resend not connected");
  }
  return {
    apiKey: connectionSettings.settings.api_key,
    fromEmail: connectionSettings.settings.from_email,
  };
}

async function getResendClient() {
  const { apiKey, fromEmail } = await getCredentials();
  return {
    client: new Resend(apiKey),
    fromEmail,
  };
}

// Default From address: prefer the verified address from the Resend
// connector (set in the Replit Resend integration). The hardcoded
// fallback is only used if the connector hasn't been configured.
export const EMAIL_FROM_FALLBACK = "LeadHandler <support@leadhandler.ai>";
export const EMAIL_SUPPORT = "support@leadhandler.ai";
export const EMAIL_FOUNDER = "preston@leadhandler.ai";

// Kept as an alias for backwards-compatibility; do NOT rely on this for
// the actual From — use the connector's verified from_email at send time.
export const EMAIL_FROM_DEFAULT = EMAIL_FROM_FALLBACK;

export async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
  attachments?: { filename: string; content: string }[];
}): Promise<{ id: string } | null> {
  try {
    const { client, fromEmail } = await getResendClient();
    // Always default to the verified Resend from_email; only honor the
    // caller's `from` if it's explicitly provided (and assumed verified).
    const from = opts.from || fromEmail || EMAIL_FROM_FALLBACK;
    const result = await client.emails.send({
      from,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
      ...(opts.attachments?.length ? {
        attachments: opts.attachments.map((a) => ({
          filename: a.filename,
          content: Buffer.from(a.content, "base64"),
        })),
      } : {}),
    });
    if (result.error) {
      console.error("[email] Resend error:", result.error);
      return null;
    }
    return result.data;
  } catch (err) {
    console.error("[email] Failed to send:", err);
    return null;
  }
}

const alertCooldowns = new Map<string, { count: number; firstAt: number; lastAlertAt: number }>();
const ALERT_WINDOW_MS = 5 * 60 * 1000;
const ALERT_THRESHOLD = 3;
const ALERT_COOLDOWN_MS = 15 * 60 * 1000;

export interface InternalAlertOpts {
  immediate?: boolean;
  /** Twilio error code, when the alert is about an SMS delivery failure. */
  twilioErrorCode?: string | number | null;
  /** Lead ID — when present we render a tappable "Open Lead" CTA. */
  leadId?: string | null;
}

export async function sendInternalAlert(
  subject: string,
  body: string,
  opts?: InternalAlertOpts
): Promise<void> {
  if (!opts?.immediate) {
    const key = subject;
    const now = Date.now();
    const tracker = alertCooldowns.get(key);

    if (tracker) {
      if (now - tracker.lastAlertAt < ALERT_COOLDOWN_MS) {
        tracker.count++;
        console.warn(`[email] Alert suppressed (cooldown): "${subject}" — ${tracker.count} occurrences`);
        return;
      }

      if (now - tracker.firstAt > ALERT_WINDOW_MS) {
        alertCooldowns.set(key, { count: 1, firstAt: now, lastAlertAt: 0 });
        return;
      }

      tracker.count++;
      if (tracker.count < ALERT_THRESHOLD) {
        return;
      }

      body = `${body}\n\n⚠ This alert fired ${tracker.count} times in the last ${Math.round((now - tracker.firstAt) / 60000)} minutes.`;
      tracker.lastAlertAt = now;
    } else {
      alertCooldowns.set(key, { count: 1, firstAt: now, lastAlertAt: 0 });
      return;
    }
  }

  try {
    await sendEmail({
      to: EMAIL_FOUNDER,
      subject: `[LeadHandler Ops] ${truncateSubject(subject)}`,
      html: buildInternalAlertHtml(subject, body, opts),
      text: `${subject}\n\n${body}`,
    });
  } catch (err) {
    console.error("[email] Internal alert failed:", err);
  }
}

function truncateSubject(s: string, max = 60): string {
  // Account for the "[LeadHandler Ops] " prefix (18 chars).
  const room = Math.max(20, max - 18);
  return s.length <= room ? s : s.slice(0, room - 1).trimEnd() + "…";
}

function buildInternalAlertHtml(
  subject: string,
  body: string,
  opts?: InternalAlertOpts,
): string {
  const timestamp = formatBrokerageTimestamp(new Date(), "America/Chicago");
  const recommended = opts?.twilioErrorCode != null
    ? recommendedActionForTwilioError(opts.twilioErrorCode)
    : null;

  // Internal ops alerts may legitimately contain raw codes for debugging, but
  // lead with a plain-English sentence and keep the raw code as a final
  // "Ref:" line only when the source actually carried a technical code.
  const techSource = containsTechnicalCode(subject)
    ? subject
    : containsTechnicalCode(body)
      ? body
      : null;
  const humanLead = humanizeText(subject);
  const showHumanLead =
    techSource != null && humanLead && humanLead !== subject.trim();
  const rawRef = techSource ? techSource.trim() : null;

  const bodyHtml = [
    `<p style="margin: 0 0 16px; color: #64748b; font-size: 12px;">${escapeHtml(timestamp)}</p>`,
    showHumanLead
      ? `<p style="margin: 0 0 16px; color: #0f172a; font-size: 15px;">${escapeHtml(humanLead)}</p>`
      : "",
    calloutBox({ accent: "ops", text: body }),
    recommended
      ? `<p style="margin: 0 0 8px; color: #0f172a; font-size: 14px;"><strong>Recommended action:</strong> ${escapeHtml(recommended)}</p>`
      : "",
    rawRef
      ? `<p style="margin: 16px 0 0; color: #94a3b8; font-size: 12px; font-family: ui-monospace, monospace;">Ref: ${escapeHtml(rawRef)}</p>`
      : "",
  ].join("");

  return renderEmailShell({
    variant: "ops",
    preheader: `Ops alert: ${subject}`.slice(0, 120),
    headerLabel: "OPS ALERT",
    eyebrow: "Internal alert",
    title: subject,
    body: bodyHtml,
    cta: opts?.leadId ? { label: "Open Lead", href: leadDeepLink(opts.leadId) } : undefined,
    footer: { kind: "internal" },
  });
}

interface DigestStats {
  brokerageName: string;
  newLeads: number;
  qualifiedLeads: number;
  convertedLeads: number;
  totalActive: number;
  sourceBreakdown: { source: string; count: number }[];
  topAgents: { agentName: string | null; agentEmail: string; leadsHandled: number }[];
}

function sourceRows(sources: { source: string; count: number }[]): string {
  if (sources.length === 0) return '<p style="margin: 0; color: #94a3b8; font-size: 13px;">No lead sources this period</p>';
  return sources
    .map(
      (s) =>
        `<tr><td style="padding: 4px 0; color: #111111; font-size: 13px;">${escapeHtml(s.source)}</td><td style="padding: 4px 0; color: #6a6a6a; font-size: 13px; text-align: right;">${s.count}</td></tr>`
    )
    .join("");
}

function agentRows(agents: { agentName: string | null; agentEmail: string; leadsHandled: number }[]): string {
  const active = agents.filter((a) => a.leadsHandled > 0);
  if (active.length === 0) return "";
  return `
    <h3 style="color: #0f172a; font-size: 13px; font-weight: 600; margin: 16px 0 8px;">Top Agents</h3>
    <table style="width: 100%; border-collapse: collapse;">
      ${active
        .map(
          (a) =>
            `<tr><td style="padding: 4px 0; color: #111111; font-size: 13px;">${escapeHtml(a.agentName || a.agentEmail)}</td><td style="padding: 4px 0; color: #6a6a6a; font-size: 13px; text-align: right;">${a.leadsHandled} leads</td></tr>`
        )
        .join("")}
    </table>`;
}

export function dailyDigestEmailHtml(stats: DigestStats): string {
  const body = `
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
      <tr>
        <td style="width: 33%; text-align: center; padding: 14px 8px; background: #f8fafc; border-radius: 8px 0 0 8px;">
          <div style="font-size: 26px; font-weight: 700; color: #0f172a;">${stats.newLeads}</div>
          <div style="font-size: 11px; color: #94a3b8; margin-top: 2px;">New Leads</div>
        </td>
        <td style="width: 33%; text-align: center; padding: 14px 8px; background: #f8fafc;">
          <div style="font-size: 26px; font-weight: 700; color: #16a34a;">${stats.qualifiedLeads}</div>
          <div style="font-size: 11px; color: #94a3b8; margin-top: 2px;">Qualified</div>
        </td>
        <td style="width: 33%; text-align: center; padding: 14px 8px; background: #f8fafc; border-radius: 0 8px 8px 0;">
          <div style="font-size: 26px; font-weight: 700; color: #0f172a;">${stats.totalActive}</div>
          <div style="font-size: 11px; color: #94a3b8; margin-top: 2px;">Active</div>
        </td>
      </tr>
    </table>
    <h3 style="color: #0f172a; font-size: 13px; font-weight: 600; margin: 0 0 8px;">Lead Sources</h3>
    <table style="width: 100%; border-collapse: collapse; margin-bottom: 8px;">${sourceRows(stats.sourceBreakdown)}</table>
    ${agentRows(stats.topAgents)}
  `;

  return renderEmailShell({
    preheader: `${stats.newLeads} new lead${stats.newLeads === 1 ? "" : "s"} yesterday for ${stats.brokerageName}`,
    headerLabel: "Daily Digest",
    eyebrow: "Yesterday's activity",
    title: stats.brokerageName,
    body,
    cta: { label: "View Dashboard", href: `${getAppBase()}/app/dashboard` },
    footer: { kind: "brokerage", brokerageName: stats.brokerageName },
  });
}

export function newLeadEmailHtml(opts: {
  leadName: string;
  leadPhone: string;
  source: string;
  brokerageName: string;
}): string {
  const prettyPhone = formatPhone(opts.leadPhone);
  const body = calloutBox({
    accent: "default",
    label: "Source",
    text: opts.source,
  });

  return renderEmailShell({
    preheader: `New lead: ${opts.leadName} (${prettyPhone})`,
    headerLabel: "New Lead",
    eyebrow: "New lead received",
    title: opts.leadName,
    subtitle: prettyPhone,
    body,
    cta: { label: "View Lead", href: `${getAppBase()}/app/leads` },
    footer: { kind: "brokerage", brokerageName: opts.brokerageName },
  });
}

function getAppBase(): string {
  return (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://leadhandler.ai").replace(/\/$/, "");
}
