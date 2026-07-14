# LeadHandler.ai

AI-powered lead routing and SMS inbox for real estate brokerages. Turn new leads into qualified appointments faster with automated text conversations, intelligent scoring, and smart agent routing.

## Tech Stack

- **Framework**: Next.js 16 (App Router, TypeScript)
- **Auth**: Clerk
- **Database**: PostgreSQL (Neon) via Drizzle ORM
- **SMS**: Twilio
- **Payments**: Stripe (subscriptions, billing portal)
- **Email**: Resend
- **AI**: OpenAI (GPT-4o-mini for lead qualification)
- **Styling**: Tailwind CSS v4 + shadcn/ui (Radix UI)
- **Hosting**: Replit (dev) / Vercel (production)

## Quick Start

```bash
npm install
npm run dev
```

The dev server starts on port 5000. On Replit, the app is accessible via the webview.

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `DATABASE_URL` | Neon PostgreSQL connection string | Yes |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key | Yes |
| `CLERK_SECRET_KEY` | Clerk secret key | Yes |
| `NEXT_PUBLIC_APP_URL` | Public app URL | Yes |
| `STRIPE_SECRET_KEY` | Stripe secret key | Yes |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe publishable key | Yes |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret | Yes |
| `STRIPE_PRICE_ID_ESSENTIALS` | Stripe price ID for Essentials plan | Yes |
| `STRIPE_PRICE_ID_PRO` | Stripe price ID for Pro plan | Yes |
| `TWILIO_ACCOUNT_SID` | Twilio account SID | Yes |
| `TWILIO_AUTH_TOKEN` | Twilio auth token | Yes |
| `OPENAI_API_KEY` | OpenAI API key | Yes |
| `RESEND_API_KEY` | Resend API key | Yes |
| `CRON_SECRET` | Shared secret for cron endpoint auth | Yes |
| `INTEGRATION_ENCRYPTION_KEY` | AES-256 key for CRM credential encryption | Yes |
| `TWILIO_SKIP_PURCHASE` | Set `true` in dev to skip real number purchase | Dev only |

## Project Structure

```
src/
  app/
    (marketing)/        Marketing pages: /, /pricing, /security, /contact, /features
    signup/             Clerk signup
    login/              Clerk login
    app/                Protected app shell
      dashboard/        Broker + agent dashboards
      leads/            Lead list + detail drawer
      inbox/            Conversation inbox
      agents/           Agent management (owner only)
      routing/          Routing config (pro+)
      analytics/        Performance analytics (pro+)
      billing/          Subscription management (owner only)
      settings/         Brokerage settings
      onboarding/       7-step guided onboarding
      owner/            Platform admin (super_admin only)
      choose-plan/      Plan selection after signup
    api/
      webhooks/         Twilio SMS, Stripe, lead intake webhooks
      v2/               Versioned API (leads, agents, sequences, dashboard)
      billing/          Checkout, plan, usage, upgrade/downgrade
      cron/             Scheduled jobs (escalation, re-engage, sequences)
      owner/            Platform admin API
      integrations/     Follow Up Boss integration
  components/
    ui/                 shadcn/ui primitives
    app/                App components (Sidebar, LeadDrawer, DataTable, etc.)
    marketing/          Landing page sections
  lib/
    auth.ts             Session helpers + RBAC
    roles.ts            Role definitions + hierarchy
    entitlements.ts     Plan-based feature gating
    guards.ts           Route-level RBAC guards
    llm.ts              AI prompt system + parsing
    stripe.ts           Stripe checkout/portal/subscription helpers
    twilio.ts           Twilio SMS send
    twilio-numbers.ts   Number provisioning lifecycle
    routing.ts          Lead-to-agent assignment
    pipeline/           Lead processing pipeline (scoring, sequences, notifications)
    db/                 Drizzle schema + queries
    nav.ts              Sidebar navigation config
```

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start dev server (port 5000) |
| `npm run build` | Production build |
| `npm start` | Start production server |
| `npm run db:push` | Push schema changes to database |
| `npm run db:studio` | Open Drizzle Studio |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | TypeScript type check |
| `npm test` | Run Vitest unit tests |
| `npm run test:e2e` | Run Playwright E2E tests |

## Deployment

The app deploys to Vercel. Cron jobs are configured in `vercel.json`:

- `/api/cron/escalation` — every 15 minutes
- `/api/cron/re-engage` — every 30 minutes
- `/api/cron/sequences` — every hour

Stripe and Twilio webhooks must point to the production URL.
