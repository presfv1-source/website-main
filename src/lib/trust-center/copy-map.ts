/**
 * Broker-friendly copy mapping for Trust Center.
 *
 * All vendor-facing strings (Twilio, Retell, A2P, SID) are hidden behind
 * plain-English labels. Vendor names surface only inside an "Advanced details"
 * disclosure that is collapsed by default.
 *
 * This module is the single source of truth for the 5-status surface used by
 * both the Trust Center page and the dashboard system-health bar so the same
 * brokerage state cannot appear "Ready" in one place and "Needs Attention" in
 * the other.
 */

export type BrokerStatus = "ready" | "needs_setup" | "needs_attention" | "paused" | "test_mode";

export interface StatusMeta {
  label: string;
  color: string;
  bg: string;
  ring: string;
  dotColor: string;
}

export const BROKER_STATUS_META: Record<BrokerStatus, StatusMeta> = {
  ready: {
    label: "Ready",
    color: "text-emerald-700",
    bg: "bg-emerald-50",
    ring: "ring-emerald-100",
    dotColor: "bg-emerald-500",
  },
  needs_setup: {
    label: "Needs Setup",
    color: "text-red-700",
    bg: "bg-red-50",
    ring: "ring-red-100",
    dotColor: "bg-red-500",
  },
  needs_attention: {
    label: "Needs Attention",
    color: "text-amber-700",
    bg: "bg-amber-50",
    ring: "ring-amber-100",
    dotColor: "bg-amber-500",
  },
  paused: {
    label: "Paused",
    color: "text-slate-600",
    bg: "bg-slate-50",
    ring: "ring-slate-200",
    dotColor: "bg-slate-400",
  },
  test_mode: {
    label: "Test Mode",
    color: "text-blue-700",
    bg: "bg-blue-50",
    ring: "ring-blue-100",
    dotColor: "bg-blue-500",
  },
};

/**
 * Per-item copy map: canonical friendly labels and vendor attribution.
 * All broker-facing item labels and vendor notes must come from here;
 * signals.ts must not hardcode duplicate strings.
 */
export const ITEM_COPY: Record<
  string,
  { label: string; vendorNote?: string; remediationHint?: string }
> = {
  twilio_number: {
    label: "Sending Phone Number",
    vendorNote: "Twilio from-number",
    remediationHint: "Provision a number under Settings → Profile.",
  },
  messaging_service: {
    label: "Texting System",
    vendorNote: "Twilio Messaging Service (MG…) SID",
    remediationHint: "Attach a Messaging Service SID in Settings → Profile.",
  },
  a2p_registration: {
    label: "Texting Approval",
    vendorNote: "A2P 10DLC registration — usAppToPersonRegistered",
    remediationHint: "Complete the texting approval process in your provider dashboard.",
  },
  retell: {
    label: "Voice Assistant",
    vendorNote: "Retell API key + RETELL_AGENT_ID",
    remediationHint: "Set RETELL_API_KEY and RETELL_AGENT_ID to enable voice escalation.",
  },
  ai_provider: {
    label: "AI Conversation Engine",
    vendorNote: "AI provider API key",
    remediationHint: "Add an AI provider API key in environment secrets.",
  },
  crm: {
    label: "Lead Source Integration",
    vendorNote: "CRM connector (Follow Up Boss / HubSpot / etc.)",
    remediationHint: "Connect your CRM under Settings → CRM.",
  },
  last_lead: {
    label: "Recent Lead Activity",
  },
  last_sms: {
    label: "Recent Texting Activity",
  },
  failed_sms: {
    label: "Failed Texts (24 h)",
  },
  escalation: {
    label: "Escalation Policy",
    remediationHint: "Set escalation minutes and recipient under Settings → Notifications.",
  },
  re_engagement: {
    label: "Re-engagement Follow-ups",
    remediationHint: "Enable re-engagement in Settings → Follow-up.",
  },
  consent: {
    label: "Texting Permission Record",
    remediationHint:
      "Acknowledge SMS consent in Settings → Profile and pick an import source.",
  },
  test_lead: {
    label: "Test Run",
  },
};

/** @deprecated Use ITEM_COPY instead */
export const VENDOR_COPY = ITEM_COPY;

export function overallStatusFromReport(
  score: number,
  failing: number,
): "ready" | "almost_ready" | "needs_setup" {
  if (score >= 90 && failing === 0) return "ready";
  if (score >= 70) return "almost_ready";
  return "needs_setup";
}
