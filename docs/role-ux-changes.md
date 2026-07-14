# Role UX Hardening + Broker Copy Sweep — Change Log

## Summary

Every broker/agent-facing string that previously leaked a technical platform term
has been migrated to `src/lib/brokerCopy.ts`. Zero inline rewrites across the swept
surfaces — all changed strings import their value from that central module so future
copy changes happen in one place.

Owner/super-admin surfaces intentionally retain raw technical terms (Twilio, SID,
Messaging Service, etc.) because those users need precise identifiers for diagnostics.

---

## Central Copy Mapping Module

**New file:** `src/lib/brokerCopy.ts`

Exports a `COPY` const map + ~60 named string constants covering:

| Category | Key exports |
|----------|-------------|
| Provider | `TEXT_MESSAGING`, `VOICE_ASSISTANT`, `TEXTING_SYSTEM`, `TEXTING_SYSTEM_ID`, `TEXTING_SYSTEM_ID_DESC` |
| Lead intake | `LEAD_INTAKE_LINK`, `SECURE_INTAKE_KEY`, `LEAD_INTAKE_PAGE_TITLE`, `LEAD_INTAKE_PAGE_DESC`, `CREDENTIALS_SECTION_TITLE` |
| Key management | `SECRET_NOT_CONFIGURED`, `REGEN_KEY_LABEL`, `REGEN_KEY_WARNING`, `SECRET_REGEN_TOAST` |
| CRM section | `CRM_SECTION_TITLE`, `CRM_INTAKE_SUBHEADING`, `CRM_SETUP_GUIDE_LABEL`, `LEAD_SOURCE_CONNECTION` |
| Example data | `EXAMPLE_LEAD_DATA_TITLE`, `EXAMPLE_LEAD_DATA_DESC`, `LEAD_DATA` |
| Intake log | `INTAKE_LOG_TITLE`, `INTAKE_LOG_SUBTITLE`, `INTAKE_LOG_EMPTY`, `INTAKE_LOG_EMPTY_DESC`, `INTAKE_LOG_NOTE_HEADER` |
| Test | `TEST_SEND_DESC`, `TEST_SEND_BUTTON_LABEL` |
| Notifications | `OUTBOUND_NOTIFICATIONS_TITLE`, `OUTBOUND_NO_ENDPOINTS`, `OUTBOUND_EMPTY_DESC`, `OUTBOUND_ADD_ENDPOINT`, `OUTBOUND_DEST_URL_LABEL`, `OUTBOUND_CREATED/UPDATED/DELETED/ENABLED/PAUSED_TOAST` |
| Inbox | `INBOX_EMPTY_STATE_DESC`, `INBOX_SETUP_LINK_LABEL`, `MESSAGING_PAUSED_NOTICE`, `SMS_NOT_CONFIGURED_NOTICE` |
| Carrier banner | `A2P_BANNER_TEXT` |
| Advanced setup | `ADVANCED_SETUP_TITLE`, `ADVANCED_SETUP_DESC`, `ADVANCED_CONFIG_TITLE` |
| Lead handling | `OWNERSHIP_AI_HANDLING`, `OWNERSHIP_WITH_AGENT`, `OWNERSHIP_UNASSIGNED`, `OWNERSHIP_AI_RESPONDING`, `RETURN_TO_AI_LABEL`, `RETURN_TO_AI_TOAST`, `RETURN_TO_AI_DEMO_TOAST` |
| Owner diagnostics | `SIMULATOR_BYPASS_TEXT` |

---

## String Changes by File

All strings below use the constants listed above — zero inline rewrites.

### `src/app/app/settings/sections/WebhooksSection.tsx`

| Before | After (constant) |
|--------|-----------------|
| `Webhooks` section title | `OUTBOUND_NOTIFICATIONS_TITLE` |
| `No webhook endpoints configured` | `OUTBOUND_NO_ENDPOINTS` |
| empty state sub-text | `OUTBOUND_EMPTY_DESC` |
| `Add Webhook` | `OUTBOUND_ADD_ENDPOINT` |
| `Endpoint URL` | `OUTBOUND_DEST_URL_LABEL` |
| `Webhook created/updated/deleted/enabled/disabled` toasts | `OUTBOUND_CREATED/UPDATED/DELETED/ENABLED/PAUSED_TOAST` |
| `Secret: <value>` | `SECURE_INTAKE_KEY` |

### `src/app/app/settings/sections/CrmIntegrationSection.tsx`

| Before | After (constant) |
|--------|-----------------|
| `CRM Integration` | `CRM_SECTION_TITLE` |
| `Webhook / Zapier Integration` | `CRM_INTAKE_SUBHEADING` |
| `Full Documentation` link | `CRM_SETUP_GUIDE_LABEL` |
| `Webhook URL`, `Webhook Secret` labels | `LEAD_INTAKE_LINK`, `SECURE_INTAKE_KEY` |
| `No secret configured` | `SECRET_NOT_CONFIGURED` |
| `Regenerate Secret` | `REGEN_KEY_LABEL` |
| `Webhook secret regenerated` toast | `SECRET_REGEN_TOAST` |
| `Example Payload` | `EXAMPLE_LEAD_DATA_TITLE` |
| JSON sub-text | `EXAMPLE_LEAD_DATA_DESC` |
| `Copied example payload` | uses `LEAD_DATA` |
| `Send Test Lead` button | `TEST_SEND_BUTTON_LABEL` |
| Test button description | `TEST_SEND_DESC` |
| `Recent Intake Log` | `INTAKE_LOG_TITLE` |
| `Last 20 webhook requests…` | `INTAKE_LOG_SUBTITLE` |
| `No webhook requests yet` + sub-text | `INTAKE_LOG_EMPTY`, `INTAKE_LOG_EMPTY_DESC` |
| `Error` column header | `INTAKE_LOG_NOTE_HEADER` |

