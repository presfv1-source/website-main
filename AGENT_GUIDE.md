# LeadHandler.ai — Agent Guide

Reference doc for AI agents working on this codebase.

## Product Summary

LeadHandler.ai is a SaaS platform for real estate brokerages. It receives inbound leads (via SMS, webhooks, or CRM import), qualifies them through AI-powered text conversations, scores them deterministically, routes them to agents, and notifies the team when leads are qualified. The platform handles multi-tenant brokerage isolation, subscription billing, and a full admin panel for the platform owner.

## RBAC Role Model

Roles are defined in `src/lib/roles.ts`. The hierarchy (lowest → highest):

| Role | Level | Access |
|------|-------|--------|
| `agent` | 0 | Own assigned leads, messages, profile |
| `broker_essential` | 1 | Essentials plan: round-robin routing, shared inbox, basic dashboard |
| `broker_pro` | 2 | Pro plan: all routing modes, analytics, performance metrics, sequences |
| `owner` | 3 | Full access: billing, settings, agents, all data |

**Platform role** (separate): `super_admin` — platform owner. Accesses `/app/owner/*` admin area. Checked via `isSuperAdmin()`, not part of the customer role hierarchy.

Role checks use `hasAtLeastRole(userRole, requiredRole)` which compares hierarchy levels.

## Plan Tiers

| Plan | Price | Stripe Price ID env var |
|------|-------|------------------------|
| Essentials | $349/month | `STRIPE_PRICE_ID_ESSENTIALS` |
| Pro | $999/month | `STRIPE_PRICE_ID_PRO` |

Both plans include a 14-day free trial. Feature gating is in `src/lib/entitlements.ts`.

**Pro-only features**: AI scoring, AI summary, analytics page, performance metrics, advanced routing (weighted/performance), escalation rules, follow-up sequences, re-engagement, agent leaderboard.

**Owner-only features**: billing management, webhook configuration, AI behavior settings.

## Key App Routes

| Route | Access | Purpose |
|-------|--------|---------|
| `/app/dashboard` | All roles | Broker or agent dashboard |
| `/app/leads` | All roles | Lead list with detail drawer |
| `/app/inbox` | All roles | Conversation inbox |
| `/app/agents` | Owner | Agent management |
| `/app/routing` | Owner, broker_pro | Routing configuration |
| `/app/analytics` | Owner, broker_pro | Performance analytics |
| `/app/billing` | Owner | Subscription billing |
| `/app/settings` | broker_essential+ | Brokerage settings |
| `/app/onboarding` | Owner | 7-step onboarding flow |
| `/app/choose-plan` | Owner | Plan selection after signup |
| `/app/owner/*` | super_admin | Platform admin area |

## Key API Routes

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/webhooks/twilio/sms` | POST | Inbound SMS (Twilio signature validated) |
| `/api/webhooks/stripe` | POST | Stripe subscription events |
| `/api/webhooks/lead` | POST | External lead intake (CRM/Zapier) |
| `/api/v2/leads` | GET/POST | Lead CRUD |
| `/api/v2/leads/[id]` | GET/PATCH | Single lead operations |
| `/api/v2/agents` | GET/POST | Agent management |
| `/api/v2/sequences` | GET/POST | Follow-up sequences (pro+) |
| `/api/v2/dashboard` | GET | Broker dashboard data |
| `/api/v2/dashboard/agent` | GET | Agent dashboard data |
| `/api/billing/plan` | GET | Current plan info |
| `/api/billing/upgrade` | POST | Plan upgrade |
| `/api/billing/cancel` | POST | Cancel subscription |
| `/api/auth/session` | GET | Session with entitlements |
| `/api/cron/escalation` | POST | Escalation check (cron) |
| `/api/cron/re-engage` | POST | Re-engagement (cron) |
| `/api/cron/sequences` | POST | Sequence processing (cron) |
| `/api/demo/chat` | POST | Marketing page "Try It Live" |

## Coding Rules

1. **Light mode only** — No `dark:` classes anywhere in app components. ThemeToggle and ThemeProvider files still exist but are not rendered. Do not add dark mode styling.

2. **Marketing copy is verbatim** — All marketing text lives in `src/lib/marketingContent.ts`. Copy must match exactly what the product owner approved. Do not rewrite headlines, taglines, or feature descriptions without explicit approval.

3. **Use npm only** — The project uses npm for package management. Do not use other package managers.

4. **Tailwind CSS v4** — Uses the new CSS-based config, not `tailwind.config.js`.

5. **App Router only** — All routes use Next.js App Router conventions (route.ts for API, page.tsx for pages, layout.tsx for layouts).

6. **Entitlements for feature gating** — Use `getEntitlements(role)` from `src/lib/entitlements.ts` for server-side checks. Use `entitlements` from the `useUser()` hook for client-side checks. Do not use raw `isPro` booleans.

7. **Guards for API protection** — Use guard functions from `src/lib/guards.ts`: `requireRole()`, `requireLeadBelongsToBrokerage()`, `requireAgentLeadAccess()`.

8. **Non-blocking pipeline** — Webhook handlers return 200 immediately. AI processing runs fire-and-forget. Notification sends use `.catch()` and never block.

## Things to Never Casually Change

These areas are load-bearing and interconnected. Changes require careful review:

- **RBAC hierarchy** (`src/lib/roles.ts`) — The role order and hierarchy numbers control access across the entire app. Changing these breaks permissions everywhere.

- **Pipeline flow** (`src/lib/pipeline/`) — The lead processing pipeline (ingest → qualify → score → route → notify) has carefully ordered steps with dedup, consent, and subscription checks. Reordering or skipping steps causes data loss or compliance issues.

- **Twilio webhook paths** (`/api/webhooks/twilio/sms`, `/api/webhooks/twilio/status`) — These URLs are registered with Twilio on every provisioned number. Changing paths breaks all inbound SMS for all brokerages.

- **Stripe webhook handler** (`/api/webhooks/stripe`) — Handles checkout completion, subscription updates, cancellations, and number release. The event processing order and idempotency logic are critical for billing accuracy.

- **Pricing values** ($349 Essentials, $999 Pro) — Prices appear in marketing content, Stripe config, and billing UI. They must stay in sync. Price IDs are set via environment variables.

- **Database schema** (`src/lib/db/schema.ts`) — Column types, constraints, and relations are used across queries, API routes, and the pipeline. Schema changes require migration planning.

- **Lead status enum** — Used in DB, API responses, UI pills, filters, and pipeline logic. Adding/removing statuses requires touching many files.

- **Twilio signature validation** (`src/lib/twilio-validate.ts`) — Disabling or weakening this allows spoofed SMS webhooks.

- **Subscription gating** — Pipeline and webhooks check `subscriptionStatus` before processing. Removing these checks allows unpaid usage of Twilio/OpenAI credits.

- **Cron endpoint secrets** — All cron routes require `CRON_SECRET` via Bearer token. Removing auth exposes scheduled operations to the public.
