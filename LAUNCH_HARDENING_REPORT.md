# Launch Hardening Report

_Last updated: 2026-05-29_

This is the honest, final readiness statement for LeadHandler.ai. It records what
the launch documentation set covers, the exact verification commands run and
their results, the remaining blockers, and explicit go/no-go verdicts for three
milestones: **demos**, **first paid pilot**, and **full public launch**.

> Scope note: this task is **documentation-only** (no code changes). Code-level
> fixes are delivered by the separate SMS and billing/security hardening tasks.
> This report describes the state of the canonical workspace as verified on the
> date above.

---

## 1. Documentation produced

| Doc | Purpose |
| --- | --- |
| `SOURCE_OF_TRUTH_REPORT.md` | Declares the running workspace canonical; inventories all zip/txt exports and marks them ignore/delete. |
| `PRODUCTION_ENV_CHECKLIST.md` | Every env var the app reads — purpose, source, verification — with no secret values. |
| `SECURITY_ROUTE_AUDIT.md` | Production status of every debug/test/health/diagnostic/dev/admin route. |
| `FINAL_LAUNCH_SMOKE_TEST.md` | Founder-runnable end-to-end checklist (signup → handoff → billing → security). |
| `LAUNCH_HARDENING_REPORT.md` | This file — verdicts and external action items. |

## 2. Verification commands and exact results

Run on the canonical workspace on 2026-05-29:

