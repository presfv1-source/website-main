# Production Environment Checklist

_Last updated: 2026-05-29_

This lists every environment variable the app reads, what it is for, where to
get it, and how to verify it. **No real secret values appear here.** Set these in
your deployment's Secrets (Replit Secrets / Vercel project env), never in code.

Validation is enforced at boot in `src/lib/env.mjs`. A few variables are
**hard-required** — the server will refuse to start without them.

Legend: **Required** = app fails or core flow breaks without it. **Conditional**
= required only if that feature is used. **Optional** = safe default exists.

---

## 1. Core runtime (Required)

| Var | Purpose | Where to get it | How to verify |
| --- | --- | --- | --- |
| `DATABASE_URL` | Postgres connection string (Drizzle). | Your Postgres/Neon provider. | App boots; `/api/health` returns `database.status: "ok"`. Must be a valid URL or boot throws. |
| `SESSION_SECRET` | Signs/verifies session + HMAC. | Generate 32+ random chars (`openssl rand -hex 32`). | Boot throws if missing or <32 chars. |
| `CRON_SECRET` | Bearer token guarding all `/api/cron/*`. | Generate 16+ random chars. | Boot throws if <16 chars. Cron curl with the header returns JSON; without it returns 401. |
| `INTEGRATION_ENCRYPTION_KEY` | AES key encrypting stored CRM/calendar credentials. | Generate exactly 64 hex chars (`openssl rand -hex 32`). | Boot throws unless it matches `^[0-9a-fA-F]{64}$`. |
| `NEXT_PUBLIC_APP_URL` | Canonical public URL used for OAuth redirects, FUB/Twilio webhook registration, email deep links. | Your live domain, e.g. `https://app.leadhandler.ai`. | Auto-derives from `REPLIT_DOMAINS` in dev; **must be set explicitly in production** or FUB webhook/callback links break. |
| `NODE_ENV` | Standard Node environment flag. | Set `production` in prod. | Platform usually sets this; `npm start` forces `production`. |

## 2. Authentication — Clerk (Required)

| Var | Purpose | Where to get it | How to verify |
| --- | --- | --- | --- |
| `CLERK_SECRET_KEY` | Server-side Clerk auth. | Clerk Dashboard → API Keys. | Login works; protected `/app/*` routes enforce auth. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Client-side Clerk auth. | Clerk Dashboard → API Keys. | Login/signup widgets render. A real key is required for the production build to prerender auth pages. |

> Configure sign-in/sign-up paths to `/login` and `/signup` in the Clerk
> Dashboard to match `middleware.ts`.

## 3. Billing — Stripe (Required for paid flow)

| Var | Purpose | Where to get it | How to verify |
| --- | --- | --- | --- |
| `STRIPE_SECRET_KEY` | Server Stripe API. | Stripe Dashboard → Developers → API keys. | Checkout/portal endpoints create sessions. |
| `STRIPE_WEBHOOK_SECRET` | Verifies Stripe webhook signatures. | Stripe Dashboard → Webhooks → signing secret. | `/api/webhooks/stripe` accepts events; `invoice.payment_failed` flips a brokerage to `past_due`. |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Client Stripe. | Stripe Dashboard → API keys. | Checkout UI loads. |
| `STRIPE_PRICE_ID_ESSENTIALS` | Price ID for Essentials plan. | Stripe → Products. | Plan selection maps to correct price. |
| `STRIPE_PRICE_ID_PRO` | Price ID for Pro plan. | Stripe → Products. | Public checkout uses it; falls back to `NEXT_PUBLIC_STRIPE_PRICE_ID_PRO` if unset. |

> Point the Stripe webhook at `https://<your-domain>/api/webhooks/stripe` and
> subscribe to at least `invoice.payment_failed`, `invoice.payment_succeeded`,
> and subscription lifecycle events.

## 4. Messaging — Twilio (Required to send SMS)

| Var | Purpose | Where to get it | How to verify |
| --- | --- | --- | --- |
| `TWILIO_ACCOUNT_SID` | Twilio account. | Twilio Console. | `/api/webhooks/twilio/test` (super-admin) shows `accountSid: SET`. |
| `TWILIO_AUTH_TOKEN` | Twilio auth. | Twilio Console. | Same diagnostic shows `authToken: SET`. |
| `TWILIO_FROM_NUMBER` | Long-code/sender number (fallback). Also read as `TWILIO_PHONE_NUMBER` in some paths. | Twilio phone number. | Outbound SMS sends from it when no Messaging Service is set. |
| `TWILIO_MESSAGING_SERVICE_SID` | Preferred A2P 10DLC sender. | Twilio → Messaging Services. | If set, outbound SMS uses it instead of the From number. |
| `A2P_READY` | Gate that says the A2P 10DLC campaign is approved. **Keep `false` until Twilio approves your campaign.** | You set this. | Stays `false` pre-approval; flip to `true` only after Twilio approval. |
| `TWILIO_SKIP_PURCHASE` | Skips real number purchases during onboarding (dev convenience). **Must be `false` in production.** | You set this. | `false` in prod so onboarding provisions a real number. |
| `ENFORCE_MESSAGING_HOURS` | Optional quiet-hours enforcement toggle. | You set this. | Optional; default behavior applies if unset. |

## 5. AI / LLM (Required: at least one provider)

| Var | Purpose | Where to get it | How to verify |
| --- | --- | --- | --- |
| `OPENAI_API_KEY` | Primary LLM for qualification. Takes priority. | OpenAI Dashboard. | AI replies generate. |
| `ANTHROPIC_API_KEY` | Fallback LLM if OpenAI key is empty. | Anthropic Console. | Used only when `OPENAI_API_KEY` is blank. |
| `LLM_MODEL` | Optional model override. | You set this. | Optional; defaults to a sane per-provider model. |
| `LLM_API_KEY` | Optional secret protecting `POST /api/llm/reply`. | You set this. | If set, that route requires `X-API-Key`/Bearer. |

