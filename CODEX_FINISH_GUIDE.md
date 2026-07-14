# CODEX FINISH GUIDE — Lead Conversion Layer build (Phases 2–4)

**Read this first.** This tree is `leadhandler-merged-2026-07-09` — the deliberate merge of the two forked zips (`leadhandler-web-orchestrator-v2-10x.zip` backend + `leadhandler-source-2026-07-09-ui-polish.zip` UI) **plus the completed Phase 1 zero-miss reliability layer**. It supersedes BOTH old zips. Never layer old zips on top of it.

**State when handed off (all verified):** `npx tsc --noEmit` clean · focused vitest gate **197/197 green** (18 files, incl. 21 golden replay cases) · `npm run build` passes with synthetic env. Local git history in this folder documents every step (`git log`).

Your job: **Phase 2 (universal intake) → Phase 3 (CRM write-back + one-tap claim) → Phase 4 (gates + live smoke)**, in that order.

---

## Ground rules (do not violate)

1. **The gate, after every phase** (all must pass before moving on):
   ```
   npx tsc --noEmit
   npx vitest run src/__tests__/conversation-orchestrator.test.ts src/__tests__/conversation-replay.test.ts src/__tests__/twilio-inbound-routing.test.ts src/__tests__/consent-policy.test.ts src/__tests__/resolve-sender.test.ts src/__tests__/lead-flow-scenarios.test.ts src/__tests__/acceptance.test.ts src/__tests__/commitment-flow.test.ts src/__tests__/is-test-lead-safety.test.ts src/__tests__/qualified-lead-recipients.test.ts src/__tests__/resolve-owner-channels.test.ts src/__tests__/retell-voice-turn.test.ts src/__tests__/test-lead-cleanup.test.ts src/__tests__/simulator-agent-task.test.ts src/__tests__/inbound-jobs.test.ts src/lib/voice/realtime-call.test.ts src/lib/voice/realtime-tools.test.ts src/lib/leads/operating-state.test.ts
   npm run build   # needs synthetic env: NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_Y2xlcmsuZXhhbXBsZS5jb20k + the four vars in vitest.setup.ts
   ```
   `vitest.setup.ts` provides dummy env for tests. Full vitest has pre-existing unrelated failures — the focused list above is the real signal. Next 16 build does NOT run ESLint; don't "fix" pre-existing `as any` lint debt.
2. **Never break:** consent gates (`canSendOutbound` fails closed; NEVER fabricate consent), first-SMS AI-identity + STOP disclosure (centralized in `src/lib/sms/first-message-disclosure.ts`, applied inside `src/lib/twilio.ts` + `src/lib/sms.ts`), STOP/START/HELP + natural-language opt-out handling, fail-closed brokerage resolution (`src/lib/twilio-inbound-routing.ts`), the 21 replay golden cases, test-lead safety (`isSimulatedDestination` +1500555… range, `leads.isTest` fail-closed blocks).
3. **Migrations:** journal-generated only (`npm run db:generate` after editing `src/lib/db/schema.ts`; runner is `npm run db:migrate` → `scripts/migrate.ts`). Make generated SQL idempotent (`IF NOT EXISTS`) like `drizzle/0008_nasty_stepford_cuckoos.sql`. All additive — rollback is always "redeploy previous zip".
4. **Broker-facing copy:** friendly language only (see `src/lib/brokerCopy.ts` pattern: "Lead Intake Link", "Secure Intake Key"). No provider jargon outside owner/super-admin surfaces.
5. Commit per work bucket with clear messages (local git is already initialized).

## What Phase 1 built (reuse it — don't reinvent)

