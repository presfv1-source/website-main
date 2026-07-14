# Security Route Audit

_Last updated: 2026-05-29_

This audits every debug, test, diagnostic, health, dev, seed, and admin surface
for its production exposure. Each is classified as:

- **Public-safe** — intentionally public, leaks no business/tenant data.
- **Super-admin** — gated to platform `super_admin` only.
- **Owner/Broker** — gated to an authenticated owner/broker of the tenant.
- **Env-gated/off** — disabled unless explicit env vars are set.
- **Cron-auth** — requires `Authorization: Bearer $CRON_SECRET`.

Auth helpers used: `getSession()` + `isSuperAdmin()` / `requireSuperAdmin()` /
`requireRole()` from `src/lib/guards.ts`; route prefix gating in `middleware.ts`.

---

## Health / liveness

| Route | Status | Notes |
| --- | --- | --- |
| `GET /api/health` | **Public-safe** | Returns DB reachability, memory, uptime only. Row counts were deliberately removed so it leaks no tenant data. Safe for uptime probes. |

## Diagnostic / test endpoints

| Route | Status | Notes |
| --- | --- | --- |
| `GET /api/webhooks/twilio/test` | **Super-admin** | Leaks env presence + brokerage config, so gated to super-admin; returns 404 otherwise. The real inbound webhook (`/api/webhooks/twilio/sms`) is separate and unaffected. |
| `GET /api/owner/twilio-debug` | **Super-admin** | Returns Twilio SID/token shape diagnostics; `session.platformRole === "super_admin"` required, else 403. |
| `POST /api/owner/twilio-debug/test-send` | **Super-admin** | Sends a diagnostic SMS; super-admin only, validates E.164. |
| `POST /api/owner/test-notification` | **Super-admin** | Sends a test email+SMS to the admin; `requireSuperAdmin`. |
| `POST /api/onboarding/test-sms` | **Owner/Broker** | Authenticated; agents are explicitly forbidden (403). Used by onboarding wizard. |
| `POST /api/user/notification-preferences/test` | **Authenticated user** | Sends the caller their own test notification; requires a session. |
| `POST /api/v2/settings/test-webhook` | **Owner/Broker** | `requireRole(session, "broker")`; fires a signed test event to the tenant's own webhook. |
| `GET /api/integrations/followupboss/diagnostic` | **Owner/Broker** | Requires session with owner/broker role and a brokerage; 403 otherwise. Scoped to caller's brokerage. |

## Seed / demo data

| Route | Status | Notes |
| --- | --- | --- |
| `POST` / `DELETE /api/seed` | **Super-admin** | `isSuperAdmin` required; 403 otherwise. Seeds/clears test data for the signed-in admin. |
| `POST` / `DELETE /api/admin/demo-data` | **Owner (super-admin bypass)** | Owner-only; operates strictly on the caller's brokerage. No Twilio/AI calls. |
| `POST /api/demo/state` | **Owner** | Toggles demo cookie for the caller's own browser session; owner role required. |

## Admin / platform

| Route | Status | Notes |
| --- | --- | --- |
| `POST /api/set-role` | **Super-admin** | Sets Clerk `publicMetadata.role`; super-admin only, 403 otherwise. |
| `GET /api/admin/platform/google-oauth` | **Super-admin** | Platform OAuth config; super-admin gated. |
| `POST /api/owner/admin/factory-reset` (+ `/survey`) | **Owner/Super-admin** | Destructive tenant reset; gated and audited. |
| `POST /api/owner/wipe-brokerage` | **Super-admin** | Destructive; super-admin gated. |
| `/api/owner/*` (impersonate, brokerages, flags, numbers, search, bootstrap, dashboard) | **Super-admin / Owner** | Platform/owner consoles behind session role checks. |

## Cron endpoints (all `/api/cron/*`)

| Status | Notes |
| --- | --- |
| **Cron-auth** | Every cron route requires `Authorization: Bearer $CRON_SECRET`; unauthenticated calls return 401. Covered: escalation, re-engage, sequences, trial-emails, lead-state, commitment-timeout, commitment-pursuit, daily-summary, claim-timeout, continuity, crm-sync, task-escalation, weekly-report. |

## Page-level dev/audit surfaces

| Page | Status | Notes |
| --- | --- | --- |
| `/dev/role-setter` | **Super-admin** | `isSuperAdmin` else `notFound()`. |
| `/dev/seed` | **Super-admin** | Client-side checks `platform_role`/`role === super_admin`, redirects to `/` otherwise; the underlying `/api/seed` is independently super-admin gated (defense in depth). |
| `/audit-preview` | **Env-gated/off** | Off unless `AI_AUDIT_ENABLED === "true"` **and** `AI_AUDIT_TOKEN` set; token compared constant-time; any failure → 404. Marked `robots: noindex`. Keep both env vars unset in production. |
| `/app/owner/launch-readiness` | **Owner** | `requireAppRouteAccess` gate; owner-only readiness dashboard. |

## Public API surfaces (intentionally public, hardened)

| Route | Status | Notes |
| --- | --- | --- |
| `POST /api/checkout/public` | **Public + rate-limited** | IP rate limit (10/min) via `rateLimitByIp`; used by marketing pricing page. |
| `POST /api/contact`, `/api/waitlist`, `/api/real-estate-inquiry` | **Public** | Marketing form intake; treat as untrusted input. |
| `POST /api/webhooks/lead`, `/api/webhooks/leads` | **Signature/secret-gated** | Inbound lead webhooks verified by per-brokerage webhook secret. |
| `POST /api/webhooks/twilio/sms`, `/status` | **Twilio-verified** | Inbound SMS/status from Twilio. |
| `POST /api/webhooks/stripe` | **Signature-verified** | Requires valid Stripe signature (`STRIPE_WEBHOOK_SECRET`). |
| `POST /api/webhooks/retell` | **Provider webhook** | Retell voice callback. |
| `POST /api/llm/reply` | **Optional key-gated** | If `LLM_API_KEY` is set, requires `X-API-Key`/Bearer; otherwise open (set the key in production). |

## Middleware enforcement

`middleware.ts` runs Clerk auth on all `/app/*` routes, with two intentional
exceptions handled safely:

- `/app/embedded/fub` verifies its own signed FUB context JWT.
- `/app/dashboard?context=…` is rewritten to the embedded entry so a stale
  embedded cookie can never expose another tenant's dashboard.

Role-restricted prefixes get a defense-in-depth pre-filter in middleware, with
layout guards as the source of truth.

---

## Findings summary

- **No unauthenticated debug/diagnostic endpoint leaks tenant or secret data.**
  Every diagnostic that exposes env presence or config is super-admin gated;
  `/api/health` is the only public diagnostic and is data-free by design.
- **`/audit-preview` is off by default** and only enables with two explicit env
  vars plus a constant-time token check.
- **Recommended production hygiene (no code change in this task):**
  - Keep `AI_AUDIT_ENABLED` unset/`false` and `AI_AUDIT_TOKEN` unset.
  - Set `LLM_API_KEY` so `/api/llm/reply` is not open.
  - Keep `TWILIO_SKIP_PURCHASE=false` and `A2P_READY=false` until approved.
  - Confirm `CRON_SECRET` is set so all cron routes reject anonymous calls.
- **No removals required.** All test/seed/dev routes are gated to super-admin,
  owner, or are env-gated off; they are safe to leave in place for operations.