**Advanced disclosure added:** Lead Intake Link URL and Secure Intake Key are behind
a collapsible "Advanced: Manual API Integration" section (collapsed by default).
Brokers using native CRM connectors don't see raw credentials in the default view.

### `src/app/app/settings/sections/ProfileSection.tsx`

| Before | After (constant) |
|--------|-----------------|
| `Twilio Messaging Service SID` label | `TEXTING_SYSTEM_ID` |
| description with "A2P/10DLC" language | `TEXTING_SYSTEM_ID_DESC` |

**Advanced disclosure added:** Texting System ID field moved into a collapsible
"Advanced Configuration" section (owner-only, collapsed by default).

### `src/app/app/settings/SettingsPageContent.tsx`

| Before | After (constant) |
|--------|-----------------|
| `SMS (Twilio)` card | `TEXT_MESSAGING` |
| `CRM` tab | `LEAD_SOURCE_CONNECTION` |

### `src/app/app/settings/webhook/page.tsx`

| Before | After (constant) |
|--------|-----------------|
| `Webhook Integration` page title | `LEAD_INTAKE_PAGE_TITLE` |
| page description | `LEAD_INTAKE_PAGE_DESC` |
| `Your Credentials` section | `CREDENTIALS_SECTION_TITLE` |
| `Webhook URL` / `Webhook Secret` labels | `LEAD_INTAKE_LINK`, `SECURE_INTAKE_KEY` |
| `No secret configured` | `SECRET_NOT_CONFIGURED` |
| `Regenerate Secret` + warning | `REGEN_KEY_LABEL`, `REGEN_KEY_WARNING` |
| `<your-webhook-secret>` in code | `<your-secure-intake-key>` |
| `Example Payload` section | uses `LEAD_DATA` |

### `src/app/app/inbox/page.tsx` (agent-accessible)

| Before | After (constant) |
|--------|-----------------|
| `…text your Twilio number or come in through your webhook.` | `INBOX_EMPTY_STATE_DESC` |
| `Set up webhook` CTA | `INBOX_SETUP_LINK_LABEL` |
| `SMS sending is paused — A2P 10DLC…` | `MESSAGING_PAUSED_NOTICE` |
| `Twilio SMS is not configured for this brokerage yet.` | `SMS_NOT_CONFIGURED_NOTICE` |

### `src/app/app/leads/[id]/OwnershipControls.tsx` (agent-accessible)

| Before | After (constant) |
|--------|-----------------|
| `"AI Owned"` label | `OWNERSHIP_AI_HANDLING` |
| `"Human Owned"` label | `OWNERSHIP_WITH_AGENT` |
| `"Team Queue"` label | `OWNERSHIP_UNASSIGNED` |
| `"Waiting on AI"` waiting state | `OWNERSHIP_AI_RESPONDING` |
| `"Return to AI"` button | `RETURN_TO_AI_LABEL` |
| `"Lead returned to AI"` toast | `RETURN_TO_AI_TOAST` |
| `"Returned to AI (demo)"` toast | `RETURN_TO_AI_DEMO_TOAST` |

### `src/components/app/A2PBanner.tsx` (owner-visible)

| Before | After (constant) |
|--------|-----------------|
| `SMS campaign pending carrier approval — outbound messages queue and send automatically once approved.` | `A2P_BANNER_TEXT` |

### `src/app/app/settings/trust-center/TrustCenterClient.tsx` (owner-visible)

| Before | After (constant) |
|--------|-----------------|
| `Twilio is bypassed` (simulator description) | `SIMULATOR_BYPASS_TEXT` |

---

## Advanced Setup Disclosures

Raw technical fields are behind collapsible sections (collapsed by default):

| Surface | What is hidden behind disclosure |
|---------|----------------------------------|
| CRM Integration section | Lead Intake Link URL, Secure Intake Key, Regenerate button |
| Profile section | Texting System ID field |
| `/app/settings/webhook` | Whole page accessed only via "Setup Guide" link (already explicit navigation) |

---

## Route/Guard Audit (Verified — No Code Changes Required)

| Surface | Guard | Location |
|---------|-------|----------|
| `/app/settings/*` (all settings) | `role === "agent" → redirect("/app/leads")` | `src/app/app/settings/layout.tsx` |
| `/app/settings/trust-center` | `hasAtLeastRole(role, "broker")` | `src/app/app/settings/trust-center/page.tsx` |
| `/app/owner/*` | `requireSuperAdmin` | owner API route middleware |
| `PATCH /api/owner/brokerages/[id]` | `requireSuperAdmin` + MG SID format validation | `src/app/api/owner/brokerages/[id]/route.ts` |
| Agent inbox | `requireAgentLeadAccess` (agents see only assigned leads) | API route middleware |

---

## New Feature: Super-Admin Messaging Service SID Inline Editor

**File:** `src/app/app/owner/twilio/TwilioDiagnosticsClient.tsx`

Super-admins can edit a brokerage's `twilioMessagingServiceSid` directly from the
Twilio diagnostics view without impersonating that brokerage:

- Inline pencil icon on hover in the per-brokerage configuration table
- Inline input with format validation (`MGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`)
- Saves via `PATCH /api/owner/brokerages/[id]` → server validates format + writes audit log
- Toast feedback on success/failure; table row updates without full reload
