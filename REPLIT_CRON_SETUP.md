# Replit Cron Setup

This project secures cron routes with `Authorization: Bearer $CRON_SECRET`.

The canonical job list is `src/lib/cron-manifest.ts`, and the complete failure/recovery contract is in `docs/PRODUCTION_RUNTIME_RUNBOOK.md`. Tests fail if that manifest, `vercel.json`, or the route inventory drift apart.

## Preferred Replit Scheduled Deployments

Create these six schedules from the production commit. The runner calls every route in the cadence group, continues when a sibling fails, and exits non-zero after reporting failures.

- `*/5 * * * *` -> `npm run cron:run -- five-minute`
- `*/15 * * * *` -> `npm run cron:run -- quarter-hour`
- `*/30 * * * *` -> `npm run cron:run -- half-hour`
- `0 * * * *` -> `npm run cron:run -- hourly`
- `0 14 * * *` -> `npm run cron:run -- daily`
- `0 14 * * 1` -> `npm run cron:run -- weekly`

Required deployment secrets: `CRON_SECRET` (32+ characters) and `NEXT_PUBLIC_APP_URL` (the published HTTPS origin). Do not configure both these groups and a second copy of the individual routes.

## Required before scheduling

1. Set `CRON_SECRET` in Replit Secrets.
2. Confirm production base URL in `NEXT_PUBLIC_APP_URL`.
3. Use HTTPS URLs only.

## Required launch schedules

- `*/15 * * * *` -> `https://<your-domain>/api/cron/commitment-pursuit`
- `*/15 * * * *` -> `https://<your-domain>/api/cron/commitment-timeout`

## Required reliability schedules (zero-miss layer — DO NOT SKIP)

- `*/5 * * * *` -> `https://<your-domain>/api/cron/inbound-jobs` — retries failed inbound processing; without it a failed inbound message is never retried
- `*/5 * * * *` -> `https://<your-domain>/api/cron/sms-queue` — drains the outbound retry queue (previously unscheduled anywhere)
- `*/15 * * * *` -> `https://<your-domain>/api/cron/watchdog` — alerts on stale crons, failed inbound jobs, queue depth, delivery-failure spikes

- `*/5 * * * *` -> `https://<your-domain>/api/cron/crm-writeback` - retries failed CRM notes, status updates, transcripts, and appointments from the durable queue

## Recommended additional schedules (existing routes)

- `*/15 * * * *` -> `https://<your-domain>/api/cron/lead-state`
- `*/15 * * * *` -> `https://<your-domain>/api/cron/escalation`
- `*/15 * * * *` -> `https://<your-domain>/api/cron/task-escalation`
- `*/30 * * * *` -> `https://<your-domain>/api/cron/re-engage`
- `*/5 * * * *` -> `https://<your-domain>/api/cron/claim-timeout`
- `0 * * * *` -> `https://<your-domain>/api/cron/sequences`
- `0 * * * *` -> `https://<your-domain>/api/cron/crm-sync`
- `0 * * * *` -> `https://<your-domain>/api/cron/daily-summary` (the route sends only when each brokerage's local summary hour is due)
- `0 14 * * *` -> `https://<your-domain>/api/cron/trial-emails`
- `0 14 * * 1` -> `https://<your-domain>/api/cron/weekly-report`
- `*/30 * * * *` -> `https://<your-domain>/api/cron/continuity`

## Header to include on every cron

- `Authorization: Bearer <CRON_SECRET>`

## Manual verification curls

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://<your-domain>/api/cron/commitment-pursuit"
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://<your-domain>/api/cron/commitment-timeout"
```

Expected: JSON with `success: true` and counters.