- `src/lib/inbound/jobs.ts` — durable `inbound_jobs` (unique `messageSid` = dedupe claim; **channel column already supports "email"** — the email intake plugs in here). `enqueueInboundJob` / `runInboundJob` (atomic claim → dispatch → complete/fail with backoff, alerts on first failure + dead) / `drainInboundJobs` / `getInboundJobBacklog`.
- Webhook pattern to copy (`src/app/api/webhooks/twilio/sms/route.ts` tail): validate → enqueue → **500 if the enqueue INSERT fails so the provider retries** → fire-and-forget `runInboundJob` → 200.
- Pipeline (`src/lib/pipeline/index.ts`): `insertInboundMessageOnce` (idempotent inbound insert by twilioSid), `hasOutboundForSourceSid` retry guard (all outbound message metadata now stamps `sourceMessageSid`), AI-reply failures RETHROW (job records/retries them) + set `needsActionReason: "inbound_processing_failed"`.
- `src/lib/cron-heartbeat.ts` — `withCronHeartbeat(name, fn)` wraps all 16 cron routes; `EXPECTED_CRON_JOBS` registry; **register any new cron there AND in `vercel.json` AND `REPLIT_CRON_SETUP.md`**.
- `app/api/cron/inbound-jobs` + `sms-queue` (both */5) + `watchdog` (*/15). Owner surfaces: `app/api/owner/qa/health` (runtime signals), `app/api/owner/inbound-health` (GET list / POST `{jobId}` retry).

---

# PHASE 2 — Universal intake

**Goal:** every lead source can flow in: portal-alert emails (Zillow/Realtor.com/Homes.com), any website form, Zapier/webhook (already exists). The marketing homepage FAQ already CLAIMS email intake works (`src/app/(marketing)/page.tsx` ~line 46) — make it true.

**The one funnel:** `ingestLeadFromImport(NormalizedLeadInput)` in `src/lib/pipeline/ingest.ts` (interface at top of file). ALL new intake = thin adapter → this function. It gives you dedupe (externalLeadId, then phone window/global), intakeLogs, consent upgrade-only, ingest warnings, lead events, and AI first contact via `sendCrmLeadOutreach` when `triggerAi` && consent gate passes. Existing generic webhook: `POST /api/webhooks/lead` (auth: brokerageId + `webhookSecret` via `x-leadhandler-secret`).

### 2a. Resend inbound email
- **External setup (Preston does in Resend dashboard, do FIRST — MX propagation lag):** inbound domain `in.leadhandler.ai`, MX record, webhook → `https://leadhandler.ai/api/webhooks/email-inbound`, store signing secret as `RESEND_INBOUND_SIGNING_SECRET` (add to `src/lib/env.mjs` with `.default("")` + document in `PRODUCTION_ENV_CHECKLIST.md`).
- **Migration:** `brokerages.publicIntakeToken` varchar(16) UNIQUE (generate 12-char base32, crypto-random; backfill for existing rows in the migration or lazily on settings-page read) + `brokerages.emailIntakeTriggerAi` boolean default true. Forwarding address = `leads-{token}@in.leadhandler.ai`. Deliberately NOT the webhookSecret (an email address gets pasted around; the secret is an API credential).
- **New route `app/api/webhooks/email-inbound/route.ts`:** verify Resend/svix signature FAIL CLOSED (401) → parse to-address token → resolve brokerage (unknown token → 200 + log to `webhook_events`, no processing) → `enqueueInboundJob({ channel: "email", messageSid: <resend email id>, payload })` → 500-on-enqueue-failure → fire `runInboundJob` → 200. (Same shape as the Twilio route tail.)
- **Wire the email channel in `src/lib/inbound/jobs.ts`:** replace the `channel === "email"` throw with a call to your new processor.
- **New `src/lib/email-intake/`:**
  - `parse.ts` — `detectPortal(from, subject)` → `zillow | realtor | homescom | generic`. Deterministic label-anchored regex parsers per portal (name/phone/email/property/price/message), each stamping `sourceDetail: "email:zillow:v1"` etc. Generic fallback: phone/email regex + name heuristic. **LLM fallback** (reuse the OpenAI client pattern from `src/lib/llm.ts`, strict JSON schema, validate output) — always adds ingest warning `email_parsed_by_ai`.
  - `adapter.ts` — parsed → `NormalizedLeadInput`: `source` = portal slug; **`consentStatus` left UNSET → resolves to "unknown" → outbound stays gated by `canSendOutbound` + brokerage `importConsentOverride`/`assumeConsentForCrmImports`, exactly like CRM imports. NEVER set implied/explicit for email leads.** `triggerAi` = `brokerage.emailIntakeTriggerAi`. No phone parsed → still create the lead with `needsActionReason: "missing_phone"`, never trigger AI.
