# Test suite — accountability + compliance

This document describes how the LeadHandler test suite verifies the
end-to-end commitment, compliance, and dashboard contracts that came out
of Tasks #93–#97 (commitment spine, scheduling, compliance, trust
center / simulator, weekly report). Task #98 added the scenario coverage
documented below. Task #111 added 5 new test files, the `test:e2e:flows`
script, Playwright agents-page coverage, and the role-visibility spec
(`e2e/role-visibility.spec.ts`) covering FLOW-11..13.

## How to run

| Command                       | What it runs                                                                        |
|-------------------------------|-------------------------------------------------------------------------------------|
| `npm test`                    | Vitest in run mode — every file under `src/**/*.test.ts`.                           |
| `npx vitest <file>`           | Run one file in watch mode (e.g. for local iteration).                              |
| `npm run test:e2e`            | Full Playwright suite under `e2e/` (requires the dev server).                       |
| `npm run test:e2e:flows`      | Playwright smoke subset: agents-page + trust-center + login-dashboard-leads.        |
| `npm run typecheck`           | `tsc --noEmit` over the whole project.                                              |
| `npm run build`               | Production Next.js build (catches route-handler regressions).                       |

The Vitest suite is fully hermetic: it stubs `@/lib/db`,
`@/lib/twilio`, `@/lib/sms/can-send-outbound`, the LLM, and any
networked side-effect at the module boundary. There is **no Postgres,
Twilio, or LLM connection** required to run `npm test`.

The Playwright suite (`e2e/login-dashboard-leads.spec.ts`,
`e2e/trust-center.spec.ts`, `e2e/agents-page.spec.ts`) exercises the
broker dashboard against a running app.  The `test:e2e:flows` script
runs just the flow-critical specs as a lighter smoke subset.

## Scenario → file coverage map

The 15 invariants from `task-98.md` plus 13 ingest-level scenarios from
`task-111.md` map onto the existing + newly added tests as follows.
When you add a new invariant, file a new scenario row and link it to the
test file that owns it.

### Task #98 — Commitment / compliance / dashboard (scenarios 1–15)

| #  | Scenario                                                                  | File(s)                                                                   |
|----|---------------------------------------------------------------------------|---------------------------------------------------------------------------|
| 1  | qualification → `AWAITING_COMMITMENT` with two slots persisted            | `commitment-flow.test.ts`, `e2e-canonical-state-spine.test.ts`            |
| 2  | reply "1" → `COMMITTED_ASSIGNED` + commit/task/notify events              | `commitment-flow.test.ts`, `e2e-canonical-state-spine.test.ts`            |
| 3  | free-form "tomorrow at 4" parses, commits, never restarts qualification   | `commitment-flow.test.ts`, `scheduling-parser.test.ts`                    |
| 4  | vague "Friday morning" → ONE clarifying SMS, no commit yet                | `commitment-flow.test.ts`                                                 |
| 5  | committed + no agent → `COMMITTED_UNASSIGNED` + `ASSIGNMENT_REQUIRED`    | `ensure-accountability-routing.test.ts`                                   |
| 6  | claim-mode timeout → owner escalation exactly once                        | `ensure-accountability-routing.test.ts`                                   |
| 7  | STOP scoped to (brokerage, sender) only                                   | `can-send-outbound.test.ts`, `e2e-stop-start-scope.test.ts`               |
| 8  | START / UNSTOP restores same scope, leaves global suppression intact      | `e2e-stop-start-scope.test.ts`                                            |
| 9  | Twilio status callback prefers SID match; phone fallback; replay idempotent | `twilio-status-resolution.test.ts`                                      |
| 10 | duplicate inbound SMS in short window does not double-commit              | `e2e-inbound-dedupe.test.ts`                                              |
| 11 | Retell voice transcript with commitment routes through accountability     | `e2e-retell-commitment.test.ts`                                           |
| 12 | overdue task escalates to owner exactly once across cron runs             | `task-escalation-dedupe.test.ts`                                          |
| 13 | `/api/overview` `urgent_committed` bucket separate from generic at-risk   | `e2e-overview-urgent-committed.test.ts`, `dashboard-committed-query.test.ts` |
| 14 | `/api/v2/leads/[id]/state` returns events in chronological order          | `e2e-leadstate-timeline.test.ts`                                          |
| 15 | imported lead with `consent unknown` doesn't auto-SMS unless override on  | `can-send-outbound.test.ts`                                               |

### Task #111 — Lead-flow pipeline scenarios (FLOW-01–13)

