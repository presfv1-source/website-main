# Final Launch Smoke Test

_Last updated: 2026-05-29_

A step-by-step checklist a **non-engineer (Preston) can run** end to end against a
deployed environment. Every step says exactly what to do and what "pass" looks
like. If a step fails, stop and note it — that's a launch blocker.

## Before you start

Fill these in for your run:

- Production URL: `https://__________` (your live domain)
- A test owner email you control: `__________`
- A test agent's phone + email (can be your own second number/inbox): `__________`
- A "lead" phone you can text from (your personal cell): `__________`
- `CRON_SECRET` value (from your Secrets, for the cron steps): kept private

Have two phones handy if possible: one acts as the **lead**, the test agent
phone receives the **handoff**.

---

## A. Account, onboarding, number, consent

- [ ] **A1. Sign up.** Go to `https://<your-domain>/signup`, create the test
  owner account. **Pass:** you land in the app, not an error page.
- [ ] **A2. Start onboarding.** You should be taken into the 4-step wizard.
  **Pass:** Step 1 (Brokerage Profile) loads.
- [ ] **A3. Brokerage profile.** Enter brokerage name, EIN/Tax ID, business
  address, office phone, website. Continue. **Pass:** an SMS number gets
  provisioned for the brokerage (a real number appears, since
  `TWILIO_SKIP_PURCHASE=false`).
- [ ] **A4. Team & pricing.** Pick a seat count; confirm the price calculator
  updates ($1,997 base / 5 seats, +$397 each extra). Invite your test agent.
  **Pass:** pricing math looks right and the invite is recorded.
- [ ] **A5. CRM step.** Choose "No CRM needed" (or connect FUB if testing that).
  **Pass:** you can continue.
- [ ] **A6. AI preferences + launch.** Pick a conversation style, leave the
  Post-Qualification Commitment System toggle ON. Send the **test SMS** to your
  cell. **Pass:** you receive the test text.
- [ ] **A7. SMS consent + launch.** Check the SMS consent box and complete.
  **Pass:** onboarding completes; the brokerage now has both
  `smsConsentAgreedAt` and `launchedAt` set (you reach the dashboard).

## B. First message, disclosure, opt-out / opt-in

- [ ] **B1. Create a test lead.** Easiest: from your **lead phone**, text the
  brokerage's provisioned number (e.g. "Hi, interested in a 3-bed"). Or use the
  owner test-lead tool. **Pass:** a new lead appears in the inbox.
- [ ] **B2. First-message disclosure.** The first AI reply to your lead phone
  must identify itself as an assistant and include opt-out language (STOP).
  **Pass:** you receive a compliant first message.
- [ ] **B3. STOP.** Reply `STOP` from the lead phone. **Pass:** you get the
  carrier/opt-out confirmation and the app stops sending to that number.
- [ ] **B4. START.** Reply `START` (or `UNSTOP`). **Pass:** messaging resumes;
  the lead can receive texts again.

## C. Qualification → commitment → handoff

- [ ] **C1. Qualify.** Reply naturally to the AI's questions from the lead phone.
  **Pass:** the AI proposes two concrete time slots.
- [ ] **C2. Reschedule.** Reply asking to reschedule. **Pass:** you receive new
  slots.
- [ ] **C3. Pursuit safety net (optional but recommended).** Go silent ~31+ min,
  then trigger the pursuit cron (see section F). **Pass:** you receive a soft
  check-in SMS.
- [ ] **C4. Commit.** Pick a slot. **Pass:** the **test agent phone** receives a
  handoff SMS **and** the test agent email receives an email **with a `.ics`
  calendar attachment**.
- [ ] **C5. Calendar (if Google connected).** **Pass:** the event shows on the
  agent's Google Calendar.
- [ ] **C6. Post-commit replies.** Text again after committing. **Pass:** the AI
  only confirms — it does **not** restart qualification.
- [ ] **C7. CANCEL.** Reply to cancel the appointment. **Pass:** the commitment
  is cancelled and the lead/owner views reflect it.

## D. CRM import consent (only if testing FUB)

- [ ] **D1. Connect FUB** in Settings, then **Sync FUB Now**. **Pass:** leads
  appear with source `followupboss`.
- [ ] **D2. Unknown-consent guard.** An imported lead with unknown consent (and
  the brokerage consent override OFF) is flagged
  `needsActionReason="missing_consent"` and is **not** auto-texted. **Pass:** no
  text goes out to that lead; it shows in the review/needs-attention surface.

## E. Billing

- [ ] **E1. Checkout.** From pricing/onboarding, start Stripe checkout with a
  Stripe **test card** (e.g. `4242 4242 4242 4242`). **Pass:** checkout succeeds
  and the plan activates.
- [ ] **E2. Payment failed.** In the Stripe Dashboard/CLI, trigger an
  `invoice.payment_failed` for the test customer. **Pass:** the brokerage flips
  to `past_due` (visible to the owner) and owner notifications still arrive.

## F. Cron safety nets (copy-paste; replace values)

Run these from any terminal. They must return JSON with counters.

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" \
  "https://<your-domain>/api/cron/commitment-pursuit"

curl -sS -H "Authorization: Bearer $CRON_SECRET" \
  "https://<your-domain>/api/cron/commitment-timeout"
```

- [ ] **F1.** Both return JSON (e.g. `success: true` plus counters). **Pass.**
- [ ] **F2. Auth check.** Run the same command **without** the
  `Authorization` header. **Pass:** you get `401` (the safety net is protected).

## G. Security spot-checks

- [ ] **G1. Health.** Open `https://<your-domain>/api/health`. **Pass:**
  `status: "healthy"`, and it shows **no** lead/customer data.
- [ ] **G2. Debug route is locked.** While logged in as a normal owner (not
  super-admin), open `https://<your-domain>/api/webhooks/twilio/test`.
  **Pass:** you get a 404/Not found — it does not show env/config.
- [ ] **G3. Audit preview is off.** Open `https://<your-domain>/audit-preview`.
  **Pass:** 404 (it stays off unless `AI_AUDIT_ENABLED`/`AI_AUDIT_TOKEN` are set).

## H. Build / typecheck / tests (engineer or CI runs these)

```bash
npm run typecheck   # expect: pass
npm run build       # expect: pass (needs a real NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)
npm run test        # see LAUNCH_HARDENING_REPORT.md for the current known result
```

- [ ] **H1.** `typecheck` passes.
- [ ] **H2.** `build` passes.
- [ ] **H3.** `test` — record pass/fail against the baseline in
  `LAUNCH_HARDENING_REPORT.md` (a small number of known test failures are
  tracked there and owned by separate tasks).

---

## Where to look when something fails

- **App behavior / lead timeline:** the lead's conversation + the owner
  needs-attention inbox.
- **SMS delivery:** Twilio Console message logs.
- **Email delivery:** Resend dashboard; in-app Settings "Send test"; the
  `notification_logs` `skipReason` field.
- **Server errors:** deployment runtime logs.
- **Cron output:** the JSON returned by the curl commands in section F.
