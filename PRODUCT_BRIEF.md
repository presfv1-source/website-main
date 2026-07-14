# LeadHandler.ai — Product Brief

> A complete context document for AI analysis. Paste this into Grok / Claude / ChatGPT and ask it to evaluate the product, identify gaps, simulate broker/agent personas, or compare against competitors.

---

## 1. The One-Sentence Pitch

LeadHandler.ai is an AI-powered lead intake and qualification system that sits between a real estate brokerage's lead sources (any source — CRM, IDX, sign calls, social, referrals, ads) and their human agents — automatically responding to every new lead in seconds, qualifying them via SMS or voice, and handing only "ready-to-talk" leads to the right agent with a full briefing.

## 2. The Problem It Solves

Real estate brokerages get leads from all kinds of places — IDX sites, open houses, sphere of influence, referrals, social media, paid ads, CRMs, sign calls. **It doesn't matter where the leads come from. The problem is what happens after they arrive.**

Most leads never get properly qualified. Most leads never get a real conversation. The reasons are the same at every brokerage, big or small:

- Agents are slow or inconsistent in their response — leads ghost when they don't hear back fast
- Agents waste time on tire-kickers, wrong numbers, and people who already have an agent
- After-hours and weekend leads sit untouched until Monday
- Brokers have no way to enforce consistent follow-up across their team
- Good leads get distributed to the wrong agents (or to the same agents over and over)
- Leads that need a few touches before they're ready to talk get dropped after the first non-response

LeadHandler doesn't care how many leads a brokerage has, what they paid for them, or where they came from. It just makes sure **every lead gets answered immediately, qualified properly, and handed to the right agent ready to talk** — so agents only spend time on conversations worth their time.

## 3. Who It's For

> **[FOUNDER: confirm or refine these.]**

**Primary buyer (the person who pays):**
- Owners of independent real estate brokerages with **5–50 agents**
- Team leaders within larger brokerages who manage their own P&L
- Any brokerage that has leads coming in (from any source) and wants them qualified before an agent touches them

**Secondary user (the person who uses it daily):**
- Real estate agents on the broker's team who get the qualified handoffs

**Not the target (yet):**
- Solo agents (too small)
- 1000+ agent national franchises (too complex, different sales motion)
- Property managers, commercial real estate (different workflow)

## 4. How It Works (User Journey)