- **Source slugs:** add `"homescom"` and `"email"` to the KNOWN_SOURCES allowlist in `ingest.ts` (~line 421); display labels in `formatSource` (`src/lib/sms/formatters.ts`): "Homes.com" / "Email Lead"; confirm `isImportedSource` (`src/lib/sms/can-send-outbound.ts`) treats them as imported (consent-gated).

### 2b. Hosted public intake form
- `app/(public)/intake/[token]/page.tsx` — brokerage-branded minimal form: name, mobile, email, buying/selling, message, **required TCPA consent checkbox** with explicit disclosure ("I agree to receive text messages… Reply STOP to opt out."). Honeypot field + IP rate limit (reuse `rateLimitByIp` from `src/lib/rate-limit.ts`).
- `app/api/intake/[token]/route.ts` (POST, public) — validate token → `NormalizedLeadInput` with `source: "webform"`, `consentStatus: "explicit"` **only when checkbox validated server-side** (else 400), `consentSource: "hosted_intake_form"`, `consentTextVersion`, `triggerAi: true` → `ingestLeadFromImport`.
- **Add `/intake(.*)` to the public matcher logic in `src/proxy.ts`** (see how `/app/embedded/fub` is excluded; public pages outside `/app` are already public — verify with a build + route check).

### 2c. Settings surface
`app/app/settings/webhook/page.tsx` (+ its APIs `api/v2/settings/webhook-info`) → three-card "Lead Intake" page: existing Link+Key card; **Email Forwarding Address** card (copy button, "Forward your Zillow, Realtor.com, or Homes.com lead alerts here", last-received indicator from intake-logs, AI-texting toggle = `emailIntakeTriggerAi`); **Public Lead Form** card (URL + copy button). Regenerate-token action (broker role) with confirm dialog.

### Phase 2 tests (new, then run the full gate)
`src/__tests__/email-intake-parse.test.ts` — fixture emails per portal (build realistic Zillow/Realtor/Homes bodies) + garbage → LLM-fallback mocked; adapter test **asserting consentStatus stays "unknown"** for email leads; token-resolution + signature-fail-closed route tests (mock svix); form POST without checkbox → 400. `consent-policy` + `can-send-outbound` suites must stay green UNTOUCHED.

---

# PHASE 3 — CRM write-back + one-tap claim + SMS templates

### 3a. FIRST: fix the pushLead id-discard defect
`src/lib/integrations/crm-sync.ts` `pushLeadToCrm` (~line 1060): `provider.pushLead` returns the new FUB person id (`providers/followupboss.ts` ~line 350) but it's thrown away. Persist it: `UPDATE leads SET external_lead_id = <id> WHERE id = <leadId> AND external_lead_id IS NULL`, return it. This unblocks note/status pushes for LeadHandler-born leads (routes `api/v2/leads/[id]/notes/route.ts` ~73 and `api/v2/leads/[id]/route.ts` ~361 already require `externalLeadId`).

