# Acceptance Test → Code Enforcement Map

## AT-1: Essentials — no auto-assign, owner gets summary, no agent ping

| Behavior | File | Line(s) | How |
|----------|------|---------|-----|
| Routing engine skipped | `src/lib/pipeline/index.ts` | 80, 87 | `isPro = brokerage.plan === "pro"` → `if (isPro)` gates `routeLead()` |
| Owner gets SMS summary | `src/lib/pipeline/index.ts` | 96–103 | `else` branch calls `notifyOwnerNewLeadSummary()` |
| Owner summary sends to owner phone | `src/lib/pipeline/notify.ts` | 139–141 | Finds `role === "owner"` in brokerage members, uses `owner.phone` |
| Agent never notified on new lead | `src/lib/pipeline/index.ts` | 87–104 | `notifyAgentNeedsAction`/`notifyAgentQualifiedLead` only called inside `if (isPro)` blocks |
| Lead stays unassigned | `src/lib/pipeline/index.ts` | 87–88 | `routeLead()` is the only function that sets `assignedAgentId`; never called for essentials |

## AT-2: Essentials — manual assign → agent gets context once

| Behavior | File | Line(s) | How |
|----------|------|---------|-----|
| No agent notification during pipeline | `src/lib/pipeline/index.ts` | 170–196 | Essentials enters `else` branches → `notifyOwnerNewLeadSummary` only |
| Manual assign triggers agent SMS | `src/lib/pipeline/notify.ts` | 45–84 | `notifyAgentQualifiedLead()` resolves agent phone via `getUserById(agentId)`, sends single SMS |
| Exactly once | `src/lib/pipeline/notify.ts` | 74–78 | Single `sendSms()` call per invocation |

## AT-3: Pro — auto-assign + agent notified once

| Behavior | File | Line(s) | How |
|----------|------|---------|-----|
| `routeLead()` called | `src/lib/pipeline/index.ts` | 88 | Inside `if (isPro)` block |
| Agent assigned atomically | `src/lib/db/queries.ts` | 98–113 | `UPDATE leads SET assigned_agent_id WHERE assigned_agent_id IS NULL` — returns boolean |
| Double-assign prevented | `src/lib/pipeline/routing.ts` | 131–136 | If `assigned === false` (0 rows affected), returns `agentId: null` — no notification fires |
| Agent notified on qualification | `src/lib/pipeline/index.ts` | 195–203 | `if (isPro)` → `notifyAgentQualifiedLead()` |
| Owner NOT notified | `src/lib/pipeline/index.ts` | 195 | Pro enters `if (isPro)` branch, skips `else` |
| Exactly once | `src/lib/pipeline/index.ts` | 88 | `routeLead` called once; notification called once |

## AT-4: Duplicate Twilio webhook — dedup via DB

| Behavior | File | Line(s) | How |
|----------|------|---------|-----|
| Atomic claim | `src/app/api/webhooks/twilio/sms/route.ts` | 35–46 | `claimMessageSid()` does `INSERT INTO processed_sms_sids ON CONFLICT DO NOTHING` |
| Second call skipped | `src/app/api/webhooks/twilio/sms/route.ts` | 94–98 | `if (!claimed)` → returns empty TwiML, never calls `processInboundSms` |
| Survives restart | `src/lib/db/schema.ts` | 428–431 | `processed_sms_sids` table with `sid` as primary key |
| Pipeline dedup | `src/lib/pipeline/index.ts` | 63–71 | `insertMessage()` with `twilioSid` + unique index as safety net |

## AT-5: STOP → opt-out confirmation, no future sends

