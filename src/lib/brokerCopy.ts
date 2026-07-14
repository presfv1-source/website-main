/**
 * Broker-facing copy mapping module.
 *
 * ALL broker/agent UI strings that correspond to technical platform terms must
 * be sourced from this module — no inline rewrites. Future copy changes happen
 * here in one place.
 *
 * Owner/super-admin surfaces may still use raw technical terms because those
 * users need precise identifiers for diagnostics.
 */

// ─── Technical→friendly core term map ──────────────────────────────────────

export const COPY = {
  twilio: "Text Messaging",
  retell: "Voice Assistant",
  a2p: "Texting Approval",
  "10dlc": "Texting Approval",
  "messaging-service": "Texting System",
  "messaging-service-sid": "Texting System ID",
  "crm-api": "Lead Source Connection",
  webhook: "Lead Intake Link",
  webhooks: "Lead Intake",
  "webhook-secret": "Secure Intake Key",
  "api-key": "Connection Key",
  "provider-error": "Connection Needs Attention",
  "message-sid": "Message Reference",
  payload: "Lead Data",
  json: "Lead Data",
  cron: "Automated Check",
  job: "Automated Check",
  "rag-embeddings": "Internal AI Memory",
  database: "System Records",
  "env-var": "Setup Value",
  "failed-status-callback": "Delivery Update Issue",
  "sms-failed": "Message Couldn't Be Delivered",
  "consent-unknown": "Texting Permission Missing",
} as const;

export type BrokerCopyKey = keyof typeof COPY;

// ─── Provider / integration display names ───────────────────────────────────

/** Friendly display name for the text messaging provider. */
export const TEXT_MESSAGING = COPY.twilio;

/** Friendly display name for the voice assistant provider. */
export const VOICE_ASSISTANT = COPY.retell;

/** Friendly display name for A2P / 10DLC carrier approval. */
export const TEXTING_APPROVAL = COPY.a2p;

/** Friendly display name for a Messaging Service. */
export const TEXTING_SYSTEM = COPY["messaging-service"];

/** Friendly display name for Messaging Service SID (advanced / owner field). */
export const TEXTING_SYSTEM_ID = COPY["messaging-service-sid"];

/** Helper text for the Texting System ID field. */
export const TEXTING_SYSTEM_ID_DESC =
  "Optional. When set, outbound messages use this texting system (recommended for carrier-approved messaging) instead of the direct phone number.";

/** Friendly label for failed SMS delivery. */
export const MESSAGE_DELIVERY_ISSUE = COPY["sms-failed"];

/** Friendly label for unknown consent state. */
export const TEXTING_PERMISSION_MISSING = COPY["consent-unknown"];

/** Friendly label for lead data / JSON payloads. */
export const LEAD_DATA = COPY.payload;

/** Friendly label for CRM API / lead source connection. */
export const LEAD_SOURCE_CONNECTION = COPY["crm-api"];

// ─── Lead intake / webhook section ──────────────────────────────────────────

/** Friendly label for the inbound lead intake URL (formerly "Webhook URL"). */
export const LEAD_INTAKE_LINK = COPY.webhook;

/** Friendly label for the webhook secret. */
export const SECURE_INTAKE_KEY = COPY["webhook-secret"];

/** Friendly label for the lead intake/webhook setup page title. */
export const LEAD_INTAKE_PAGE_TITLE = "Lead Intake Setup";

/** Short description for the lead intake setup page. */
export const LEAD_INTAKE_PAGE_DESC =
  "Send leads from any CRM, form builder, or Zapier into LeadHandler.";

/** Sub-heading for the direct lead intake block inside the CRM section. */
export const CRM_INTAKE_SUBHEADING = "Direct Lead Intake";

/** Link text for the setup guide / full documentation. */
export const CRM_SETUP_GUIDE_LABEL = "Setup Guide";

/** Credentials section title on the lead intake setup page. */
export const CREDENTIALS_SECTION_TITLE = "Your Connection Details";

/** Placeholder / empty state when no intake key is configured. */
export const SECRET_NOT_CONFIGURED = "No key configured";

/** Button label for regenerating the intake key. */
export const REGEN_KEY_LABEL = "Regenerate Key";

/** Warning shown before regenerating the intake key. */
export const REGEN_KEY_WARNING = "Regenerating invalidates the old key immediately.";

/** Success toast when the intake key is regenerated. */
export const SECRET_REGEN_TOAST = "Secure intake key regenerated";

/** Title for the example lead data section. */
export const EXAMPLE_LEAD_DATA_TITLE = "Example Lead Data";

/** Sub-title for the example lead data section. */
export const EXAMPLE_LEAD_DATA_DESC = "Lead data to send as a POST request";

/** Description for the test send button in CRM integration. */
export const TEST_SEND_DESC =
  "Sends a test lead to verify your connection is working. The test lead will appear in your inbox.";

// ─── CRM integration section ─────────────────────────────────────────────────

/** Friendly section title for the CRM integration section. */
export const CRM_SECTION_TITLE = COPY["crm-api"];

// ─── Recent intake activity log ─────────────────────────────────────────────

/** Title for the recent lead intake activity log. */
export const INTAKE_LOG_TITLE = "Recent Intake Activity";

