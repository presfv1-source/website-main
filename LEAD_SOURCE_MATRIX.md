# Lead Source Matrix

Canonical ingest function for all sources: `src/lib/pipeline/ingest.ts` via `ingestLeadFromImport()`.

## Sources

- `POST /api/webhooks/lead`
  - Ingest path: route -> `ingestLeadFromImport`
  - Auto AI behavior: only when `triggerAi=true` and consent status is opted-in/explicit/implied
  - Consent requirement: must pass consent fields; otherwise stored as unknown and AI is skipped
  - Caveat: requires valid webhook secret

- `POST /api/webhooks/leads`
  - Ingest path: route -> `processWebformLead` -> `ingestLeadFromImport`
  - Auto AI behavior: now gated; AI only if explicit consent fields are present and `triggerAi=true`
  - Consent requirement: explicit consent fields should be passed from form/webhook
  - Caveat: default path stores unknown consent and does not auto-text

- `POST /api/webhooks/twilio/sms`
  - Ingest path: route -> `processInboundSms` -> `ingestLeadFromImport`
  - Auto AI behavior: inbound processing AI reply path, but only after outbound compliance gating
  - Consent requirement: implied consent captured from inbound SMS
  - Caveat: STOP/START keyword handling is scoped by brokerage sender number

- `POST /api/webhooks/twilio/voice`
  - Ingest path: route -> `ingestLeadFromImport`
  - Auto AI behavior: no immediate SMS auto-blast from ingest (`triggerAi=false`)
  - Consent requirement: implied consent from inbound call
  - Caveat: depends on valid Twilio signature and brokerage number lookup

- `POST /api/webhooks/retell`
  - Ingest path: route -> `ingestLeadFromImport` (targeted update)
  - Auto AI behavior: no outbound auto-text from ingest (`triggerAi=false`)
  - Consent requirement: implied/voice context
  - Caveat: requires valid Retell signature and metadata with lead/brokerage IDs

- `POST /api/integrations/followupboss/webhook`
  - Ingest path: route -> `ingestLeadFromImport`
  - Auto AI behavior: disabled by default (`triggerAi=false`)
  - Consent requirement: imported as unknown consent unless data says otherwise
  - Caveat: skips no-phone people, requires FUB connection and webhook auth

- `POST /api/integrations/followupboss/sync`
  - Ingest path: `syncLeadsFromCrm` -> `ingestLeadFromImport`
  - Auto AI behavior: disabled by default (`triggerAi=false`)
  - Consent requirement: unknown consent by default; CRM override needed for auto-outreach
  - Caveat: historical backfill is manual via Sync FUB Now

- `POST /api/integrations/crm-sync` (`action=sync-leads-now` / `import-leads`)
  - Ingest path: `syncLeadsFromCrm` / `importLeadsFromCrm` -> `ingestLeadFromImport`
  - Auto AI behavior: disabled by default (`triggerAi=false`)
  - Consent requirement: unknown consent unless provided
  - Caveat: provider-dependent data quality and skip reasons

- `POST /api/leads` and `POST /api/v2/leads` (manual create)
  - Ingest path: route -> `ingestLeadFromImport`
  - Auto AI behavior: disabled by default (`triggerAi=false`)
  - Consent requirement: unknown by default
  - Caveat: manual leads should be intentionally triggered for AI only after consent

- `POST /api/v2/leads/import` (manual/API bulk import)
  - Ingest path: route -> `ingestLeadFromImport`
  - Auto AI behavior: only when item-level `triggerAi=true` and consent permits
  - Consent requirement: per-item consent fields should be provided
  - Caveat: bulk route enforces max 100 leads/request

- `POST /api/owner/test-lead` (owner simulator)
  - Ingest path: route -> `ingestLeadFromImport`
  - Auto AI behavior: disabled in ingest; flow is simulated through sandbox numbers
  - Consent requirement: explicit simulated consent
  - Caveat: test-only (+1500555xxxx) sandbox path, not production traffic
