# Final Pilot Hardening Audit Notes

Date: 2026-05-24
Workspace: `leadhandler-project`

## Baseline Command Results

- `npm install` -> PASS
  - Installed dependencies successfully.
- `npm run typecheck` (baseline) -> PASS
- `npm run build` (baseline) -> FAIL
  - Failed without full env (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` missing/invalid in build context).
- `npm run lint` (baseline) -> FAIL
  - Existing repo-wide lint errors (many `no-explicit-any`, unrelated to this patch batch).
- `npm test` (baseline) -> FAIL
  - Existing suite failures and env-dependent failures; not all are caused by this hardening batch.

## Detailed Findings / Fixes

### 1) Webform consent safety

- **Files inspected**: `src/lib/pipeline/index.ts`, `src/app/api/webhooks/leads/route.ts`
- **What it does**: Handles webform/universal leads route and passes into canonical ingest.
- **Issue found**: Webform path was defaulting to `consentStatus: "explicit"` even when no explicit consent payload existed.
- **Fix made**:
  - Added consent fields to `processWebformLead` input.
  - Default now stores unknown consent unless explicit values are supplied.
  - AI trigger for webform now only activates when `triggerAi=true` and consent status is valid (`opted_in|explicit|implied`).
  - Added safe log when trigger requested but consent is missing.
  - Wired consent/trigger fields through `/api/webhooks/leads`.
- **Verification status**:
  - Typecheck passes after edit.
  - Code inspection confirms no unconditional explicit-consent default remains in this path.

### 2) Commitment pursuit cron hardening

- **File inspected**: `src/app/api/cron/commitment-pursuit/route.ts`
- **What it does**: Pursues silent leads after slot offers and escalates exhausted cases.
- **Issue found**:
  - Summary payload lacked explicit error counters requested for operator testing.
  - Did not include `commitment_pending` as a pursuit-eligible slot-silence state.
- **Fix made**:
  - Added `commitment_pending` to eligible conversation states.
  - Added run summary counters: `scanned`, `pursued`, `skipped`, `escalated`, `reset`, `errors`, `capReached`.
  - Counted per-lead exceptions into `errors` without breaking entire cron run.
- **Verification status**:
  - Typecheck passes.
  - Code inspection confirms route still enforces cron auth and per-lead try/catch isolation.

### 3) Agent handoff delivery failure visibility

- **File inspected**: `src/lib/commitment/confirmation.ts`
- **What it does**: Sends lead confirmation + agent handoff SMS/email/calendar after commit.
- **Issue found**:
  - Agent handoff helper swallowed SMS/email failures internally.
  - Caller could not reliably detect partial/total handoff failure for owner visibility.
- **Fix made**:
  - `sendAgentHandoffNotification()` now returns structured delivery result:
    - `smsSent`, `emailSent`, `missingPhone`, `missingEmail`, error strings.
  - Caller now records partial failures as lead events.
  - If both channels fail, lead is flagged `needsActionReason: "no_agent_response"` and owner in-app escalation notifications are created.
- **Verification status**:
  - Typecheck passes.
  - Code inspection confirms this does not remove existing happy-path flows; it adds failure visibility.

### 4) FUB callback onboarding step correctness

- **File inspected**: `src/app/api/integrations/followupboss/callback/route.ts`
- **What it does**: OAuth callback handler for Follow Up Boss connection.
- **Issue found**: Redirect URL used onboarding `step=5` while onboarding is 4-step flow.
- **Fix made**: Redirect changed to `step=4`.
- **Verification status**: Typecheck passes; code path now points to a valid onboarding step.

### 5) FUB API key connect warning visibility

- **File inspected**: `src/app/api/integrations/followupboss/apikey/route.ts`
- **What it does**: API-key based Follow Up Boss connect + webhook registration.
- **Issue found**: When `NEXT_PUBLIC_APP_URL` is missing, webhook registration skip was only logged server-side.
- **Fix made**: Added API response `warnings[]` with explicit operator-facing warning when app URL is missing.
- **Verification status**: Typecheck passes and warning is now exposed to UI/client caller.

### 6) Cron schedule parity file

- **File inspected**: `vercel.json`
- **What it does**: Deployment cron definitions (Vercel reference only).
- **Issue found**: `commitment-pursuit` cron definition missing.
- **Fix made**: Added `/api/cron/commitment-pursuit` every 15 minutes.
- **Verification status**: JSON valid by inspection.

## Post-fix verification commands

- `npm run typecheck` -> PASS
- `npm run build` with temporary required env placeholders -> FAIL
  - Fails on Clerk publishable key validity check during prerender (`/dev/seed`), which is env/config dependent.
  - Exact blocker: invalid dummy `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`.

## Deliverables created

- `.env.example`
- `REPLIT_CRON_SETUP.md`
- `LEAD_SOURCE_MATRIX.md`
- `PRODUCTION_ENV_CHECKLIST.md`
- `scripts/smoke-test-final-pilot.md`
- `REPLIT_FINAL_CONTEXT_AND_DEPLOY.md`

## Remaining caveats captured for handoff

- Build requires real, valid Clerk publishable key in target env.
- Existing repository lint/test failures remain and are documented as baseline-existing.