### For the brokerage owner:
1. **Sign up** at leadhandler.ai → 4-step self-serve onboarding wizard
2. **Connect their CRM** (Follow Up Boss, kvCORE, Sierra Interactive, LionDesk) OR use generic webhooks/Zapier — OR skip CRM entirely
3. **Get a dedicated phone number** auto-provisioned via Twilio (becomes the brokerage's AI number for SMS + voice)
4. **Invite their agents** (round-robin assignment by default; can also do broker-only or rules-based routing)
5. **Configure AI personality** (Direct / Conversational / Concierge), business hours, qualification focus
6. **Watch the dashboard** as leads flow in, get qualified, and convert into agent appointments

### For an inbound lead (the consumer texting the brokerage):
1. Lead comes in (from CRM webhook, inbound SMS, inbound call, or manual entry)
2. AI sends first message within seconds — brokerage-branded, not announcing it's AI
3. Conversation unfolds via SMS or voice — AI extracts name, intent (buy/sell), area, budget, timeline, financing status, whether they already have an agent
4. AI scores the lead 0–100 deterministically (financing is a hard gate)
5. Once qualified, AI offers two specific time slots ("would 2pm Tuesday or 5pm Wednesday work for a quick call?")
6. Lead picks a slot → AI confirms → assigned agent gets notified
7. Agent receives email with a full briefing packet + .ics calendar invite
8. Lead gets a confirmation message that their agent will reach out

### For an agent on the team:
1. Gets notified (SMS, email, or in-app) when a qualified lead is assigned
2. Sees the lead in their **agent dashboard** with the AI's full conversation transcript and qualification summary
3. Reviews the **handoff packet** (timeline, budget, motivation, pre-approval status, lender, etc.)
4. Has 10 minutes (configurable) to claim the lead before it bounces to the next agent
5. Reaches out with full context — no "tell me about yourself" cold start

## 5. The Data Model (What The Product Tracks)

### `brokerages` — the customer
The brokerage entity. Fields include:
- **Identity**: name, slug, EIN/Tax ID, address, website, office phone
- **Subscription**: Stripe customer ID, plan (`pro`), subscription status, agent count, trial dates, launch date
- **AI config**: provider (OpenAI/Anthropic), model, conversation style, system prompt overrides, qualification prompt, first-message template, market area, specialties
- **Routing**: mode (round-robin / broker-only / rules-based), fallback mode, claim timeout (default 10 min), commitment system enabled
- **Compliance**: SMS consent timestamp, messaging hours (default 8am–8pm), opt-out tracking, A2P 10DLC ready
- **Telephony**: assigned Twilio number, SID, messaging service SID
- **Notifications**: email/SMS toggles for new leads, hot leads, daily digest, weekly report, escalation alerts
- **Operational**: messaging paused, routing paused, escalation target email, re-engagement enabled (default 14 days)

### `users` — agents and brokers on a team
- Role: `agent`, `broker_essential`, `broker_pro`, or `owner`
- Routing weight (1–10) and capacity per day (default 8)
- Working days, working hours, timezone (per-agent availability)
- Calendar connection (Google Calendar OAuth, encrypted tokens)
- Active status (can be toggled to pause assignment)

### `leads` — the people being qualified
- **Identity**: name, phone, email, source (Zillow, FB, etc.), source detail
- **Status**: state machine across new → qualifying → qualified → committed → converted/lost (and many sub-states)
- **Ownership**: `ownershipState` (ai_owned / agent_owned / broker_owned / unassigned), assigned agent, ownership history with full audit log
- **AI scoring**: numeric score (0–100), confidence level, AI summary, qualification percentage, next-best-action, NBA reason, risk level
- **Qualification fields**: property interest, budget, timeline, financing status, pre-approval amount, lender name, area, motivation
- **Conversation state**: `ai_conversing`, `awaiting_commitment`, `human_handoff`, etc.
- **Outcomes**: agent feedback (good/bad lead), agent outcome reported (converted/lost/no_show/wrong_number/rescheduled/referred_out), closed-won timestamp, appointment booked timestamp
- **Compliance**: opted-out flag, consent status, consented-at timestamp
- **Rescue**: rescue status (not_rescued / queued / sent / reactivated), rescue outcome, source (cold-lead recovery campaigns)
- **Audit**: full handoff packet snapshot, NBA history, decision outcomes log

### `messages` — every SMS and voice call event
Every inbound and outbound message is logged with delivery status (queued/sent/delivered/failed/undelivered), timestamps, channel, AI vs human sender, and Twilio SIDs.

### Other key tables (high-level)
- `ownershipAuditLog` — full history of who owned each lead and why it changed
- `agentTasks` — tasks assigned to agents (call this lead, follow up by 3pm, etc.)
- `playbooks` — source-specific AI playbooks (different tone/qualification for Zillow vs. Facebook leads)
- `replyTemplates` — agent-saved canned replies
- `followUpSequences` + `leadSequences` — scheduled multi-touch campaigns
- `crmConnections` + `crmAgentMappings` + `crmTags` — CRM sync infrastructure
- `webhookEvents`, `outboundWebhooks`, `webhookDeliveries` — generic webhook plumbing
- `notificationLogs` + `inAppNotifications` + `userNotificationPreferences` — multi-channel notifications
- `rescueCampaignRuns` — cold-lead recovery batches
- `intakeLogs` — how every lead arrived (source, payload, processing result)
- `overrideLogs` — broker manual overrides for audit
- `ownerAuditLog`, `featureFlags`, `processedSmsSids`, `processedStripeEvents` — platform infrastructure

## 6. The AI: Personality & Behavior

### Three personality presets (broker chooses one)
- **Direct** — fast, transactional, gets to the question. Best for low-funnel leads who want to move quickly.
- **Conversational** (default) — friendly office-coordinator vibe. Sharp, calm, helpful. Not a salesperson.
- **Concierge** — warm, thorough, more high-touch language. Best for luxury or high-budget leads.

### What the AI is told it is
> "An AI-powered intake coordinator on the brokerage team. NOT the agent. You help gather info so the right agent can be matched."

This framing is critical — it naturally redirects pricing/showing/contract questions to the human agent.

### What the AI will not do (hard rules)
- Will not discuss specific pricing, valuations, contracts, comps, showings, or specific listings (always redirects to "I'll pass that to your agent")
- Will not ask about race, religion, national origin, familial status, disability, sex, or any protected class (Fair Housing Act compliance)
- Will not provide legal or financial advice
- Will not use "Reply 1) 2) 3)" numbered choices — always natural conversation
- Will not echo back the lead's answer in robotic ways ("buying, it is" — banned with explicit anti-pattern examples in the prompt)
- Will not use words like "awesome", "amazing", "perfect", "fantastic" (too sales-y / ChatGPT-y)
- Will not use em dashes or semicolons in texts (looks robotic)
- Will not proactively announce it's AI, but will confirm honestly if directly asked

### How qualification works
The AI gradually escalates question difficulty:
1. Easy first: "buying or selling?"
2. Then area / timeline
3. Then budget range
4. Then financing (pre-approved, cash, in-progress, not yet)
5. Then commitment (offer two specific time slots)

Scoring rewards completeness and seriousness:
- Pre-approved or cash: +25 points (financing is a hard gate)
- In-progress financing: +15
- Not yet talked to lender: +5
- Has timeline within 90 days: bonus
- Has specific area: bonus
- Already has an agent: AI politely wraps up and does NOT continue qualifying

### Voice channel
Same conversation engine, but with a voice overlay:
- Responses kept under 20 words
- No "reply" or "text" phrasing
- Greets naturally and varies every call
- Handles interruptions
- Honest about being AI if asked

## 7. Page-By-Page Walkthrough (What A Broker Actually Sees)

### `/app/dashboard` — Owner's home
Real-time stats (auto-refreshing every 4 seconds):
- Total leads, qualified leads, conversion %, response time
- **At-Risk panel** — leads going cold or stuck
- **Hot Leads Today** — top opportunities
- **Appointments Today**
- **Team Performance** — per-agent leaderboard
- **ROI This Month** — leads cost vs. expected pipeline value

### `/app/inbox` — The conversation hub
Like an SMS inbox but for the entire brokerage. Real-time updating:
- Left rail: list of all conversations sorted by activity
- Center: full thread (SMS + voice call cards)
- Right side: lead summary, qualification status, AI score
- Composer with reply templates
- Browser notifications + sound for new inbound messages
- Mark messages as viewed automatically when opened

### `/app/leads` — The pipeline view
Full table of all leads with:
- Status filter, source filter, financing filter
- Color-coded financing badges
- AI score column
- Agent assignment
- SLA countdown timers
- Bulk actions (assign, archive, etc.)

### `/app/agents` — Team management
Table of all agents on the brokerage:
- Active toggle (pause/resume assignment)
- Assigned today, qualified today, active leads, last assigned
- Pro tier: capacity per day, routing weight in side drawer

### `/app/routing` — How leads get distributed
Configuration UI for routing mode (round-robin / broker-only / rules-based) and fallback mode. Rules can be source-based, area-based, or custom.

### `/app/rescue` — Cold lead recovery
- Identifies leads that have gone stale (default 14+ days)
- Lets broker run AI re-engagement campaigns in batches
- Tracks rescue outcomes (reactivated, opted out, no response)
- Rescue campaign run history

### `/app/analytics` — Deeper performance data
Charts and breakdowns of conversion, response time, source ROI, agent performance over time.

### `/app/settings` — Configuration center
Sections include:
- **Profile** — brokerage info, branding, business hours, market area, specialties
- **Assistant Behavior** (owner-only) — AI personality, qualification prompt, first-message template, follow-up template
- **Playbooks** — source-specific AI behavior
- **Reply Templates** — agent canned replies
- **Follow-up Sequences** (broker_pro+) — multi-touch automation
- **Re-engagement / Win-Back** (broker_pro+) — cold lead settings
- **Notifications** — per-user preferences for SMS, email, in-app
- **Availability** — per-agent working hours, timezone, days, calendar integration
- **CRM Integration** — connect Follow Up Boss, kvCORE, Sierra, LionDesk
- **Webhooks** (owner-only) — generic inbound + outbound webhook setup

### `/app/audit` — Super-admin tool
Test entitlements and access controls across roles.

### `/app/billing` + `/app/account` + `/app/onboarding` + `/app/owner`
Stripe billing, account management, the 4-step setup wizard, and platform-owner-only tools (Twilio debug, etc.)

## 8. The Tech Stack

- **Frontend**: Next.js 16 (App Router), React 19, Tailwind CSS v4, shadcn/ui, Framer Motion, Recharts
- **Backend**: Same Next.js app + a custom Node server for the Retell voice WebSocket
- **Auth**: Clerk
- **Database**: PostgreSQL (Neon) with Drizzle ORM
- **Payments**: Stripe (subscriptions)
- **SMS**: Twilio (with A2P 10DLC compliance, Messaging Service SID support, delivery status callbacks)
- **Voice**: Retell AI (custom-LLM WebSocket integration)
- **AI**: OpenAI (GPT-4o default) and Anthropic (configurable per brokerage)
- **Email**: Resend
- **Calendar**: Google Calendar API (OAuth2, .ics fallback for non-Google)
- **CRM Integrations**: Follow Up Boss, kvCORE, Sierra Interactive, LionDesk + generic webhook + Zapier

## 9. Compliance & Guardrails

- **TCPA**: SMS consent tracked, opt-out keywords (STOP/UNSUBSCRIBE) handled by Twilio + product, consent timestamp on every brokerage and lead
- **A2P 10DLC**: Messaging Service SID support, delivery status persistence
- **Fair Housing**: AI prompt explicitly bans protected-class questions
- **Business Hours**: AI respects broker's configured messaging window (default 8am–8pm broker timezone)
- **Encryption**: API keys, calendar tokens, sensitive data encrypted at rest
- **Audit Trails**: Every ownership change, override, and agent action logged
- **Data Retention**: All messages, AI replies, metadata retained long-term

## 10. Pricing (Current Model)

> **[FOUNDER: confirm — based on onboarding flow:]**
- Base: **$1,997/month for 5 seats**
- Additional seats: **$397 each**
- Single tier: "Pro"
- Self-serve via Stripe checkout

## 11. Competitive Landscape

> **[FOUNDER: confirm or expand. This is what the competitive set typically looks like for this category.]**

### Direct AI lead-handling competitors
- **Structurely** — AI ISA for real estate, established
- **Conversica** — general AI sales assistant, used in real estate
- **AI-driven add-ons** to existing CRMs (Sierra, kvCORE building their own)

### Indirect (CRM + automation)
- **Follow Up Boss** + Zapier + manual SDRs — most common setup today
- **kvCORE** — all-in-one but weak AI
- **Sierra Interactive** — strong CRM, growing AI features
- **BoomTown** — incumbent CRM
- **LionDesk** — budget CRM

### The "do nothing" alternative
- Brokerage assigns a human ISA (inside sales agent) — costs $40K–$80K/year per ISA, inconsistent quality, no after-hours coverage
- Brokerage just hopes agents respond fast enough — most leads die

### LeadHandler's wedge
> **[FOUNDER: write 2–3 sentences about your differentiation. Possibilities: AI quality? Voice + SMS in one? Faster setup? Better handoff packets? Brokerage-team focus vs. solo agent? Price?]**

## 12. Open Questions For The Founder

These aren't in the codebase — please answer them so AI analysis can be specific to your business:

1. **What's your current customer count and ARR?** (or is this pre-revenue / early?)
2. **What's the median deal size for your customers?** (commission per closed lead × close rate × leads/month)
3. **What's your acquisition channel?** (cold outreach, content, partnerships, referrals?)
4. **What's the #1 complaint or feature request from existing customers?**
5. **What feature do you think is your biggest moat — and why?**
6. **What's the first thing a broker says "no" to in a sales call?**
7. **How long does it take a brokerage to see ROI?** (i.e. their first qualified-converted-to-closed lead through the system)
8. **What metric do you want to be best-in-class on?** (response time? qualification accuracy? conversion %?)

## 13. Suggested Prompts To Run This Brief Through

Paste this brief into Grok/Claude/ChatGPT and try these:

### Persona simulations
- *"You are a 15-agent independent brokerage owner. Your team gets leads from a mix of IDX site signups, sign calls, referrals, and a small Facebook ad budget. You're tired of leads not getting qualified before they reach your agents. Read this product brief. Tell me what would make you sign up immediately, what would make you walk away, and what 3 questions you'd ask on a sales call."*
- *"You are a real estate agent at a brokerage that just signed up for LeadHandler. Walk me through your first day using it. What do you love? What do you hate? What's confusing?"*
- *"You are the broker-owner's spouse / business partner. They want to sign a $2K/month contract for this. What's your concern?"*

### Competitive teardowns
- *"Compare LeadHandler.ai against Structurely. Where does LeadHandler win? Where does it lose? What features does Structurely have that aren't in this brief?"*
- *"If a brokerage is currently using Follow Up Boss + a part-time ISA, what's the migration story to LeadHandler? What stays, what goes?"*

### Product gap analysis
- *"Read the dashboard description. What metrics is a broker-owner going to want on Monday morning that aren't there?"*
- *"Read the agent experience. What's missing that would make an agent actually trust the AI's qualification (vs. assume every lead is bad)?"*
- *"Read the handoff packet description. Is there anything a top-producing agent would want that isn't in there?"*

### Market & pricing
- *"At $1,997/month base for 5 seats, who is the realistic buyer? What size brokerage breaks even on this in month 1, month 3, month 6 — based purely on agent time saved and qualified leads, not on ad spend?"*
- *"What's the steel-man case that this should be priced per-lead instead of per-seat?"*
- *"What's the strongest objection a broker will raise about replacing human ISAs with AI?"*

### Strategic / vision
- *"What's the bull case for this product becoming a $100M ARR business? What's the bear case?"*
- *"What adjacent product could LeadHandler build next that would be a natural expansion (not a distraction)?"*
- *"If you were the founder, what would you cut from the product to focus more sharply?"*

---

## How to use this brief

1. Paste this entire file into Grok / Claude / ChatGPT
2. Fill in the `[FOUNDER]` blanks at the top so the AI knows your business specifics
3. Run one persona prompt at a time so you can dig into each answer
4. Take the AI's output back to your real customers and validate — AI can pattern-match but it can't replace one real broker telling you what they want
