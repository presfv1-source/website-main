# Lead Ingest Source Matrix

Every lead-creating or lead-updating entry point in the system must produce a
`NormalizedLeadInput` record and call `ingestLeadFromImport` from
`src/lib/pipeline/ingest.ts`.  This document is the authoritative reference for
what each source produces, what consent status it carries, and which adapter
performs the translation.

---

## Canonical Ingest Function

```
src/lib/pipeline/ingest.ts → ingestLeadFromImport(input: NormalizedLeadInput)
```

Responsibilities (in order):

1. **Step 0 — direct update by `targetLeadId`** — if set, update the specific lead UUID (validated against `brokerageId`); bypasses steps 1–3. Used by Retell voice to avoid duplicate creation for calls on leads older than the 10-minute window.
2. **Step 1 — hard dedup** — `(brokerageId, externalLeadId)` exact-match. Source is intentionally excluded — same CRM record must deduplicate regardless of source-label variation.
3. **Step 2 — phone dedup** — `(brokerageId, phone)` match. Scope controlled by `phoneDedupScope`:
   - `"global"` (default for SMS, Manual UI) — matches any existing lead with this phone, regardless of age. Required for long-lived channels where the same contact may message days or weeks apart.
   - `"window"` (default) — matches leads updated within the last 10 minutes. Flood gate for CRM import bursts.
4. **Step 3 — new lead creation** — direct `db.insert(leads)` (not `findOrCreateLead` — that would reintroduce global phone dedup outside step 2 scope contract).
5. **`ingest_warnings` collection & persistence** — structured array written to `leads.ingest_warnings` for every missing required field on a new lead.
6. **Consent upgrade** — applies incoming consent fields; never downgrades an existing consented status. Stamps `consentedAt` when status upgrades to `opted_in`, `explicit`, or `implied` for the first time.
7. **Timeline events** — `lead.created` + (when applicable) `ingest.warning` via `recordLeadEvent`.
8. **Agent hint resolution** — honours `assignedAgentHint` when the lead has no assigned agent yet.
9. **AI outreach decision** — fires `sendCrmLeadOutreach` when `triggerAi: true` and consent gate passes; sets `needsActionReason: "missing_consent"` when consent is unknown.

---

## Source Matrix

Columns:
- **creates** — can ingest produce a new lead row
- **updates** — can ingest update an existing lead row
- **triggers-AI** — does this source fire AI outreach at ingest time
- **consent-required** — is a non-unknown consent status guaranteed at ingest
- **assigns-agent** — does this source carry an agent assignment hint
- **timeline-event** — which event(s) are emitted
- **missing-data behavior** — how missing fields are handled