### 3b. Automatic write-back — new `src/lib/integrations/crm-writeback.ts`
All best-effort (`.catch` → log + `Sentry.captureException`, NEVER throws into the pipeline; no-ops when no connected CRM, no externalLeadId, or toggle off):
- `writeQualificationSummary(leadId)` — pushNote (qual facts + AI summary) — call from `src/lib/pipeline/downstream.ts` next to the existing `pushLeadToCrm` (~line 325).
- `writeTranscript(leadId, reason)` — full formatted transcript note at commitment + claim/handoff — call from `src/lib/commitment/confirmation.ts` (~line 435, beside the Google Calendar insert) and the claim paths.
- `writeAppointment(leadId, startIso, endIso, description)` — add optional `pushAppointment?` to the `CrmProvider` interface (`src/lib/integrations/crm-provider.ts`); FUB impl `POST /v1/appointments` — **unverified API; if it needs an appointment typeId you can't supply, fall back to `pushNote("Appointment booked: {when}")`** so this ships regardless.
- `writeStatusTransition(leadId, stage)` — reuse `provider.pushStatus` at qualified / committed / assigned / claimed.
- **Migration:** `brokerages.crmAutoWriteback` boolean default true + a settings toggle ("Keep your CRM updated automatically").

### 3c. Short links
- **Migration:** `leads.shortId` varchar(12) UNIQUE nullable. Generate 8-char base62 (crypto-random, collision-retry) at lead creation — centralize in the insert-lead helper in `src/lib/db/queries.ts` so EVERY creation path gets one. Backfill script `scripts/backfill-shortids.ts` (run once post-deploy).
- **New `app/l/[shortId]/route.ts`** (public GET): lookup → 302 to `/app/lead-link?id={uuid}` (Clerk challenge happens there — `app/app/lead-link/page.tsx` exists). Unknown → redirect `/app/leads`.
- `buildLeadLink` (`src/lib/sms/formatters.ts` ~line 202) needs ZERO changes — it already prefers `lead.shortId` → `https://leadhandler.ai/l/{shortId}` and only falls back today because shortId is never populated.

