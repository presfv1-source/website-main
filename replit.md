# LeadHandler Web
LeadHandler.ai is a premium lead conversion system that automates and integrates every stage of the real estate transaction for brokerages, turning online leads into qualified opportunities.

## Run & Operate
- **Run Development:** `npm run dev`
- **Build:** `npm run build`
- **Typecheck:** `npm run typecheck`
- **Codegen (Drizzle Kit):** `npm run db:generate`
- **DB Push (Drizzle Kit):** `npm run db:push`
- **Required ENV Vars:** `DATABASE_URL`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `RETELL_API_KEY`, `RESEND_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALENDAR_REDIRECT_URI`, `INTEGRATION_ENCRYPTION_KEY`, `NEXT_PUBLIC_APP_URL`

## Stack
- **Framework:** Next.js 16.1.6 (App Router)
- **Language:** TypeScript
- **Styling:** Tailwind CSS v4, shadcn/ui
- **ORM:** Drizzle ORM
- **Validation:** _Populate as you build_
- **Build Tool:** Next.js

## Where things live
- **Core Application Logic:** `src/app/`
- **API Endpoints:** `src/app/api/`
- **Database Schema:** `src/lib/db/schema.ts`
- **CRM Integration Interfaces:** `src/lib/integrations/crm-provider.ts`
- **Lead Processing Pipeline:** `src/lib/pipeline/`
- **AI Conversation Logic:** `src/lib/ai/`
- **Commitment Flow Logic:** `src/lib/commitment/`
- **SMS/Twilio Handlers:** `src/lib/sms/`, `src/lib/twilio.ts`
- **Calendar Integration:** `src/lib/calendar/`
- **Lead Events:** `src/lib/events/lead-events.ts`
- **Compliance & Opt-Outs:** `src/lib/trust-center/signals.ts`, `src/lib/sms/can-send-outbound.ts`
- **Marketing Site Styles:** `marketing.css`
- **Component Library:** `src/components/`

## Architecture decisions
- **Commitment-First Handoff:** AI secures concrete next steps (e.g., proposed slots) before full qualification, prioritizing commitment.
- **3-Layer LLM Prompt System:** Enforces compliance, personality, and qualification paths for robust AI conversations.
- **Idempotency for Side Effects:** Critical post-commitment actions (SMS, agent handoff, calendar events) use atomic claims to prevent duplicates and ensure reliability.
- **Canonical Lead State:** A single source of truth for lead progression, informing dashboards and downstream processes.
- **Compliance-First Outbound SMS Gate:** All outbound SMS pass through a strict gate that prioritizes TCPA compliance, opt-outs, and consent before sending.
- **Partial Unique Index on Agent Tasks:** Guarantees at most one active commitment_followup task per lead at the database level to prevent timeline corruption.

## Product
- **Lead Conversion System:** Automates lead qualification, assignment, and follow-up.
- **AI-Driven Interactions:** Uses AI for initial contact, qualification, and conversation.
- **CRM Integrations:** Seamlessly connects with popular real estate CRMs (Follow Up Boss, kvCORE, Sierra Interactive, LionDesk).
- **Role-Based Access Control:** Granular permissions for agents, brokers, and owners.
- **Compliance Management:** Built-in features for TCPA, Fair Housing Act, and A2P 10DLC.
- **Real-time Reporting & Analytics:** Dashboards and weekly reports with AI-generated insights for performance.
- **Agent Availability & Calendar Sync:** Manages agent working hours and integrates with Google Calendar for event scheduling.
- **Stale Lead Rescue:** System for re-engaging inactive leads.