| Command | Result | Detail |
| --- | --- | --- |
| `npm run typecheck` | **PASS** (exit 0) | `tsc --noEmit` clean, no errors. |
| `npm run build` | **PASS** (exit 0) | `next build` completed; all routes compiled and prerendered. (Production prerender of auth pages needs a real `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, which is present in this environment.) |
| `npm run test` | **FAIL** (exit 1) | `5 failed | 424 passed (429)`, `2 failed | 41 passed (43)` files. See breakdown below. |

> Note: earlier project notes (`PATCH_CONTENTS.md`,
> `REPLIT_FINAL_CONTEXT_AND_DEPLOY.md`) recorded typecheck PASS but build/lint/test
> FAIL. As of this run, **typecheck and build now PASS**; only a small, isolated
> set of unit tests fail. Those older notes are stale on this point.

### Failing tests (exact)

All 5 failures are in 2 files and are **pre-existing test-vs-code drift**, not
regressions introduced here (no code was changed in this task):

1. `src/__tests__/acceptance.test.ts`
   - `AT-1: Essentials — inbound SMS → owner gets summary, NO agent notification, lead unassigned`
   - `AT-2: Essentials — manual assign triggers agent notification exactly once`
   - Cause: outdated test mocks for the SMS/notification path. **Already owned by
     the existing task "Fix outdated test mocks so the acceptance test suite runs
     green again."**
2. `src/__tests__/commitment-pursuit.test.ts`
   - `fires step 1 soft-check SMS when proposedSlotsAt is 31 minutes old and step is 0`
   - `skips and resets the pursuit counter when the lead replied after the last outbound`
   - `step 5 final: flips status to needs_action, notifies owner, sends NO 6th SMS`
   - Cause: the test asserts response counter fields (`json.sent`, `json.reset`)
     that the route no longer returns under those names (the route now spreads a
     `result` object). This is an assertion/shape mismatch, not a runtime defect
     in the cron itself.

**These do not block demos or a controlled pilot**, but they must be green before
full public launch so the safety-net behavior stays regression-protected.

## 3. What the docs confirm is in good shape

- **Required secrets are validated at boot** (`DATABASE_URL`, `SESSION_SECRET`,
  `CRON_SECRET`, `INTEGRATION_ENCRYPTION_KEY`) — the app refuses to start
  misconfigured.
- **No debug/diagnostic route leaks tenant or secret data** unauthenticated.
  Every env/config-exposing diagnostic is super-admin gated; `/api/health` is
  the only public diagnostic and is intentionally data-free.
- **`/audit-preview` is off by default** (needs `AI_AUDIT_ENABLED=true` +
  `AI_AUDIT_TOKEN`, constant-time compared).
- **All `/api/cron/*` routes require `CRON_SECRET`.**
- **Compliance gates exist**: first-message disclosure + STOP/START, outbound
  SMS consent gate, CRM-import unknown-consent guard, `A2P_READY` gate.
- **Billing webhook** handles `invoice.payment_failed` → `past_due` and owner
  notifications are plan-independent.

## 4. Remaining blockers / risks

| # | Item | Severity | Owner |
| --- | --- | --- | --- |
| 1 | 5 unit tests failing (acceptance mocks + commitment-pursuit assertion drift). | Medium | Separate test/mocks task + commitment-pursuit task |
| 2 | A2P 10DLC campaign approval is external and pending; `A2P_READY` must stay `false` until Twilio approves. | High for scaled SMS | Preston (Twilio) |
| 3 | `LLM_API_KEY` is optional; if unset, `/api/llm/reply` is open. Set it in prod. | Low/Medium | Preston (env) |
| 4 | Email depends on the Replit Resend connector being connected with a verified sender. | Medium | Preston (Resend) |
| 5 | Cron scheduling must be active in the deploy target (`vercel.json` crons, or Replit scheduler). | High | Preston (deploy config) |

## 5. Go / No-Go verdicts

### Demos — **GO**
Typecheck and build pass; the full happy path (signup → onboarding → number →
consent → first-message disclosure → STOP/START → qualification → commitment →
handoff → cancel) is implemented and runnable. Use a test brokerage and test
Stripe card. The failing unit tests do not affect a guided demo.

### First paid pilot (1 controlled brokerage) — **CONDITIONAL GO**
Proceed **only after** Preston completes the external items:
1. All required production secrets set (see `PRODUCTION_ENV_CHECKLIST.md`).
2. Twilio sender configured; `A2P_READY=false` and `TWILIO_SKIP_PURCHASE=false`.
3. Resend connector connected with a verified sender.
4. Cron schedules active (commitment-pursuit + commitment-timeout at minimum).
5. `FINAL_LAUNCH_SMOKE_TEST.md` run end-to-end on production with all critical
   steps passing (especially C4 handoff, E2 payment-failed, F2 cron auth).
A pilot can run on long-code SMS at low volume while A2P approval is pending.

### Full public launch — **NO-GO (until)**
Hold until:
1. A2P 10DLC campaign is **approved** and `A2P_READY=true`.
2. The 5 failing unit tests are green (regression protection for the
   notification and commitment-pursuit safety nets).
3. The production smoke test has passed at least once on the live domain.
4. `LLM_API_KEY` set so `/api/llm/reply` is not open at public scale.

## 6. What Preston must do outside the codebase

1. **Twilio:** complete A2P 10DLC brand + campaign registration; once approved,
   set `A2P_READY=true` and (preferably) a `TWILIO_MESSAGING_SERVICE_SID`.
2. **Secrets:** populate every Required/Conditional var from
   `PRODUCTION_ENV_CHECKLIST.md` in the deploy target's Secrets.
3. **Resend:** connect the Replit Resend integration and verify a sending
   domain/from address.
4. **Stripe:** create live products/prices, set the webhook to
   `/api/webhooks/stripe`, and subscribe to the invoice + subscription events.
5. **Clerk:** use live keys; set sign-in/up paths to `/login` and `/signup`.
6. **Cron:** ensure the scheduler (Vercel crons / Replit scheduler) is active and
   sends `Authorization: Bearer $CRON_SECRET`.
7. **Domain:** set `NEXT_PUBLIC_APP_URL` to the real live URL before connecting
   FUB or registering any webhooks.
8. **Run the smoke test** in `FINAL_LAUNCH_SMOKE_TEST.md` on production and record
   pass/fail per step.
