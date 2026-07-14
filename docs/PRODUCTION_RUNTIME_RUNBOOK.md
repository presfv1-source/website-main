# Production Runtime and Recovery Runbook

This is the launch operator's source of truth for LeadHandler background work. The executable registry is `src/lib/cron-manifest.ts`; `vercel.json`, route coverage, and heartbeat coverage are checked against it in tests.

## Runtime guarantees

- Every route requires `Authorization: Bearer $CRON_SECRET`.
- `withCronHeartbeat` records start, finish, success, duration, and result counters in `cron_runs`.
- A database-backed 10-minute run lease allows only one invocation of the same job to execute at a time across app processes. A killed process leaves an unfinished run; the next invocation after lease expiry records `lease_expired_recovered` and resumes the job.
- An overlapping invocation returns HTTP 200 with `{ success: true, skipped: true, reason: "already_running" }`. It does not run business logic and does not create a false successful heartbeat.
- A required job that never completed successfully or is stale fails the owner health check. The watchdog sends an internal alert naming the affected jobs.
- Durable inbound, outbound-text, and CRM write-back queues also use row-level compare-and-set claims and stale-work recovery. The cron lease is not their only concurrency defense.

## Complete job inventory

| Job | Trigger | Work and idempotency | Retry / abandoned-work recovery | Terminal visibility and operator action |
| --- | --- | --- | --- | --- |
| `claim-timeout` | Every 5 min | Finds expired claim offers; `claimTimedOut` metadata and a conditional unassigned update prevent a second reroute. | Whole-job lease; the next run resumes eligible leads. | Heartbeat/watchdog; review unassigned leads and routing, then rerun. |
| `inbound-jobs` | Every 5 min | Provider message SID is unique; each job is atomically changed from pending/failed to processing before orchestration. | Five attempts with bounded exponential backoff; processing older than 10 min is requeued. | Dead rows remain persisted, trigger an alert, and appear in inbound health for protected retry. |
| `sms-queue` | Every 5 min | Each row is atomically leased as processing; the lease value fences completion so a stale worker cannot overwrite a newer one. Compliance is rechecked immediately before sending. | Ten-minute row lease; up to the row's `maxRetries` with bounded delays. | Failed rows remain visible; watchdog reports queue depth and delivery failures. Repair messaging/consent, then retry. |
| `crm-writeback` | Every 5 min | SHA-256 of the versioned payload is the unique durable key; duplicate application calls converge on one persisted job. | Five attempts with bounded exponential backoff; processing older than 10 min is requeued; credentials are re-resolved. | Dead rows remain persisted and appear in integration health. Repair connection/mapping, then retry. |
| `escalation` | Every 15 min | Re-evaluates current next-action state and escalation policy; notification throttles/state prevent repeated alerts. | Whole-job lease; the next run re-evaluates still-eligible leads. | Heartbeat/watchdog and lead timeline; verify the recipient and affected leads. |
| `lead-state` | Every 15 min | Recomputes canonical next action from current lead/messages/tasks and appends history only when state changes. | Whole-job lease; the paged scan safely recomputes next run. | Heartbeat/watchdog; rerun after database recovery and inspect stale next actions. |
| `commitment-timeout` | Every 15 min | Only acts on currently awaiting/rescheduling leads; pursuit state and the recent-send window prevent conflicting nudges. | Whole-job lease; current conversation state is rechecked next run. | Lead action reason/timeline plus heartbeat; review awaiting-commitment leads. |
| `commitment-pursuit` | Every 15 min | Bounded steps 1-5 in lead metadata; current inbound/outbound and eligible state are rechecked before each action. | Whole-job lease; failed actions remain at the previous step and retry later. | Final step creates a broker action; heartbeat/watchdog shows worker failure. |
| `task-escalation` | Every 15 min | Pending tasks become overdue and current ownership/agent availability is rechecked; blocker/reason guards avoid duplicates. | Whole-job lease; overdue tasks remain queryable and are revisited. | Task/lead timeline, owner notification, and heartbeat; resolve or reassign. |
| `watchdog` | Every 15 min | Reads runtime evidence and uses suppressed internal alerting to avoid alert storms. | Whole-job lease; the next run repeats health evaluation. | Internal email and Sentry name stale jobs, dead inbound rows, text queue depth, and carrier failure spikes. |
| `re-engage` | Every 30 min | Lead metadata records a bounded nurture step; opt-out and outbound eligibility are checked every time. | Whole-job lease; failed sends leave the step eligible for a later run. | Heartbeat plus conversation; repair messaging or lead eligibility before rerun. |
| `continuity` | Every 30 min | Rechecks agent reply, next action, task deadline, opt-out, and escalation throttle before rescue. | Whole-job lease; the paged deterministic scan resumes next run. | Lead action queue/timeline and heartbeat; contact or reassign silent handoffs. |
| `sequences` | Hourly | Only active due sequence steps are selected; consent and sending setup are checked; successful sends advance the persisted step. | Whole-job lease; failed steps remain due. | Route counters and heartbeat; inspect the failed step and outbound gate. |
| `crm-sync` | Hourly | Reconciles each connected brokerage's roster/tags using tenant-scoped provider adapters and upserts. | Whole-job lease; a per-connection failure does not stop other brokerages. | Per-brokerage result plus heartbeat/integration health; repair and rerun. |
| `daily-summary` | Hourly | Brokerage timezone selects the send window; an existing same-day in-app summary is the dedupe marker. | Whole-job lease; hourly retry stays inside the local window. | Notification log and heartbeat; verify owner channels and do not duplicate a recorded summary. |
| `trial-emails` | Daily 14:00 UTC | `trialEmailsSent` is the per-milestone marker and is persisted only after successful delivery. | Whole-job lease; a failed milestone retries next day. | Route error counters and heartbeat; repair email delivery. |
| `weekly-report` | Monday 14:00 UTC | A same-period in-app report is the dedupe marker; report generation and recipients are tenant scoped. | Whole-job lease; the period marker makes a repaired manual rerun safe. | Route counters, in-app record, and heartbeat; repair report/recipient/email issues. |