## User preferences
- Professional, accurate marketing copy — no overpromising, no Texas-only or beta-urgency language
- Settings page: "Assistant Behavior" (renamed from AI Behavior) and Webhooks visible to owners only; Follow-up Sequences and Re-Engagement visible to broker_pro+; dev tools visible to super_admin only; AI vendor labels (OpenAI/Anthropic) hidden from broker-visible UI
- Testimonials use first names + generic brokerage descriptions (no city names)
- Phone number on contact page: (409) 204-3334
- Agents page: table layout (not card grid) — agent name, active toggle, assigned/qualified today, active leads, last assigned (formatTimeAgo). Pro-only: capacity/day and weight fields in drawer
- Onboarding: 4-step self-serve wizard (Brokerage Profile → Team & Pricing → CRM Connection → AI Preferences + Launch). Step 1 collects brokerage name, EIN/Tax ID, business address, office phone, website, and provisions SMS number. Step 2 shows agent count selector with live pricing calculator using SEAT_PRICING ($2,000 base/5 seats, $397/additional) and team invite UI. Step 3 offers 2 CRM options: No CRM needed (default) or Connect your CRM (CrmPickerGrid with Follow Up Boss, kvCORE, Sierra Interactive, LionDesk). Step 4 sets AI conversation style (Direct/Conversational/Concierge) with demo previews, Post-Qualification Commitment System toggle (default ON), test SMS, final review summary, and SMS consent checkbox. Completion requires SMS consent and sets both `smsConsentAgreedAt` and `launchedAt` on the brokerage.
- Light mode only for app pages — dark mode completely removed from `/app/` routes (no `dark:` classes, no ThemeToggle, no ThemeProvider)
- Dark theme for all marketing/pre-login pages — homepage, features, pricing, about, contact, demo, how-it-works, how-we-qualify, security, terms, privacy, sms-consent, login, signup all use a consistent dark theme. CSS variables in `marketing.css` are remapped to dark values (`--white: #0c0c1d`, `--off: #111128`, `--ink: #e5e7eb`, etc.). Shared components (Navbar, SectionLabel, Button, CtaBanner, Footer) are all dark-themed. Clerk auth forms on login/signup use dark appearance variables.

## Gotchas
- **A2P 10DLC:** Outbound SMS uses `TWILIO_MESSAGING_SERVICE_SID` if configured, otherwise falls back to a long-code From number. Ensure A2P registration for reliable SMS delivery.
- **CRM Integration Caveats:** LionDesk does not expose a team users API, so `fetchAgents` will return empty.
- **Commitment Lead Status:** Unassigned committed leads now have `lead.status = "committed"` and `needsActionReason = "no_assigned_agent"`.
- **Manual Review for CRM Imports:** CRM-imported leads with unknown consent and `importConsentOverride` off will be marked with `needsActionReason="missing_consent"` for review.
- **Trust Center Score:** A missing `twilioFromNumber` will explicitly reduce the Trust Center score, as it's a required identity column for outbound SMS.
- **Daily Summary Cron:** Configured hourly in `vercel.json` (`0 * * * *`). The route itself gates execution to the 17–21 local-hour window per brokerage, so it must run hourly — do not set it to once-daily or brokerages in other timezones will be missed.
- **Owner Notifications Are Plan-Independent:** Qualified-lead, appointment-booked, and daily-summary alerts always reach the owner regardless of `brokerage.plan`. Channel selection goes through `resolveOwnerChannels()` in `src/lib/notifications/preferences.ts`; skipped sends are recorded in `notification_logs.skipReason` for the Settings "Send test" diagnostic.

## Pointers
- **Clerk Documentation:** [https://clerk.com/docs](https://clerk.com/docs)
- **Drizzle ORM Documentation:** [https://orm.drizzle.team/docs/overview](https://orm.drizzle.team/docs/overview)
- **Next.js Documentation:** [https://nextjs.org/docs](https://nextjs.org/docs)
- **Tailwind CSS Documentation:** [https://tailwindcss.com/docs](https://tailwindcss.com/docs)
- **Twilio Documentation:** [https://www.twilio.com/docs](https://www.twilio.com/docs)
- **OpenAI API Documentation:** [https://platform.openai.com/docs](https://platform.openai.com/docs)
- **Retell AI Documentation:** [https://docs.retellai.com/](https://docs.retellai.com/)
- **Stripe Documentation:** [https://stripe.com/docs](https://stripe.com/docs)