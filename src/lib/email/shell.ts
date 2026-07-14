/**
 * Shared HTML-string email shell used by every LeadHandler email.
 *
 * Structural polish only — every shell-rendered email shares the same
 * header, card, eyebrow + title pattern, CTA button, and footer
 * variants. Per-template content is passed in via `body` (HTML string).
 *
 * Variants:
 *   - `default`: navy header (#0f172a) — used for lead/notification mail
 *   - `ops`:     red header (#7f1d1d)   — used for internal ops alerts
 *   - `success`: navy header + green accent — used for wins (qualified,
 *                appointment booked, claimed)
 *
 * Footers:
 *   - `brokerage`: "{Brokerage} via LeadHandler.ai · Manage preferences"
 *   - `internal`:  "Internal alert — LeadHandler.ai Ops"
 *   - `canspam`:   marketing CAN-SPAM line for trial drip
 *   - `note`:      arbitrary single-line note (used for escalation /
 *                  test notifications where the email isn't tied to a
 *                  brokerage and isn't a marketing send)
 */

export type EmailShellVariant = "default" | "ops" | "success";

export type EmailShellFooter =
  | { kind: "brokerage"; brokerageName: string; settingsUrl?: string }
  | { kind: "internal" }
  | { kind: "canspam"; settingsUrl?: string }
  | { kind: "note"; text: string };

export interface EmailShellOpts {
  variant?: EmailShellVariant;
  /** Hidden inbox-preview snippet shown in clients that surface it. */
  preheader: string;
  /** Uppercase small label shown on the right of the header bar. */
  headerLabel?: string;
  /** Eyebrow tag rendered above the title (uppercase, accent-coloured). */
  eyebrow?: string;
  title?: string;
  /** Short line under the title (usually phone, score, source). */
  subtitle?: string;
  /** Raw HTML for the body block (already escaped at call sites). */
  body: string;
  /** Single primary CTA. Pass at most one. */
  cta?: { label: string; href: string };
  footer: EmailShellFooter;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const APP_URL_FALLBACK = "https://leadhandler.ai";

function getSettingsUrl(): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || APP_URL_FALLBACK;
  return `${base.replace(/\/$/, "")}/app/settings`;
}

export function renderEmailShell(opts: EmailShellOpts): string {
  const variant: EmailShellVariant = opts.variant ?? "default";

  const headerBg =
    variant === "ops" ? "#7f1d1d" : "#0f172a";
  const headerLabelColor =
    variant === "ops" ? "#fecaca" : "#94a3b8";
  const eyebrowColor =
    variant === "ops"
      ? "#dc2626"
      : variant === "success"
        ? "#16a34a"
        : "#64748b";

  const headerLabelHtml = opts.headerLabel
    ? `<span style="color: ${headerLabelColor}; font-size: 12px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase; float: right; margin-top: 4px;">${escapeHtml(opts.headerLabel)}</span>`
    : "";

  const eyebrowHtml = opts.eyebrow
    ? `<p style="color: ${eyebrowColor}; font-size: 12px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; margin: 0 0 8px;">${escapeHtml(opts.eyebrow)}</p>`
    : "";

  const titleHtml = opts.title
    ? `<h1 style="margin: 0 0 ${opts.subtitle ? "6px" : "16px"}; font-size: 22px; color: #0f172a; line-height: 1.3;">${escapeHtml(opts.title)}</h1>`
    : "";

  const subtitleHtml = opts.subtitle
    ? `<p style="margin: 0 0 20px; color: #475569; font-size: 14px;">${escapeHtml(opts.subtitle)}</p>`
    : "";

  const ctaHtml = opts.cta
    ? `<div style="margin-top: 24px;"><a href="${opts.cta.href}" style="display: inline-block; background: #0f172a; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-size: 14px; font-weight: 600;">${escapeHtml(opts.cta.label)} &rarr;</a></div>`
    : "";

  const footerHtml = renderFooter(opts.footer);

  // Preheader: hidden inbox preview snippet. The trailing zero-width chars
  // are a standard trick to push Gmail-style inbox-line text off the snippet.
  const preheader = `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f8fafc;">${escapeHtml(opts.preheader)}&#847; &#8199;&#65279;&#847; &#8199;&#65279;&#847; &#8199;&#65279;&#847; &#8199;&#65279;</div>`;

  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f8fafc;">
${preheader}
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto;">
  <div style="background: ${headerBg}; padding: 20px 24px;">
    <span style="color: #ffffff; font-size: 18px; font-weight: 700; letter-spacing: -0.5px;">LeadHandler</span>
    ${headerLabelHtml}
  </div>
  <div style="padding: 28px 24px; background: #ffffff; border: 1px solid #e2e8f0;">
    ${eyebrowHtml}
    ${titleHtml}
    ${subtitleHtml}
    ${opts.body}
    ${ctaHtml}
  </div>
  ${footerHtml}
</div>
</body>
</html>`.trim();
}

function renderFooter(f: EmailShellFooter): string {
  const wrap = (inner: string) =>
    `<div style="padding: 16px 24px; background: #f1f5f9;">${inner}</div>`;

  if (f.kind === "internal") {
    return wrap(
      `<p style="margin: 0; color: #94a3b8; font-size: 12px;">Internal alert &middot; LeadHandler.ai Ops</p>`
    );
  }

  if (f.kind === "note") {
    return wrap(
      `<p style="margin: 0; color: #94a3b8; font-size: 12px;">${escapeHtml(f.text)}</p>`
    );
  }

  if (f.kind === "canspam") {
    const settings = f.settingsUrl ?? getSettingsUrl();
    return wrap(
      `<p style="margin: 0 0 4px; color: #94a3b8; font-size: 12px;">LeadHandler &middot; <a href="https://leadhandler.ai" style="color: #94a3b8;">leadhandler.ai</a> &middot; <a href="${settings}" style="color: #94a3b8;">Manage preferences</a></p>
       <p style="margin: 0; color: #cbd5e1; font-size: 11px;">You're receiving this because you started a LeadHandler trial. Reply STOP-EMAIL to opt out.</p>`
    );
  }

  // brokerage
  const settings = f.settingsUrl ?? getSettingsUrl();
  return wrap(
    `<p style="margin: 0; color: #94a3b8; font-size: 12px;">${escapeHtml(f.brokerageName)} via LeadHandler.ai &middot; <a href="${settings}" style="color: #94a3b8;">Manage preferences</a></p>`
  );
}

