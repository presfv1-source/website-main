---
name: Escalation target semantics
description: brokerage escalationTarget is an E.164 phone, not an email — alerted by SMS through the outbound gate
---

# Escalation target is a PHONE number, alerted by SMS

`brokerages.escalationTarget` holds an **E.164 mobile number**, not an email. The Settings
"Escalation Policy" card collects it as a phone and promises "LeadHandler alerts this number."

**Delivery:** the task-escalation cron branches on `"@"`: an email-looking value is added to the
email recipients; a phone value is alerted by **SMS** (`sendSms`), gated by `canSendOutbound`
(subscription/A2P/sender/paused/opt-out). Brokerage *owners* are always emailed too, so the SMS
is an additive channel.

**Why `sendSms` is called WITHOUT `leadId`:** the alert goes to the brokerage's own escalation
line, not the lead. Passing `leadId` would prepend the lead's first-message compliance disclosure
and trigger the lead opt-out backstop — wrong for an internal broker alert.

**Known quirk:** `canSendOutbound` is lead-centric (its own docstring says internal owner/agent
notifications don't normally route through it). Routing the escalation SMS through it is a
deliberate product/review decision (use the same guardrails as lead messaging); a side effect is
that if the *lead* is opted out, the escalation SMS is suppressed — but the owner email still
fires, so escalation is never fully lost.

**How to apply:** keep escalation phone delivery on `sendSms` + `canSendOutbound`, never a raw
Twilio call, and never pass `leadId` for the broker alert.