| Source | Entry Point | Adapter | creates | updates | triggers-AI | consent-required | assigns-agent | `consentStatus` | timeline-event | missing-data behavior |
|---|---|---|---|---|---|---|---|---|---|---|
| **Webform / generic webhook** | `POST /api/webhooks/leads` | `processWebformLead` in `pipeline/index.ts` → `ingestLeadFromImport` | yes | yes (10-min window) | no | yes (`explicit`) | no | `explicit` / `webform` | `lead.created`, `ingest.warning` if gaps | Structured `ingest_warnings` on new lead; `source` defaults to `crm_import` if blank |
| **CRM bulk import (v2)** | `POST /api/v2/leads/import` | Direct `ingestLeadFromImport` call | yes | yes (externalLeadId hard-dedup) | yes (consent gated) | no | no | brokerage override or `unknown` | `lead.created`, `ingest.warning` if gaps | All fields optional; `consentStatus: "unknown"` triggers `needsActionReason: "missing_consent"` when triggerAi enabled |
| **Twilio inbound SMS — normal** | `POST /api/webhooks/twilio/sms` → `processInboundSms` | `ingestLeadFromImport` | yes | yes (global phone dedup) | no | yes (`implied`) | no | `implied` / `sms_inbound` | `lead.created` | `phoneDedupScope: "global"` — same contact messaging weeks later merges to existing lead |
| **Twilio inbound SMS — gate\_drop** | Same route, subscription inactive or paused | `ingestLeadFromImport` | yes | yes (global phone dedup) | no (gate_drop) | yes (`implied`) | no | `implied` / `sms_inbound` | `lead.created` | Lead still created/found; system message inserted; AI never replies |
| **Retell voice qualification** | `POST /api/webhooks/retell` | `ingestLeadFromImport` (qualification fields, `targetLeadId`) + `updateLead` (voice-specific state) | no (targetLeadId) | yes (targetLeadId bypass) | no | yes (`implied`) | no | `implied` / `voice_inbound` | none (existing lead) | `allowOverwrite: true` — voice-extracted data is authoritative; status/score/conversationState updated via separate `updateLead` |
| **Manual UI lead creation (`/api/leads`)** | `POST /api/leads` | `ingestLeadFromImport` | yes | yes (global phone dedup) | no | no | yes (body.assignedAgentId) | `unknown` | `lead.created`, `ingest.warning` if gaps | Broker-initiated; consent unknown at creation; `ingest.warning` emitted for missing consent |
| **Manual UI lead creation (`/api/v2/leads`)** | `POST /api/v2/leads` | `ingestLeadFromImport` | yes | yes (global phone dedup) | no | no | no | `unknown` / `manual` | `lead.created`, `ingest.warning` if gaps | `phoneDedupScope: "global"` — merges to existing lead by phone; consent unknown at creation |
| **Owner test lead** | `POST /api/owner/test-lead` | `ingestLeadFromImport` + `updateLead` for simulator state | yes | yes (global phone dedup or targetLeadId) | no | yes (`explicit`) | no | `explicit` / `trust_center_simulator` | `lead.created` | Simulator-created; `conversationState` and `proposedSlots` set via `updateLead` after ingest |
| **FUB webhook — `peopleCreated`** | `POST /api/integrations/followupboss/webhook` | Verify URL secret + FUB signature → fetch official `resourceIds` from FUB → `ingestLeadFromImport` | yes | yes (externalLeadId hard-dedup) | no | no | yes (scoped external-agent mapping) | `unknown` / `followupboss` | `lead.created`, `ingest.warning` if gaps | Supports official batch payloads in chunks of 100; stage is mapped monotonically and never regresses terminal/committed state. |
| **FUB webhook — `peopleUpdated`** | `POST /api/integrations/followupboss/webhook` | Verify URL secret + FUB signature → fetch official `resourceIds` from FUB → `ingestLeadFromImport` (targetLeadId) + `updateLead` (status) | no (targetLeadId bypass) | yes (tenant-scoped external ID, source-cursor staleness check) | no | no | yes (scoped external-agent mapping) | fill-in-blank upgrade only | none (existing lead) | Staleness compares FUB's source update cursor to stored `metadata.source_updated_at`, not LeadHandler's local `updatedAt`. Stage changes are monotonic. |
| **CRM sync — `importLeadsFromCrm`** | `POST /api/crmSync` (or scheduled) | `ingestLeadFromImport` (in `crm-sync.ts`) | yes | yes (externalLeadId hard-dedup) | no | no | no | `unknown` / `crm` | `lead.created`, `ingest.warning` if gaps | CRM status mapped and applied via separate `updateLead` after ingest; `result.created` drives `imported` vs `skipped` counters |
| **Twilio voice — inbound call (main)** | `POST /api/webhooks/twilio/voice` | `ingestLeadFromImport` + `getLeadById` | yes | yes (global phone dedup) | no | yes (`implied`) | no | `implied` / `voice_inbound` | `lead.created` | `phoneDedupScope: "global"` — repeated calls from same number merge to existing lead |
| **Twilio voice — gather (IVR digit)** | `POST /api/webhooks/twilio/voice/gather` | `ingestLeadFromImport` + `getLeadById` | yes | yes (global phone dedup) | no | yes (`implied`) | no | `implied` / `voice_inbound` | none (lead already exists) | Subsequent step in same call flow; always finds existing lead via global dedup |
| **Twilio voice — qualify (IVR speech)** | `POST /api/webhooks/twilio/voice/qualify` | `ingestLeadFromImport` + `getLeadById` | yes | yes (global phone dedup) | no | yes (`implied`) | no | `implied` / `voice_inbound` | none (lead already exists) | Qualification data stored via separate `updateLead` after ingest |
| **Twilio voice — commit (IVR commitment)** | `POST /api/webhooks/twilio/voice/commit` | `ingestLeadFromImport` + `getLeadById` | yes | yes (global phone dedup) | no | yes (`implied`) | no | `implied` / `voice_inbound` | none (lead already exists) | Commitment/appointment booking done via `routeLead` / `updateLead` after ingest |
| **QA simulator** | `POST /api/owner/qa/simulate` | No persistence — out of scope | no | no | no | N/A | N/A | N/A | none | Ephemeral state machine walk; no DB writes |

---

## `NormalizedLeadInput` Type Reference