/**
 * Render a "boxed" detail block — used inside `body` to display either
 * a key/value summary or freeform note text. Returns HTML; safe to embed.
 */
export function detailBox(opts: {
  accent?: "default" | "success" | "ops" | "info";
  rows: Array<{ label: string; value: string }>;
}): string {
  const accent =
    opts.accent === "success"
      ? "#16a34a"
      : opts.accent === "ops"
        ? "#dc2626"
        : opts.accent === "info"
          ? "#2563eb"
          : "#0f172a";
  const bg =
    opts.accent === "ops"
      ? "#fef2f2"
      : opts.accent === "success"
        ? "#f0fdf4"
        : opts.accent === "info"
          ? "#eff6ff"
          : "#f8fafc";
  const rowsHtml = opts.rows
    .map(
      (r) =>
        `<tr><td style="padding: 6px 12px 6px 0; color: #64748b; font-size: 13px; vertical-align: top; white-space: nowrap;">${escapeHtml(r.label)}</td><td style="padding: 6px 0; color: #0f172a; font-size: 14px;">${escapeHtml(r.value)}</td></tr>`
    )
    .join("");
  return `<div style="background: ${bg}; border-left: 3px solid ${accent}; padding: 14px 18px; margin: 0 0 20px; border-radius: 4px;"><table style="width: 100%; border-collapse: collapse;">${rowsHtml}</table></div>`;
}

/**
 * Render a freeform callout (used by the contact form for the message).
 */
export function calloutBox(opts: {
  accent?: "default" | "success" | "ops" | "info";
  label?: string;
  text: string;
}): string {
  const accent =
    opts.accent === "success"
      ? "#16a34a"
      : opts.accent === "ops"
        ? "#dc2626"
        : opts.accent === "info"
          ? "#2563eb"
          : "#0f172a";
  const bg =
    opts.accent === "ops"
      ? "#fef2f2"
      : opts.accent === "success"
        ? "#f0fdf4"
        : opts.accent === "info"
          ? "#eff6ff"
          : "#f8fafc";
  const label = opts.label
    ? `<p style="margin: 0 0 6px; color: #64748b; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 700;">${escapeHtml(opts.label)}</p>`
    : "";
  return `<div style="background: ${bg}; border-left: 3px solid ${accent}; padding: 14px 18px; margin: 0 0 20px; border-radius: 4px;">${label}<p style="margin: 0; color: #1e293b; font-size: 14px; line-height: 1.6; white-space: pre-wrap;">${escapeHtml(opts.text)}</p></div>`;
}

/**
 * Format an absolute time in the brokerage's TZ as
 * "May 8, 2026 at 1:52 PM" (no seconds). Falls back to America/Chicago.
 */
export function formatBrokerageTimestamp(
  date: Date | string | number,
  timezone?: string | null,
): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const tz = timezone ?? "America/Chicago";
  const datePart = d.toLocaleDateString("en-US", {
    timeZone: tz,
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const timePart = d.toLocaleTimeString("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${datePart} at ${timePart}`;
}

/**
 * Map a Twilio error code to a short, broker-friendly "Recommended
 * action" line for ops alerts. Unknown codes get a generic prompt.
 */
export function recommendedActionForTwilioError(
  errorCode: string | number | null | undefined,
): string {
  const code = errorCode == null ? "" : String(errorCode).trim();
  switch (code) {
    case "30034":
      return "Carrier filtering — verify A2P 10DLC registration is complete and the campaign is approved.";
    case "30003":
      return "Destination unreachable — confirm the recipient's phone is on and reachable; retry later.";
    case "30007":
      return "Carrier filtered the message — review content for spam triggers and confirm A2P registration.";
    case "21610":
      return "Recipient opted out (STOP). Do not retry; respect the opt-out and review consent records.";
    case "30005":
      return "Unknown destination handset — verify the number is mobile and reachable.";
    case "30006":
      return "Landline or unreachable carrier — verify number is SMS-capable.";
    case "21211":
    case "21614":
      return "Invalid 'To' number — confirm the recipient phone is well-formed E.164.";
    default:
      return code
        ? `Check Twilio logs for error ${code} and recent delivery attempts.`
        : "Check Twilio logs for recent delivery attempts and account status.";
  }
}

/**
 * Build the canonical in-app lead deep link.
 */
export function leadDeepLink(leadId: string): string {
  const base =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || APP_URL_FALLBACK;
  return `${base.replace(/\/$/, "")}/app/lead-link?id=${encodeURIComponent(leadId)}`;
}
