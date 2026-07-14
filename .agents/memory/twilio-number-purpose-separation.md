---
name: Twilio number-purpose separation
description: How demo/company vs brokerage Twilio numbers are kept isolated (outbound sender selection, inbound lead-creation guards).
---

# Twilio number-purpose separation

Three classes of number must behave independently: company/demo SMS line, a
company voice/demo line, and each brokerage's own outbound number.

## Outbound sender selection (centralized in src/lib/sms/sender.ts resolveSender)
- BOTH send helpers (`src/lib/sms.ts` SDK path, `src/lib/twilio.ts` REST path)
  delegate sender choice to `resolveSender`. Precedence: (1) both explicit
  `from` + `messagingServiceSid` → pass BOTH; (2) explicit `from` only; (3)
  explicit service only; (4) env `TWILIO_MESSAGING_SERVICE_SID`; (5) env
  `TWILIO_FROM_NUMBER`; else null (cannot send).
- **Why (pass both):** when a brokerage has both a from-number and a Messaging
  Service, passing the service ALONE lets Twilio's shared sender pool pick any
  number (e.g. the demo line). Passing both pins the brokerage's own number as
  the visible sender while keeping the A2P-registered service association.
  Earlier bug: the SDK helper preferred the service (incl. env fallback) and
  ignored an explicit `from` entirely.
- **Never force-combine the ENV service with an explicit `from`.** `resolveSender`
  only pairs an explicit `from` with an explicitly-passed service, never with the
  env `TWILIO_MESSAGING_SERVICE_SID`. **Why:** a from-number that isn't in the env
  service's sender pool would trigger Twilio error 21712. This also keeps the demo
  (`/api/demo/text-me`, from=`DEMO_FROM_NUMBER`, no service) unpinned = From only.
- All lead-facing callsites already pass both brokerage fields; the fix was
  purely in the two helpers, so it's centralized — don't reintroduce
  mutually-exclusive from/service selection.

## Inbound lead-creation guards
- Company-owned numbers are recognized via `isCompanyNumber()`
  (`src/lib/company-numbers.ts`), sourced from env `DEMO_FROM_NUMBER`,
  `DEMO_VOICE_NUMBER`, `COMPANY_NUMBERS`. The SMS webhook short-circuits these
  (after STOP/START/HELP/CLAIM, before `processInboundSms`) so they never create
  or attach a lead under a real brokerage.
- The pipeline inbound resolver uses `allowLeadPhoneFallback: false` (fail
  closed). **Why:** the lead-phone fallback attached texts sent to an
  unrecognized `To` number to whatever brokerage the sender was already a lead
  in, contaminating real pipelines with demo/company traffic. Configured-number
  and Messaging-Service matches still resolve normally.
- **How to apply:** to add a new company-owned number, set it in env (not code);
  the voice/demo line's Twilio Voice webhook must point at `/api/voice/demo`.

## Operational gotcha: which 409 number is the demo/voice line
- The only 409 number in the Twilio account is the demo SMS line, which now
  serves double duty — it is BOTH `DEMO_FROM_NUMBER` and `DEMO_VOICE_NUMBER`
  (same physical line, so its Set entry dedupes). Its Twilio Voice webhook is
  now POST `https://leadhandler.ai/api/voice/demo`.
- **Gotcha:** the public "call us" number shown on the marketing site is a
  DIFFERENT number that is NOT in this Twilio account (no subaccounts either),
  so its inbound voice cannot be webhook-configured here. Calling the advertised
  number does NOT reach `/api/voice/demo`. If a future task needs the advertised
  number to play the greeting, either repoint the marketing `tel:` link to the
  configured demo line or port/buy the advertised number into Twilio first.