## 6. Email — Resend (Required for notifications)

Email does **not** use a plain `RESEND_API_KEY` env var. It uses the **Replit
Resend integration/connector**, fetched at runtime via
`REPLIT_CONNECTORS_HOSTNAME` + `REPL_IDENTITY`/`WEB_REPL_RENEWAL` (platform-managed).

Inbound email intake is separate: configure Resend inbound domain `in.leadhandler.ai`,
add the MX record, point the inbound webhook to
`https://<your-domain>/api/webhooks/email-inbound`, and set
`RESEND_INBOUND_SIGNING_SECRET`.

| What to do | How to verify |
| --- | --- |
| Connect the Resend integration in Replit and verify a sending domain/`from_email`. | Settings → "Send test" notification delivers an email; failures are logged with a `skipReason`. |

| Var | Purpose |
| --- | --- |
| `RESEND_INBOUND_SIGNING_SECRET` | Inbound webhook signing secret from Resend. Required for `/api/webhooks/email-inbound`; the route fails closed without it. |
| `CONTACT_NOTIFY_PHONE` | Optional phone for contact-form SMS notifications. |

## 7. Voice — Retell (Conditional: only if voice enabled)

| Var | Purpose |
| --- | --- |
| `RETELL_API_KEY` | Retell API access. |
| `RETELL_AGENT_ID` | Retell agent (`agent_…`). |
| `RETELL_CUSTOM_LLM_AGENT_ID` | Agent for custom-LLM mode (points WS to `/api/retell-llm`). |

## 8. Calendar — Google OAuth (Conditional: only if calendar sync used)

| Var | Purpose | Where to get it |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` | OAuth client. | Google Cloud Console → Credentials. |
| `GOOGLE_CLIENT_SECRET` | OAuth secret. | Google Cloud Console. |
| `GOOGLE_CALENDAR_REDIRECT_URI` | OAuth redirect. | Must match `NEXT_PUBLIC_APP_URL` + calendar callback path. |

## 9. CRM — Follow Up Boss (Conditional: only if FUB used)

| Var | Purpose |
| --- | --- |
| `FUB_CLIENT_ID` / `FUB_CLIENT_SECRET` / `FUB_REDIRECT_URI` | FUB OAuth app. |
| `FUB_EMBEDDED_APP_SECRET` | Secret key to verify the HS256 JWT FUB signs for the embedded iframe (FUB → My Apps → Edit → Secret Key). |
| `FUB_SYSTEM_NAME` / `FUB_SYSTEM_KEY` | FUB system identification headers. |

## 10. AI Audit Preview (Optional — keep OFF in production)

| Var | Purpose |
| --- | --- |
| `AI_AUDIT_ENABLED` | Must be exactly `"true"` to enable the `/audit-preview` route. **Leave unset/`false` in production.** |
| `AI_AUDIT_TOKEN` | Secret token required to view the preview (constant-time compared). |

## 11. Miscellaneous / dev

| Var | Purpose |
| --- | --- |
| `DEMO_MODE_DEFAULT` | Default demo-mode flag (`true`/`false`, default `false`). |
| `DEV_ADMIN_EMAIL` | Dev/direct-login broker email. Do not rely on in prod. |
| `NEXT_PUBLIC_LAUNCH_MODE` | Optional marketing/launch UI flag. |

## 12. Platform-managed (do NOT set manually)

These are injected by Replit and read by the app — no action needed:
`REPLIT_DOMAINS`, `REPLIT_DEV_DOMAIN`, `REPL_IDENTITY`,
`REPLIT_CONNECTORS_HOSTNAME`, `WEB_REPL_RENEWAL`.

---

## Quick operator verification (no secrets exposed)

1. **Boot check** — Deploy; if the app starts, the four hard-required secrets
   (`DATABASE_URL`, `SESSION_SECRET`, `CRON_SECRET`, `INTEGRATION_ENCRYPTION_KEY`)
   passed validation.
2. **Health** — `GET https://<your-domain>/api/health` → `status: "healthy"` and
   `database.status: "ok"`. (Public probe — no business data is exposed.)
3. **Cron auth** — `curl -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/cron/commitment-pursuit`
   returns JSON; the same call without the header returns 401.
4. **Twilio config** — As a super-admin, open `/api/webhooks/twilio/test` and
   confirm `accountSid`/`authToken` show `SET` and `a2pReady` reflects your gate.
5. **Email** — Settings → "Send test" delivers; check `notification_logs` for
   any `skipReason`.
6. **Stripe** — Trigger a test `invoice.payment_failed` from the Stripe CLI and
   confirm the brokerage flips to `past_due`.

## Launch warnings (must be understood)

- `NEXT_PUBLIC_APP_URL` must be your real live URL or FUB webhook
  registration/callback links and email deep links will be wrong.
- `A2P_READY` must stay `false` until your Twilio A2P campaign is approved.
- `TWILIO_SKIP_PURCHASE` must be `false` in production or onboarding won't
  provision a real number.
- `CRON_SECRET` is mandatory; without it the commitment pursuit/timeout safety
  nets are effectively offline.
- Without a Twilio sender (`TWILIO_FROM_NUMBER` or `TWILIO_MESSAGING_SERVICE_SID`)
  the product cannot deliver SMS.
- Imported CRM/FUB leads default to unknown consent and do not auto-text unless
  the brokerage consent override is explicitly enabled.
- `AI_AUDIT_ENABLED` must be unset/`false` in production.