| Behavior | File | Line(s) | How |
|----------|------|---------|-----|
| STOP detected | `src/app/api/webhooks/twilio/sms/route.ts` | 9, 77 | `STOP_KEYWORDS` Set + `keyword` match |
| Confirmation sent | `src/app/api/webhooks/twilio/sms/route.ts` | 14, 80 | Returns `TWIML_OPTOUT_CONFIRM` with unsubscribe message |
| `optedOut` set to true | `src/app/api/webhooks/twilio/sms/route.ts` | 78 | `setOptedOut(payload.From, true)` |
| Pipeline skips opted-out | `src/lib/pipeline/index.ts` | 57–61 | `if (lead.optedOut)` → early return |
| Manual send blocked | `src/app/api/messages/send/route.ts` | 37–42 | `if (lead.optedOut)` → 422 OPTED_OUT error |
| Sequences cancelled | `src/lib/pipeline/sequences.ts` | 34–38 | `if (lead.optedOut)` → `cancelLeadSequences()` |
| Re-engagement skipped | `src/app/api/cron/re-engage/route.ts` | 53 | SQL filter: `eq(leads.optedOut, false)` |

## AT-6: START → re-enables messaging

| Behavior | File | Line(s) | How |
|----------|------|---------|-----|
| START detected | `src/app/api/webhooks/twilio/sms/route.ts` | 10, 83 | `UNSTOP_KEYWORDS` Set + `keyword` match |
| `optedOut` set to false | `src/app/api/webhooks/twilio/sms/route.ts` | 84 | `setOptedOut(payload.From, false)` |
| Pipeline processes normally | `src/lib/pipeline/index.ts` | 57 | `optedOut === false` → no early return |

## AT-7: Webform lead (no consent) → sequence blocked

| Behavior | File | Line(s) | How |
|----------|------|---------|-----|
| SMS leads get consent | `src/lib/db/queries.ts` | 31, 42 | `consentedAt: isInboundSms ? new Date() : undefined` |
| Missing source = no consent | `src/lib/db/queries.ts` | 31, 38 | `isInboundSms = extra?.source === "sms"` (strict equality, no default). Source defaults to `"unknown"` not `"sms"` |
| Only explicit `source: "sms"` gets consent | `src/lib/db/queries.ts` | 31 | Caller must pass `source: "sms"` explicitly — Twilio webhook does, webform/lead webhooks don't |
| Sequence blocks without consent | `src/lib/pipeline/sequences.ts` | 40–45 | `if (!lead.consentedAt)` → skip with "No consent" error |
| Re-engagement blocks without consent | `src/app/api/cron/re-engage/route.ts` | 54 | SQL filter: `isNotNull(leads.consentedAt)` |

## AT-8: Cron endpoint security

| Behavior | File | Line(s) | How |
|----------|------|---------|-----|
| Shared auth helper | `src/lib/cron-auth.ts` | 3–18 | `validateCronSecret()` checks `Authorization: Bearer CRON_SECRET` |
| No secret = 500 | `src/lib/cron-auth.ts` | 5–9 | `if (!cronSecret)` → 500 "CRON_SECRET not configured" |
| Wrong secret = 401 | `src/lib/cron-auth.ts` | 12–14 | `if (authHeader !== Bearer ${cronSecret})` → 401 |
| Correct secret = null (pass) | `src/lib/cron-auth.ts` | 16 | `return null` |
| Escalation endpoint | `src/app/api/cron/escalation/route.ts` | 10–11 | `validateCronSecret(req)` |
| Re-engage endpoint | `src/app/api/cron/re-engage/route.ts` | 13–14 | `validateCronSecret(req)` |
| Sequences endpoint | `src/app/api/cron/sequences/route.ts` | 7–8 | `validateCronSecret(request)` |
| Digest endpoint | `src/app/api/digest/route.ts` | 10–11 | `validateCronSecret(req)` |

## Stripe Webhook Idempotency (Confirmed DB-Backed)

| Behavior | File | Line(s) | How |
|----------|------|---------|-----|
| Dedup table | `src/lib/db/schema.ts` | 433–437 | `processed_stripe_events` table with `event_id` as primary key |
| Atomic claim | `src/app/api/webhooks/stripe/route.ts` | 18–28 | `claimStripeEvent()` does `INSERT ON CONFLICT DO NOTHING` |
| Duplicate = 200 skip | `src/app/api/webhooks/stripe/route.ts` | 160–164 | `claimResult === "duplicate"` → returns 200 with `duplicate: true` |
| DB error = 500 retry | `src/app/api/webhooks/stripe/route.ts` | 166–168 | `claimResult === "error"` → returns 500 so Stripe retries |
