# Follow Up Boss controlled production smoke test

Run this only with an explicitly approved Follow Up Boss **account owner** and a disposable contact. Follow Up Boss restricts webhook management to the account owner. Never paste API keys, OAuth tokens, registered-system keys, webhook secrets, or full provider response bodies into this evidence file.

## Preconditions

- `NEXT_PUBLIC_APP_URL` is the production HTTPS origin.
- `FUB_SYSTEM_NAME` and `FUB_SYSTEM_KEY` identify LeadHandler's registered FUB system.
- For OAuth: `FUB_CLIENT_ID`, `FUB_CLIENT_SECRET`, and `FUB_REDIRECT_URI` match the registered application.
- Production cron invokes `/api/cron/crm-sync`, `/api/cron/inbound-jobs`, and `/api/cron/crm-writeback` with the configured cron authorization.
- The broker confirms which FUB account identifier should appear in LeadHandler Settings.

## Evidence record

Fill this in during the run. IDs are allowed; credentials and customer data are not.

| Evidence | Value |
|---|---|
| UTC start | |
| LeadHandler brokerage ID | |
| Broker-safe FUB account ID shown | |
| Controlled FUB person ID | |
| LeadHandler lead ID | |
| `peopleCreated` webhook ID | |
| `peopleUpdated` webhook ID | |
| Unique note marker | `LH-FUB-SMOKE-<UTC>` |
| Final cleanup owner/time | |

## Test sequence

1. Connect from LeadHandler Settings using the FUB account owner. Confirm Connection says **Credential verified** and shows the expected account identifier.
2. Confirm Lead intake says **Ready · not tested yet**, not a live-success claim. Confirm Write-back says **Not tested yet**.
3. In FUB, list LeadHandler's registered webhooks and confirm exactly one active `peopleCreated` and one active `peopleUpdated` callback for this brokerage. Both callback URLs must use production HTTPS and contain a per-brokerage secret; do not copy that URL into evidence.
4. Create one disposable FUB person named `LH Pilot <UTC>` with a controlled phone and email. Record only its FUB person ID.
5. Confirm the webhook returns within 10 seconds and one completed `followupboss` event appears in the owner inbound-job health evidence. Confirm exactly one tenant-scoped LeadHandler lead appears with the same external ID. Record the LeadHandler lead ID. The health panel must now show a real **Last received** timestamp.
6. Update the same FUB person's stage and assigned agent. Confirm the existing LeadHandler lead updates without creating a duplicate, ownership follows the active scoped mapping, and a lower stage cannot regress a committed/converted lead.
7. Replay the exact same signed webhook notification once. Confirm the event is acknowledged as a duplicate, no second inbox row is created, and the same LeadHandler lead remains the only record.
8. Add a LeadHandler note containing the unique marker and make one controlled status transition. Confirm each appears exactly once in FUB. The health panel must now show **Last success**.
9. In a non-production provider stub only, return one 503 while the background worker resolves the webhook resource. Confirm the durable `followupboss` job becomes `failed`, receives a future retry time, and later completes once. Never induce a real FUB outage.
10. Temporarily disable delivery of a test webhook or use the reconciliation control after approval. Confirm scheduled reconciliation recovers the changed person from the saved cursor without duplicate creation.
11. Disconnect and confirm both registered webhook IDs are removed. If LeadHandler reports a cleanup warning, remove the IDs manually in FUB before closing the test.
12. Delete only the disposable FUB person and LeadHandler lead created for this run, then record cleanup owner/time.

## Pass criteria

- Correct account identity and owner-level webhook permission are proven.
- Exactly two required webhooks exist, callbacks authenticate, and at least one real inbound timestamp exists.
- Create, update, assignment, stage monotonicity, duplicate replay, note write-back, and status write-back pass.
- A forced local provider failure is durably retried rather than lost.
- Disconnect removes the remote webhooks, and controlled artifacts are deleted.

Registration IDs or an empty queue alone do **not** count as end-to-end proof. Until steps 4 and 8 pass, the health UI must remain explicitly untested.
