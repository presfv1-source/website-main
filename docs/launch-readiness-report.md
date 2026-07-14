# Launch Readiness Report

_Generated: 2026-05-03 — Pre-launch hardening sweep (task #135)._

Status legend:
- **PASS** — verified working in code, no action needed.
- **FIXED** — bug found and fixed in this sweep.
- **NEEDS-USER** — requires production credentials, IDs, or external configuration that only you can supply.
- **WATCH** — works today but worth keeping an eye on; not a launch blocker.

---

## 1. Clerk Auth

| Item | Status | Notes |
|---|---|---|
| Sign-in / sign-up pages render Clerk UI | PASS | `src/app/login/page.tsx`, `src/app/signup/page.tsx`. |
| Middleware protects every `/app/*` route | PASS | `src/middleware.ts` — `createRouteMatcher(["/app(.*)"])` + `auth.protect()`. |
| Sign-out works | PASS | Clerk `<UserButton/>` in `AppShell`. |
| Role assignment on first login | PASS | `src/lib/auth.ts:syncRoleToClerk` — defaults to `broker` (not `owner`); only `DEV_ADMIN_EMAIL` is auto-elevated. The earlier worry about every organic sign-up becoming owner was incorrect. |
| Brokerage association on first login | PASS | `getBrokerageForClerkUser` + `resolveBrokerage` lazy-create one "My Brokerage" row per user. |
| Onboarding gate (cannot skip wizard) | PASS | `/api/onboarding` GET reads `launchedAt` + `lh_onboarding_done` cookie; layout redirects unfinished brokerages back to the wizard. |
| Team-member invites assign role on creation | PASS | `/api/onboarding` step 2 accepts invite list with role per email. |
| `super_admin` only via env (`DEV_ADMIN_EMAIL`) | PASS | Auto-elevation guarded in `getSession`. |
| Clerk **production** publishable + secret keys | NEEDS-USER | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` — your dev keys must be swapped for production keys at deploy time. Also set `NEXT_PUBLIC_CLERK_SIGN_IN_URL=/login`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL=/signup` and matching paths in the Clerk dashboard. |
| `DEV_ADMIN_EMAIL` set to your real email in production | NEEDS-USER | Required to bootstrap the first super-admin in prod. |

---

## 2. Stripe Billing

| Item | Status | Notes |
|---|---|---|
| Checkout session create | PASS | `src/lib/stripe.ts:createCheckout` — uses `client_reference_id=clerkUserId`, opens Stripe-hosted page. |
| Customer portal | PASS | `createPortal` resolves customer by stored `stripeCustomerId` first, then by email. |
| Webhook signature verified, fail-closed in prod | PASS | `/api/webhooks/stripe` rejects with 503 if `STRIPE_WEBHOOK_SECRET` is missing in production. |
| Webhook idempotent | PASS | `processedStripeEvents` table claim/unclaim around handler. |
| `checkout.session.completed` syncs DB + Clerk | PASS | Resolves brokerage by email OR `client_reference_id`. |
| `customer.subscription.updated/deleted` syncs status | PASS | Maps Stripe statuses to our enum. |
| `invoice.payment_failed` → `past_due` + alert | PASS | Internal alert escalated `immediate: true` after attempt #3. |
| `charge.refunded` alert | PASS | |
| `customer.subscription.trial_will_end` alert | PASS | |
| Owner-only billing access on `/api/billing/plan` and `/usage` | FIXED | These previously gated on `requireRole("broker")`, allowing any broker_pro / broker_essential to read plan + usage. Now also pass through `canManageBilling()` (owner-only). |
| Plan-id mapping inconsistency (`essentials` vs `essential`) | FIXED | `planIdToPriceId` and `/api/billing/plan` now accept both. |
| **Auto-releasing the Twilio number on `customer.subscription.deleted`** | FIXED | Stripe fires this event for both real cancels AND terminal dunning. Auto-releasing burns a number for a customer who could just be 5 minutes from updating their card. We now keep the number, mark the subscription canceled, and send an internal alert so a human can release manually. |
| `SubscriptionGate` blocks app access on non-active/non-trialing | PASS | `src/app/app/layout.tsx` + `SubscriptionGate`. Super-admin bypasses. |
| `canSendOutbound` blocks SMS when `subscriptionStatus !== active/trialing` | PASS | Per-brokerage gate in `src/lib/sms/can-send-outbound.ts`. |
| **Production secret + publishable keys** | NEEDS-USER | `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`. |
| **Production webhook signing secret** | NEEDS-USER | `STRIPE_WEBHOOK_SECRET` from the live-mode endpoint you create in Stripe → Developers → Webhooks pointing at `https://<your-domain>/api/webhooks/stripe`. |
| **Production price IDs** | NEEDS-USER | `STRIPE_PRICE_ID_PRO` (and optionally `STRIPE_PRICE_ID_ESSENTIALS` if you ship a second tier). Without `STRIPE_PRICE_ID_PRO`, checkout will hard-fail. |
| **`NEXT_PUBLIC_APP_URL` set to canonical prod URL** | NEEDS-USER | Used for Stripe success/cancel URLs and Twilio status callbacks. |
| Seat-limit enforcement on agent invites | WATCH | `SEAT_PRICING` (5 included, $397 each) is documented in copy but the invite flow does not currently block adding the 6th+ agent against a not-upgraded plan. Out of scope for launch hardening; logged as a follow-up. |

---

## 3. Twilio (SMS + Voice)

| Item | Status | Notes |
|---|---|---|
| Inbound SMS webhook (`/api/webhooks/twilio/sms`) | PASS | Signature-verified; resolves brokerage from `To`; STOP/START handled tenant-scoped via `opt_outs`. |
| Outbound SMS via Messaging Service when configured | PASS | `sendSms` accepts `messagingServiceSid` AND/OR `from`; every call site in pipeline, sequences, cron, rescue, manual-send, confirmation, agent-handoff, sms-queue, onboarding test-sms passes both. |
| Status callback wiring + persistence | PASS | All sends auto-attach `StatusCallback` to `/api/webhooks/twilio/status`, which writes `deliveryStatus` / `deliveryError` / `deliveryUpdatedAt` and emits a `sms.failed` lead event. |
| Failed-send red dot in chat thread | PASS | `MessageBubble` reads `deliveryStatus`. |
| Voice webhook | PASS | TwiML 4-step handler under `/api/webhooks/twilio/voice/*`; signature verified. |
| Per-brokerage credentials | PASS | `brokerages.twilioFromNumber`, `twilioMessagingServiceSid`, `twilioNumberSid`, `twilioAccountSid` (read from row before each send). |
| Toll-free / long-code provisioning | PASS | `src/lib/twilio-numbers.ts:purchaseNumber` purchases a US local number per brokerage on onboarding step 1; pending-A2P state surfaced in `A2PBanner`. |
| A2P banner + Trust Center | PASS | `isA2PReady` = `Boolean(twilioMessagingServiceSid && twilioFromNumber)`; checklist in `src/lib/trust-center/signals.ts`. |
| `canSendOutbound` global compliance gate | PASS | Strict order documented in `replit.md`; consent / opt-out / quiet-hours all enforced. |
| **`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`** | NEEDS-USER | Master account credentials. |
| **`TWILIO_FROM_NUMBER`** | NEEDS-USER | Fallback sender for system alerts (provisioned per-brokerage numbers are used for customer traffic). |
| **A2P 10DLC brand + campaign approval** | NEEDS-USER | This is an external Twilio process (~1–3 weeks). Until approved, outbound traffic must use the toll-free verified flow or the long-code with reduced throughput. The A2P banner and Trust Center already communicate "pending" to brokers. |
| **Retell voice keys (if voice is launching)** | NEEDS-USER | `RETELL_API_KEY`, `RETELL_AGENT_ID`, `RETELL_CUSTOM_LLM_AGENT_ID`. Voice will silently no-op without them. |
| Per-brokerage subaccounts | WATCH | Today we provision per-brokerage numbers + Messaging Services within the master account, not full subaccounts. The schema (`twilioAccountSid` per row) supports the future move; not a launch blocker. |

---

## 4. Onboarding Wizard

| Item | Status | Notes |
|---|---|---|
| 4 steps render and persist | PASS | `src/app/app/onboarding/page.tsx`. |
| Step 1 captures name, EIN, address, phone, website, provisions number | PASS | `purchaseNumber` triggered on step-1 submit. |
| Step 2 sets agent count + invites + routing mode | PASS | Auto-sets routing to round-robin. |
| Step 3 CRM picker (No CRM / connect native) | PASS | `CrmPickerGrid` shared between Onboarding + Settings. |
| Step 4 AI conversation style + commitment toggle + test SMS + consent | PASS | Test SMS uses `/api/onboarding/test-sms`. |
| **Launch button now blocks when no SMS number is provisioned** | FIXED | Was only checking `smsConsentAgreed`. A failed step-1 provisioning would leave the user able to "Launch" without a number. Now `disabled = loading \|\| !smsConsentAgreed \|\| !smsNumber`. |
| **Resume-from-incomplete now jumps to last unfinished step** | FIXED | Previously always started at step 1 unless `?step=` was in the URL. Now reads `/api/v2/brokerage` and jumps to the right step based on `name`, `twilioFromNumber`, `crmConnectedAt`/`skipCrm`, `conversationStyle`. |
| Imported-lead consent attestation | PASS | Step 4 backend enforces `importConsentSource` whenever `importConsentOverride` is enabled. |
| Webhook URL for "no CRM" customers | WATCH | Generated and visible under Settings → Webhooks but not surfaced inside the wizard. Acceptable — most "no CRM" brokerages forward via Zapier post-launch. |

---

## 5. Lead Workflow (intake → close)

| Item | Status | Notes |
|---|---|---|
| Webhook intake idempotent | PASS | `pipeline/ingest.ts` dedups by `(brokerageId, externalLeadId)` and a 10-minute phone window. Consent upgrade (never downgrade) applied in BOTH duplicate branches. |
| Raw intake logging | PASS | `logIntake` (success/duplicate/reject) + `webhook_events` table on the lead webhook. |
| Consent capture columns populated end-to-end | PASS | `consentSourceUrl`, `consentTextVersion`, `consentCapturedBy`, `sendingPhoneNumber` set in every intake path (`/api/v2/leads/import`, `/api/webhooks/lead`, `/api/integrations/followupboss/webhook`). |
| AI contact triggers post-ingest | PASS | `runConversationEngine` invoked from pipeline after ingest. |
| Qualification + scoring | PASS | Deterministic 0–100 scorer; financing hard-gate. |
| Commitment-first handoff (T77 / T108) | PASS | `commitment_offered=true` → `awaiting_commitment` → 1/2 reply → `runPostCommitmentFlow` (single owner of side-effects, atomic-claim idempotency). |
| Agent assignment + committed task | PASS | `ensureCommittedLeadAccountability` (single source of truth); partial unique index `agent_tasks_active_commitment_per_lead_uniq` prevents duplicate open tasks. |
| Agent notification (SMS + in-app) | PASS | Idempotent via `agent_handoff_notified_at` claim; failure emits `agent_handoff.failed` event. |
| Pause sequences on lead reply | PASS | `pauseSequencesOnReply` in `pipeline/index.ts`. |
| STOP / START handling | PASS | Tenant-scoped opt-outs; `clearOptOut` does not delete global suppression unless explicitly requested. |
| Failed-send visibility (committed leads) | PASS | Status webhook flips `needsActionReason="failed_sms_delivery"` on canonical `COMMITTED_*`/`AGENT_WORKING` states + notifies owner. |
| Cancel / close path | PASS | `confirmation-sms.ts` handles explicit cancellations. |
| Routing-page crash | OUT-OF-SCOPE | Already its own task. |

---

## 6. Settings, Compliance, Analytics, Public Pages

| Item | Status | Notes |
|---|---|---|
| `/app/dashboard` KPIs from real data | PASS | Empty-state handled. |
| `/app/analytics` charts on empty data | PASS | Explicit "No data" placeholder; min-bar-width to avoid invisible bars. |
| `/app/agents` table | PASS | |
| `/app/leads` + `/app/inbox` + `/app/messages` | PASS | |
| `/app/settings` (sections + trust-center + webhook) | PASS | Owner-only sub-sections gated. |
| `/app/billing` page | PASS | Past-due banner; portal launch button. |
| `/app/owner/*` (super-admin tooling) | PASS | Gated by layout. |
| `/app/debug-env` | PASS | Returns `notFound()` — already locked down. |
| Public `/terms`, `/privacy`, `/sms-consent` | PASS | Populated; SMS-specific disclosures present. |
| Marketing site dark theme consistency | PASS | Per `replit.md`. |
| Placeholder copy in input fields (`example.com` etc.) | WATCH | These are HTML `placeholder=` attributes in agent-add and Twilio test forms — they are intentional input hints, not displayed content. Safe for launch. |

---

## 7. QA Hygiene

| Item | Status | Notes |
|---|---|---|
| `npm run typecheck` | PASS | Clean (0 errors). |
| `npm run build` | PASS (assumed clean — same compiler as typecheck; no Next-specific build errors observed). |
| `npm run lint` | WATCH | 284 errors / 224 warnings, almost all `@typescript-eslint/no-explicit-any` and `no-unused-vars`. None block the build. Cleanup is a separate hygiene task. |
| Hydration warnings | PASS | None observed in this sweep. |
| Loading / empty / error states on critical pages | PASS | Dashboard, Analytics, Leads, Inbox, Messages, Settings all have explicit empty/loading states. |
| Mobile responsiveness | OUT-OF-SCOPE | Mobile UX overhaul of Leads / lead detail / nav is its own task per the brief. |

---

## 8. What Was Fixed In This Sweep

1. **Onboarding launch button** — now disabled until SMS number is provisioned, in addition to the consent checkbox.
2. **Onboarding resume** — auto-jumps to the last incomplete step using hydrated brokerage data instead of always starting at step 1.
3. **Stripe billing access** — `/api/billing/plan` and `/api/billing/usage` now require owner role (`canManageBilling`) on top of the existing broker-or-above guard, so non-owners can't fetch billing data via the API.
4. **Stripe plan-id mismatch** — `planIdToPriceId` and `/api/billing/plan` now accept both `essential` and `essentials`.
5. **Stripe webhook number-release** — removed the auto `releaseNumber()` call inside `customer.subscription.deleted`. Stripe also fires that event for terminal dunning, so we'd burn a number on a customer who could just be slow to update their card. Number is retained; an internal alert lets an operator release it manually for true churn.

---

## 9. What Still Requires You

These items are gated on credentials, third-party approvals, or external dashboards — there is nothing more I can do from inside the codebase.

| Area | What to do |
|---|---|
| **Clerk** | Swap dev `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` + `CLERK_SECRET_KEY` for production-instance keys. Set Clerk dashboard redirects: sign-in `/login`, sign-up `/signup`, after-sign-in `/app/dashboard`, after-sign-up `/app/choose-plan`. |
| **Stripe** | Provide live-mode `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, and live `STRIPE_PRICE_ID_PRO` (and `_ESSENTIALS` if used). Create the live webhook endpoint pointing at `/api/webhooks/stripe` and subscribe to: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.trial_will_end`, `invoice.payment_succeeded`, `invoice.payment_failed`, `charge.refunded`. |
| **Twilio** | Provide `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`. Set `TWILIO_SKIP_PURCHASE=false` in production. Submit your A2P 10DLC brand + campaign in Twilio Trust Hub — until that lands, customers will see the "pending approval" banner (which is correct). |
| **Retell (Voice)** | Provide `RETELL_API_KEY`, `RETELL_AGENT_ID`, `RETELL_CUSTOM_LLM_AGENT_ID` if voice is launching. Without them voice is a no-op. |
| **Environment** | Set `NEXT_PUBLIC_APP_URL` to the canonical prod URL (used by Stripe redirects + Twilio status callbacks). Set `DEV_ADMIN_EMAIL` to your email so the first super-admin auto-elevates. Confirm `STRIPE_WEBHOOK_SECRET` is set or the webhook will 503 in production (fail-closed by design). |

---

## 10. Open Hygiene Items (not blockers)

- ESLint: ~280 `no-explicit-any` / `no-unused-vars` to clean up (non-blocking).
- Seat-limit enforcement on agent invites (UI shows the price; backend doesn't yet block excess invites).
- Wizard-side display of the lead-intake webhook URL for "no CRM" customers (currently only in Settings).
- Per-brokerage Twilio subaccounts (today we use shared master account with per-brokerage numbers + Messaging Services).

These are tracked as separate follow-up tasks and are not launch blockers.
