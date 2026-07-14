# Replit Agent Prompt — Final Pilot Deploy

You are operating on LeadHandler.ai (premium AI lead conversion system for real estate brokerages).

Do not rebuild the product. Verify, deploy, schedule crons, run smoke tests, and only fix deploy/runtime issues.

## What this app is

LeadHandler captures leads from webhook/CRM/SMS/voice, qualifies them, gets a committed callback/consultation, routes to an agent, and keeps owner visibility for exceptions.

## What Cursor fixed in this patch

1. Webform consent hardening:
   - `src/lib/pipeline/index.ts`
   - `src/app/api/webhooks/leads/route.ts`
   - Webform/default leads no longer get `consentStatus=explicit` by default.
   - AI trigger is now consent-gated for webform route inputs.
2. Commitment pursuit cron hardening:
   - `src/app/api/cron/commitment-pursuit/route.ts`
   - Added `commitment_pending` coverage.
   - Added explicit `scanned/pursued/escalated/skipped/errors` summary counters.
   - Keeps per-lead error isolation and no single-lead crash behavior.
3. Agent handoff failure visibility:
   - `src/lib/commitment/confirmation.ts`
   - SMS/email handoff results are now tracked.
   - Partial failures emit lead events.
   - If both channels fail, lead is flagged with `needsActionReason=no_agent_response` and owner gets in-app escalation.
4. FUB onboarding callback path correction:
   - `src/app/api/integrations/followupboss/callback/route.ts`
   - Redirect now lands on a valid onboarding step.
5. FUB API-key connect warning visibility:
   - `src/app/api/integrations/followupboss/apikey/route.ts`
   - Returns warning when `NEXT_PUBLIC_APP_URL` is missing and webhooks cannot auto-register.
6. Vercel cron parity update:
   - `vercel.json` now includes `/api/cron/commitment-pursuit`.

## Files changed/new in this hardening batch

- `src/lib/pipeline/index.ts`
- `src/app/api/webhooks/leads/route.ts`
- `src/app/api/cron/commitment-pursuit/route.ts`
- `src/lib/commitment/confirmation.ts`
- `src/app/api/integrations/followupboss/callback/route.ts`
- `src/app/api/integrations/followupboss/apikey/route.ts`
- `vercel.json`
- `.env.example`
- `REPLIT_CRON_SETUP.md`
- `LEAD_SOURCE_MATRIX.md`
- `PRODUCTION_ENV_CHECKLIST.md`
- `scripts/smoke-test-final-pilot.md`
- `audit-working-notes.md`
- `PATCH_CONTENTS.md`

## Commands to run

```bash
npm install
npm run typecheck
npm run build
npm run lint
npm test
```

If build/test fail, report exact failing output and whether it is env-related vs code-related.

## Env vars to verify before deploy

See `PRODUCTION_ENV_CHECKLIST.md`.

Minimum critical: `DATABASE_URL`, `NEXT_PUBLIC_APP_URL`, `CRON_SECRET`, Twilio vars, Clerk vars, Stripe vars, OpenAI key, Resend key, Retell vars (if voice), Google OAuth vars (if calendar), FUB vars (if FUB).

## Replit cron setup

Use `REPLIT_CRON_SETUP.md`.

Required launch crons:
- `/api/cron/commitment-pursuit` every 15 min
- `/api/cron/commitment-timeout` every 15 min

## Manual curl checks

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://<your-domain>/api/cron/commitment-pursuit"
curl -sS -H "Authorization: Bearer $CRON_SECRET" "https://<your-domain>/api/cron/commitment-timeout"
```

## Production smoke tests

Run every step in `scripts/smoke-test-final-pilot.md` and mark pass/fail.

## Go / no-go criteria

Go only if:
1. Lead can enter from at least one real source.
2. AI qualifies and offers slots.
3. Lead can commit and handoff reaches agent SMS + email (+ics).
4. Commitment pursuit/timeout crons run with auth and escalate silent leads.
5. Owner sees exceptions in dashboard.

No-go if any of the above fail in production runbook.

## P0 blockers remaining

- Production build needs valid real Clerk publishable key in env (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`); dummy keys fail Next prerender.
- Full lint/test suite has existing unrelated failures in this codebase baseline; do not treat every failing test as introduced by this patch.

## P1 caveats to communicate to broker #1

- Business-hours callback windows are the safe default unless calendar free/busy verification confirms a slot.
- Exceptions are owner-dashboard surfaced; not all exception types have push channels.
- FUB historical leads require explicit `Sync FUB Now`; webhook only covers new/updated activity.
- Imported CRM/FUB leads do not auto-text unless consent override is intentionally enabled.

## Mandatory warnings

1. The 11-file FUB diagnostic zip alone is not runnable; full app is required.
2. FUB imports will not auto-text unless CRM consent override / assume-consent setting is enabled.
3. Agents do not need to use the app in the happy committed path, but owners still need the app for exceptions and recovery.