FLOW-01..10 invoke the real `POST` webhook handler and `processInboundSms` with all
DB, Twilio, and LLM calls mocked at module boundary. FLOW-11..13 cover the three
ingest-layer dedup paths via `ingestLeadFromImport`. Role-visibility scenarios
(product brief FLOW-11..13) are covered by `e2e/role-visibility.spec.ts`.

| #        | Channel / layer            | Scenario                                                                         | File(s)                                          |
|----------|----------------------------|----------------------------------------------------------------------------------|--------------------------------------------------|
| FLOW-01  | Webhook (website + consent)| Consent `opted_in` → AI outreach sent, webhook route returns 200                | `lead-flow-scenarios.test.ts`                    |
| FLOW-02  | Webhook (website, no consent)| Consent `unknown` → no AI SMS, consent flag returned in result               | `lead-flow-scenarios.test.ts`                    |
| FLOW-03  | Webhook (generic + consent)| ExternalLeadId dedup works; AI outreach allowed; routeLead fires on Pro plan     | `lead-flow-scenarios.test.ts`                    |
| FLOW-04  | Webhook (generic, no consent)| Trust-center gate blocks SMS; `canSendOutbound` returns `consent_unknown`      | `lead-flow-scenarios.test.ts`                    |
| FLOW-05  | FUB/CRM import             | `opted_in` consent → `consentedAt` set, `created=true` confirmed                | `lead-flow-scenarios.test.ts`                    |
| FLOW-06  | Inbound SMS (new number)   | Unknown caller → lead created, STOP opt-out honoured, `canSendOutbound` gated   | `lead-flow-scenarios.test.ts`                    |
| FLOW-07  | Inbound SMS (existing lead)| Returning lead message logged; engine runs once; no duplicate lead              | `lead-flow-scenarios.test.ts`                    |
| FLOW-08  | Retell / voice             | Ingest via `ingestLeadFromImport`; commitment flag preserved; SMS path matches  | `lead-flow-scenarios.test.ts`                    |
| FLOW-09  | Demo / test lead           | `source=test` → lead flagged as test, AI outreach skipped                       | `lead-flow-scenarios.test.ts`                    |
| FLOW-10  | Rescue / reactivation      | Rescue reply transitions state to reactivated; opted-out lead gets no outreach  | `lead-flow-scenarios.test.ts`                    |
| FLOW-11  | Role view — agent          | Unauthenticated → redirect; agent leads page + dashboard accessible when authed | `e2e/role-visibility.spec.ts`                    |
| FLOW-12  | Role view — broker/owner   | Broker sees all leads, agents, analytics, rescue, inbox without errors          | `e2e/role-visibility.spec.ts`                    |
| FLOW-13  | Role view — super-admin    | `/app/owner` redirect when unauthed; owner page shows platform controls         | `e2e/role-visibility.spec.ts`                    |

### Task #111 — Additional unit/integration tests

| File                                   | What it tests                                                                            |
|----------------------------------------|------------------------------------------------------------------------------------------|
| `acceptance.test.ts`                   | AT-1–AT-8 pipeline acceptance tests (Essentials vs Pro feature gates, SMS routing)       |
| `trust-center-signals.test.ts`         | 14 trust-centre signal tests (compliance API, score computation, override fields)        |
| `rescue-funnel-counters.test.ts`       | 13 pure-function tests for `computeRescueFunnel` counter semantics                       |
| `simulator-agent-task.test.ts`         | `deriveProductionDecision` + `isUrgentHandoff` + route handler integration verifying `routeResult: hand_off_to_agent` with score/gate evidence |
| `lead-flow-scenarios.test.ts`          | 13 pipeline scenarios: FLOW-01..10 via real `processInboundSms`; FLOW-11..13 via real `ingestLeadFromImport` with db-level mock asserting consent and dedup behavior |
| `dashboard-committed-query.test.ts`    | Regression: `committed_leads` bucket includes both status=committed and conversationState=committed leads |

## Real-handler / real-spine integration tests