/** Subtitle for the intake log. */
export const INTAKE_LOG_SUBTITLE = "Last 20 lead intake requests · auto-refreshes every 15s";

/** Empty-state message when no intake requests exist. */
export const INTAKE_LOG_EMPTY = "No lead intake requests yet";

/** Empty-state sub-message in the intake log. */
export const INTAKE_LOG_EMPTY_DESC = "Send a test or connect your CRM to see activity here";

/** Column header for error/note column in intake log. */
export const INTAKE_LOG_NOTE_HEADER = "Note";

// ─── Outbound lead notifications (formerly "Webhooks") ──────────────────────

/** Section title for outbound notification endpoints (formerly "Webhooks"). */
export const OUTBOUND_NOTIFICATIONS_TITLE = "Lead Notifications";

/** Empty state label for outbound notification endpoints. */
export const OUTBOUND_NO_ENDPOINTS = "No notification endpoints configured";

/** Empty state sub-label for outbound notification endpoints. */
export const OUTBOUND_EMPTY_DESC = "Connect external tools to receive lead events in real time";

/** Button label for adding an outbound notification endpoint. */
export const OUTBOUND_ADD_ENDPOINT = "Add Endpoint";

/** Label for the URL field on outbound notification endpoint form. */
export const OUTBOUND_DEST_URL_LABEL = "Destination URL";

/** Toast when an outbound notification endpoint is created. */
export const OUTBOUND_CREATED_TOAST = "Notification endpoint created";

/** Toast when an outbound notification endpoint is updated. */
export const OUTBOUND_UPDATED_TOAST = "Notification endpoint updated";

/** Toast when an outbound notification endpoint is removed. */
export const OUTBOUND_DELETED_TOAST = "Notification endpoint removed";

/** Toast when outbound notifications are enabled. */
export const OUTBOUND_ENABLED_TOAST = "Notifications enabled";

/** Toast when outbound notifications are paused. */
export const OUTBOUND_PAUSED_TOAST = "Notifications paused";

// ─── Test send button ────────────────────────────────────────────────────────

/** Button label for sending a test lead. */
export const TEST_SEND_BUTTON_LABEL = "Send Test Lead";

// ─── Inbox / empty states ───────────────────────────────────────────────────

/**
 * Friendly description shown in the inbox empty state.
 * Replaces references to "Twilio number" / "webhook" for all roles.
 */
export const INBOX_EMPTY_STATE_DESC =
  "Leads will appear here once they contact you or come in through your lead intake setup.";

/** CTA link label in inbox empty state (replaces "Set up webhook"). */
export const INBOX_SETUP_LINK_LABEL = "Set Up Lead Intake";

/**
 * Amber notice shown in inbox when A2P / messaging service is paused.
 * Replaces the raw A2P 10DLC language.
 */
export const MESSAGING_PAUSED_NOTICE =
  "Text messaging is paused — outbound messages will not deliver until your texting approval is complete.";

/**
 * Amber notice shown in inbox when SMS / Twilio is not configured.
 * Replaces "Twilio SMS is not configured".
 */
export const SMS_NOT_CONFIGURED_NOTICE =
  "Text messaging is not set up for this account yet. Outbound messages will not deliver.";

// ─── A2P / carrier approval banner ──────────────────────────────────────────

/**
 * Visible text inside the A2P approval banner.
 * Replaces "SMS campaign pending carrier approval".
 */
export const A2P_BANNER_TEXT =
  "Texting approval pending carrier review — outbound messages queue and deliver automatically once approved.";

// ─── Advanced setup disclosure ───────────────────────────────────────────────

/** Heading for the collapsible Advanced / Manual API Integration section. */
export const ADVANCED_SETUP_TITLE = "Advanced: Manual API Integration";

/** Sub-heading for the collapsible Advanced setup block. */
export const ADVANCED_SETUP_DESC =
  "Use these credentials to send leads directly from a CRM, Zapier, or custom script.";

/** Heading for the collapsible Advanced / Technical Configuration section. */
export const ADVANCED_CONFIG_TITLE = "Advanced Configuration";

// ─── Ownership / lead-handling state labels ──────────────────────────────────

/** Display label for the ai_owned ownership state. */
export const OWNERSHIP_AI_HANDLING = "AI Handling";

/** Display label for the human_owned ownership state. */
export const OWNERSHIP_WITH_AGENT = "With Agent";

/** Display label for the team_queue ownership state. */
export const OWNERSHIP_UNASSIGNED = "Unassigned";

/** Waiting-state label when AI is actively responding. */
export const OWNERSHIP_AI_RESPONDING = "AI responding";

/** Button label for returning a lead to AI handling. */
export const RETURN_TO_AI_LABEL = "Return to AI";

/** Toast when a lead is returned to AI handling. */
export const RETURN_TO_AI_TOAST = "Lead returned to AI handling";

/** Toast when a lead is returned to AI handling in demo mode. */
export const RETURN_TO_AI_DEMO_TOAST = "Returned to AI handling (demo)";

// ─── Trust Center / owner diagnostics ───────────────────────────────────────

/**
 * Explanation shown in the owner-facing simulator card.
 * Describes that live carrier delivery is skipped in sandbox mode.
 */
export const SIMULATOR_BYPASS_TEXT = "Direct carrier delivery is bypassed";
