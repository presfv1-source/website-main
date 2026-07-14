---
name: Commitment offer/stored/booked must be one source
description: Why the awaiting_commitment slot offer text, stored proposedSlots, and eventually-booked slot must be a single deterministic value, plus contextual bare-hour resolution.
---

# Offered == Stored == Bookable

When a lead qualifies and enters `awaiting_commitment`, the pipeline must present the
EXACT slots it stored in `metadata.proposedSlots`. Do NOT keep the LLM's free-text
offer (e.g. "what time works on Tuesday?") while storing your own default slots.

**Why:** a desync (LLM offered Tuesday, pipeline stored default Monday slots) let a
later bare affirmative ("yes"/"thanks"/"12") trip the free-form acceptance path and
book slot 1 — a day/time the lead never actually saw. This was the "wrong-time
appointment booking" bug. The lead-facing offer, the stored slots, and the booked
slot must all derive from the same `finalSlots` array so they can never drift.

**How to apply:**
- In the `shouldEnforceCommitment && slotsForCommitment` branch, ALWAYS override
  `llmResult.replyText` with a deterministic concrete offer built from `finalSlots`
  (no `!commitmentOffered` gate). Store those same `finalSlots`.
- Honor a day the lead already anchored: scan recent inbound for a `contextDayHint`
  (parseSchedulingIntent) and regenerate the two offered slots starting from that day.

# Contextual bare-hour resolution

A reply like "12 works for me" names a time but no day. Resolve it against the day
the lead anchored earlier (`contextDay`) via `resolveContextualHourCommit` — never
let a bare number default to slot 1.

**Guardrails (keep them):** require an affirmative cue OR a bare-hour-only reply;
reject budgets (k/m suffix), decimals, colon-times without am/pm, and multi-digit
numbers; only accept a future time inside business hours. Afternoon heuristic: bare
1–7 → PM, 8–12 as-is (12 = noon).

**Two surfaces must both handle it:** (1) pipeline qualification (direct commit when
a contextual time resolves), and (2) `handleAwaitingCommitmentFreeForm` in
confirmation-sms — match the resolved time to a stored slot, else set
`forcedSpecificAt` and commit the requested time (not slot 1).

**Test-mock trap:** `commitment-flow.test.ts` pins an exact `db.select` call
sequence. The contextual brokerage/business-hours fetch in
`handleAwaitingCommitmentFreeForm` MUST stay lazy — only when `!statedAt` and the
reply contains a digit — or plain affirmatives ("yes", "second") gain extra reads
that shift the mocked sequence and break unrelated tests.