Four of the new scenario files (#10, #11, #13, #14) deliberately import
and invoke the **real** exported route handlers / accountability spine
— not local replicas:

  - #10 `e2e-inbound-dedupe.test.ts` → real `POST` from
    `src/app/api/webhooks/twilio/sms/route.ts`
  - #11 `e2e-retell-commitment.test.ts` → real
    `runPostCommitmentFlow` → `ensureCommittedLeadAccountability`
  - #13 `e2e-overview-urgent-committed.test.ts` + `dashboard-committed-query.test.ts`
    → real `GET` from `src/app/api/overview/route.ts`
  - #14 `e2e-leadstate-timeline.test.ts` → real `GET` from
    `src/app/api/v2/leads/[id]/state/route.ts`
  - `lead-flow-scenarios.test.ts` → real `processInboundSms` (FLOW-01..10)
    from `src/lib/pipeline/index.ts` and real `ingestLeadFromImport`
    (FLOW-11..13) from `src/lib/pipeline/ingest.ts`

They mock at the *module boundary* (auth, db, Twilio signature,
downstream pipeline) but the handler's / spine's own filtering,
sorting, dedupe, serialization, state-machine, and persistence code
paths run for real.

## Seeding & fixtures

Tests use **in-memory state objects + module-level `vi.mock()`** rather
than a real DB. Two patterns are in use:

1. **Notebook-style mock state** (`can-send-outbound.test.ts`,
   `twilio-status-resolution.test.ts`,
   `e2e-stop-start-scope.test.ts`,
   `e2e-inbound-dedupe.test.ts`,
   `lead-flow-scenarios.test.ts`):
   - A top-level `state` object holds rows for each table.
   - `vi.mock("@/lib/db")` walks the drizzle `where(...)` AST and
     filters the in-memory rows.
   - Best for tests that need to query the same shape multiple times.

2. **Per-call sequential chains** (`commitment-flow.test.ts`,
   `ensure-accountability-routing.test.ts`,
   `e2e-retell-commitment.test.ts`):
   - Each `db.select()` call is queued via
     `mockSelect.mockReturnValueOnce(makeSelectChain([row]))`.
   - Best for tests that walk a known sequence of DB reads.

When you add a scenario:

- Pick the pattern that matches the code under test (notebook for
  query-shape tests, sequential for handler-flow tests).
- Stub the *outermost* side effects only (Twilio send, calendar
  create, Retell SDK, LLM client). Keep the business logic running so
  the test exercises the real state machine.
- If you mock `@/lib/commitment/ensure-accountability`, document why —
  the enforcement function is the spine and should usually be exercised
  end-to-end.

## Adding a new scenario

1. Identify the invariant. Write it as a one-line sentence:
   subject, trigger, expected outcome.
2. Pick (or create) a test file from the tables above.
3. Use the existing fixture-builders (`makeSelectChain`,
   `makeUpdateChain`, `makeInsertChain` in `commitment-flow.test.ts`,
   or `makeChain` in `ensure-accountability-routing.test.ts`).
4. Assert against:
   - the canonical state (`getCanonicalLeadState`),
   - the lead-event types written via `recordLeadEvent`,
   - the agent-task `taskType` + `deadline`,
   - the downstream call shape (`runPostQualificationDownstream`
     argument: `{ committed, channel, escalated }`).
5. Update the tables above with the new row.

## Playwright

Four specs live under `e2e/`:

| File                               | What it covers                                                               |
|------------------------------------|------------------------------------------------------------------------------|
| `login-dashboard-leads.spec.ts`    | Public smoke + authenticated broker login → dashboard → leads navigation    |
| `trust-center.spec.ts`             | Trust Center simulator flow (consent signals, override controls)            |
| `agents-page.spec.ts`              | Agents page: invite, table render, team stats, responsive layout            |
| `role-visibility.spec.ts`          | FLOW-11..13: unauthenticated redirects + per-role UI for agent / broker / owner |

The `npm run test:e2e:flows` script runs all four as a smoke subset.
Full authenticated tests (marked `test.skip` when credentials are absent)
require a running server and the corresponding env vars:
- `TEST_USER_EMAIL` / `TEST_USER_PASSWORD` — broker-level account
- `AGENT_EMAIL` / `AGENT_PASSWORD` — agent-level account (FLOW-11 authed tests)
- `OWNER_EMAIL` / `OWNER_PASSWORD` — super-admin account (FLOW-13 authed tests)

The accountability + compliance invariants (#1–#15) are all
server-side state-machine properties — Vitest covers them
deterministically without browser overhead.

## CI plumbing

- Vitest is the only required suite in `npm test`. Adding a new file
  under `src/**/*.test.ts` automatically picks it up via
  `vitest.config.ts`.
- Playwright is opt-in via `npm run test:e2e`. The `test:e2e:flows`
  alias runs just the three flow-critical specs.
- `npm run typecheck` is the strongest static guarantee — keep it green
  before merging.