```typescript
interface NormalizedLeadInput {
  brokerageId: string;          // required
  phone: string;                // required — E.164 or raw digits

  // Contact fields
  name?: string;
  email?: string;

  // Lead provenance
  source?: string;              // default "other" → warn logged
  sourceDetail?: string;
  externalLeadId?: string;      // drives hard dedup (Step 1)

  // Qualification data
  intent?: string;
  budget?: string;
  budgetMin?: string;           // combined into budget if budget absent
  budgetMax?: string;
  timeline?: string;
  area?: string;                // stored as propertyInterest
  preapproval?: string;
  financing?: string;
  propertyAddress?: string;
  listingUrl?: string;
  priceExpectation?: string;
  notes?: string;               // stored in metadata.notes
  motivation?: string;
  listingTimeline?: string;
  hasAgent?: string;
  tags?: string[];

  // Consent
  consentStatus?: string;       // "opted_in" | "explicit" | "implied" | "unknown" | "opted_out"
  consentSource?: string;       // "webform" | "sms_inbound" | "voice_inbound" | "crm_import" | …
  consentSourceUrl?: string;
  consentTextVersion?: string;
  consentCapturedBy?: string;

  // Routing / behaviour flags
  sendingPhoneNumber?: string;  // brokerage Twilio number (ties consent to number)
  assignedAgentHint?: string;   // agent UUID; applied when lead has no agent yet
  allowOverwrite?: boolean;     // true → overwrite existing qualification fields (Retell)
  targetLeadId?: string;        // when set, bypass dedup steps 1–3 and update this lead by UUID
  phoneDedupScope?: "window" | "global";
                                // "global" — match any existing lead by phone regardless of age
                                // "window" (default) — 10-minute flood gate
  triggerAi?: boolean;          // true → attempt AI outreach after ingest (consent gated)
  message?: string;
}
```

---

## `IngestWarning` Type Reference

```typescript
interface IngestWarning {
  field: string;                // e.g. "consentStatus", "name", "source", "budget"
  policy: "warn" | "default";  // warn = manual review; default = silently filled
  message: string;             // human-readable explanation
}
```

Warnings are written to `leads.ingest_warnings` (jsonb, default `[]`) and
emitted on the `lead.created` timeline event as `ingestWarningCount`.
An additional `ingest.warning` timeline event is emitted when `warnings.length > 0`.

Fields that trigger a warning on new lead creation:

| Field | Policy | Condition |
|---|---|---|
| `source` | `default` | No source provided (defaults to `"crm_import"`) |
| `consentStatus` | `warn` | Missing or `"unknown"` — sets `needsActionReason: "missing_consent"` when `triggerAi: true` |
| `name` | `warn` | No name provided |
| `email` | `default` | No email provided |
| `budget` | `default` | No budget provided |

---

## Deduplication Rules

| Step | Key | Scope | Behaviour |
|---|---|---|---|
| **Step 0** — targetLeadId | `(brokerageId, leadId)` exact UUID | immediate | If provided, update this specific lead and skip steps 1–3. Used by Retell and FUB `peopleUpdated`. |
| **Step 1** — hard dedup | `(brokerageId, externalLeadId)` | global, any age | Exact match → update existing, return `duplicate: true`. Source excluded from key. |
| **Step 2** — phone dedup | `(brokerageId, phone)` | `"global"` or `"window"` (see below) | Match → merge fields, return `duplicate: true`. |
| **Step 3** — new lead | — | — | Direct `db.insert(leads)`. No further phone dedup. Persist `ingest_warnings`, emit timeline events. |

**`phoneDedupScope`:**
- `"global"` — matches any existing lead with this phone regardless of age. Set by SMS (both paths), Manual UI (`/api/leads`, `/api/v2/leads`). Prevents split conversation history for long-lived contacts.
- `"window"` (default) — matches only leads updated within the last 10 minutes. Flood gate for CRM import bursts; deliberate new contact creation after 10 minutes is allowed.

Merging behaviour on existing leads (steps 0, 1, 2):
- Default: **fill-in-blanks** — only sets fields that are null/empty on the existing lead.
- With `allowOverwrite: true`: **overwrite** — incoming values replace existing non-null fields. Used by Retell voice where fresh extracted data is authoritative.

---

## Adding a New Source

1. Translate your native payload to `NormalizedLeadInput`.
2. Set `source` to a stable lowercase slug (e.g. `"kvcore"`, `"boomtown"`).
3. Set `consentStatus` and `consentSource` explicitly — never leave both unset.
4. Choose `phoneDedupScope: "global"` for human-driven channels (SMS, voice, manual); keep `"window"` for automated import pipelines.
5. Set `triggerAi: true` only if the brokerage expects immediate AI outreach for this source.
6. Call `ingestLeadFromImport(input)` and handle the returned `IngestLeadResult`.
7. Add a row to the Source Matrix table above.