HTTP callers use a 75-second timeout. Queue row leases are deliberately longer so a killed request cannot be reclaimed while it may still be running.

## Replit-compatible scheduling

The repository includes `npm run cron:run -- <target>`. It calls the published HTTPS routes with the secret, runs every job in a cadence group even if a sibling fails, redacts the secret, and exits non-zero if any route fails.

Create six Replit Scheduled Deployments from the production commit and secrets:

| Schedule | Command |
| --- | --- |
| `*/5 * * * *` | `npm run cron:run -- five-minute` |
| `*/15 * * * *` | `npm run cron:run -- quarter-hour` |
| `*/30 * * * *` | `npm run cron:run -- half-hour` |
| `0 * * * *` | `npm run cron:run -- hourly` |
| `0 14 * * *` | `npm run cron:run -- daily` |
| `0 14 * * 1` | `npm run cron:run -- weekly` |

Required secrets are `CRON_SECRET` (at least 32 characters) and `NEXT_PUBLIC_APP_URL` (the exact published `https://` origin). Do not also schedule each route in a second scheduler.

For this pilot release, set `LEADHANDLER_RELEASE_ID=ceo-swarm-2026-07-14-v1` on the same deployment only after typecheck, the complete test suite, and the production build pass. The brokerage Pilot Readiness screen intentionally remains blocked when that exact marker is absent; a local commit or an unpublished Replit workspace is not deployment evidence.

## Post-republish proof

1. Confirm the published commit contains the intended release SHA.
2. Run `npm run cron:run -- inbound-jobs` once. Expect one `ok=true` line and HTTP 200.
3. Run `npm run cron:run -- five-minute` twice at the same time. Each job executes once; a competing request may report `already_running` but must not duplicate work.
4. Open the owner health report. Every required background job must have a successful timestamp. A never-run job is a launch failure.
5. Create a controlled test inbound event, force its first processing attempt to fail, and confirm the persisted job changes from failed to completed after retry.
6. Force one controlled CRM write-back failure and prove the same durable job completes after connection recovery.
7. Use two authorized test agents to claim one controlled lead simultaneously. Confirm one owner, one ownership audit row, one winner, and a clear already-claimed loser.
8. Deactivate or move a test agent after issuing a claim link. The old link must return forbidden and must not assign the lead.
9. Inspect dead inbound/CRM rows, outbound retry depth, carrier failures, and stale jobs. All counts must be zero before the pilot.
10. Save timestamps, controlled record IDs, screenshots, and the release SHA in the launch evidence record.

## Deployment truth

Repository configuration is not proof that production is scheduled. Until the patched commit is republished and all six schedules have successful production heartbeats, runtime readiness is **blocked**. Replit billing or publish restrictions remain a separate external blocker; do not mark the app ready from local tests alone.