### 3d. One-tap claim
- **Migration:** table `claim_tokens` — id uuid pk, leadId fk, agentId fk, token varchar(24) UNIQUE, expiresAt (default +24h), usedAt, createdAt; index (token).
- **Extract ONE shared `claimLeadAtomic({ leadId, agentId })`** from `processClaimReply`'s conditional UPDATE (`src/lib/notifications/claim.ts` ~247: `WHERE ownership_state='ai_owned' AND assigned_agent_id IS NULL RETURNING` — first-wins) merged with the audit-patch + `ensureLeadCalendarForAgent` behavior of `app/api/leads/[id]/claim/route.ts`. All three claim paths (reply-CLAIM, in-app, link) call it.
- `sendClaimNotifications` (`claim.ts` ~66): mint one token per recipient agent → per-agent URL `https://leadhandler.ai/c/{token}`.
- **New `app/c/[token]/page.tsx`** (public, no login): client component that auto-POSTs `/api/claim/[token]` on mount (JS POST — SMS link-preview scrapers don't execute JS; plain GET never mutates). States: won ("You've got {leadName}! We just texted you their details.") / "A teammate beat you to this one." / expired. Footer: "Reply CLAIM {code} by text also works."
- **New `app/api/claim/[token]/route.ts`** (POST, public): validate token unused+unexpired → `claimLeadAtomic` → mark usedAt + invalidate sibling tokens for that lead → notifications: **winner gets an SMS confirmation (NEW — today the winner only gets email, claim.ts ~392)** "You've got {leadName} ({phone}) — details: {shortLink}", losers get the existing stand-down SMS, owner in-app. Race loser → 409 with claimer name.
- Reply-CLAIM flow in `webhooks/twilio/sms/route.ts` (~199) stays as fallback. Claim-timeout cron unchanged.

### 3e. SMS template rewrite — the iMessage rule
Rewrite every agent-facing template so links are **short and inline at the end of a sentence — NEVER a bare URL alone on its own line** (bare-URL lines render as a giant link-preview card on iPhone; Preston explicitly hates this). Files: `src/lib/notifications/agent-sms-templates.ts` (agentLeadRouted / agentCommitmentLocked / agentNudgeReminder — all end with `{link}` on its own line today), `src/lib/notifications/claim.ts` (~111 claim broadcast — bare transcript URL after a blank line), `src/lib/notifications/appointment-booked.ts` (~102). Example claim text:
`New lead: Sarah M (82/100) — pre-approved, Katy, 0-3mo. Tap to claim: https://leadhandler.ai/c/x7Kp2mQ9 (or reply CLAIM 4F7A2B). Full convo: https://leadhandler.ai/l/aB3xY9qZ`
**Regression test `src/__tests__/agent-sms-links.test.ts`:** every template output must NOT match `/^\s*https?:\/\/\S+\s*$/m`. This permanently encodes the rule.
NOTE: Preston is sending screenshots of the current production texts — check the vault/chat before finalizing copy.

### 3f. Honesty gate
`src/components/shared/CrmPickerGrid.tsx`: kvCORE + Sierra tiles disabled with "Coming soon" badge; remove both from `SUPPORTED_PROVIDERS` in `app/api/integrations/crm/connect/route.ts` (~21, friendly 400). Their provider files are UNVERIFIED against live APIs (see header comments) — keep the files.

### Phase 3 tests
`crm-writeback.test.ts` (mock provider: id persisted to externalLeadId, each hook fires, toggle-off no-ops, provider failure never throws), claim-token race (two concurrent → exactly one winner, loser 409), shortId collision-retry, `agent-sms-links.test.ts`. Re-run gate — watch `qualified-lead-recipients` + `commitment-flow` closely.

---

# PHASE 4 — Ship + live smoke

**Zip:** from a clean gate, build the deploy zip excluding `node_modules`, `.next`, `.git`, `*.bak`, `*.log`, `tsconfig.tsbuildinfo`, old zips. ONE zip, upload to Replit as full source (never layer patches). After deploy: `npm run db:migrate` (journal runs 0008+; all idempotent), set new env (`RESEND_INBOUND_SIGNING_SECRET`), add the three new cron schedules per `REPLIT_CRON_SETUP.md` (inbound-jobs */5, sms-queue */5, watchdog */15; claim-timeout → */10).

**Live smoke (one evening, in order):**
1. Real SMS to the brokerage number → `inbound_jobs` row pending→completed, AI reply arrives, outbound message metadata carries `sourceMessageSid` + orchestrator trace.
2. **Forced-failure drill:** add env-guarded one-shot flag route `/api/owner/qa/fail-next-inbound` (super-admin; sets a flag that makes the next `processInboundSms` throw) → send SMS → verify: job `failed`, alert email to preston@leadhandler.ai, Sentry event, lead flagged `inbound_processing_failed`, visible in owner inbound-health → drainer retries ≤5min → completed with **EXACTLY ONE** AI reply (idempotency guard).
3. Forward a real Zillow lead email to `leads-{token}@in.leadhandler.ai` → lead source=zillow, parsed fields, intake log visible; AI first text only if consent override allows — and carries AI identity + STOP.
4. Hosted form from a phone → lead + compliant first SMS.
5. One-tap claim, two agent phones: both texts show inline links, NO giant preview card; A taps → won page + winner SMS; B taps → "teammate beat you"; separate lead: reply CLAIM still works; third lead times out → claim-timeout reroutes.
6. FUB trial account: qualify → person created AND `leads.externalLeadId` populated; commit → transcript note + appointment (or note fallback) + stage change visible in FUB; claim → status/note.
7. Send to a known-undeliverable number → status callback failed → appears in the dashboard delivery bucket (now unions carrier failures) + ops alert.
8. Cron heartbeat: health endpoint shows jobs fresh; disable one Replit cron for a cycle → watchdog alert → re-enable → recovers.
9. Compliance regression: STOP → confirmed + suppressed; START; "please stop texting me" (natural-language); HELP.

**Deploy pitfalls (from the vault):** always edit real settings on the LIVE leadhandler.ai deployment, not the workspace preview (dev/prod DB split); never let `db:push --force` run on a schema-drifted merge — use `db:migrate`; upload ONE clean zip.
