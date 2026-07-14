---
name: Volunteered-time direct commit
description: When a lead names a concrete time at the qualification moment, commit to it instead of re-offering slots — but guard against incidental numeric tokens.
---

# Honoring a volunteered time at qualification

At the qualification gate (inbound SMS pipeline), a lead can name a concrete
future time in the very message that pushes them over the qualification line
("sure — Tuesday at 2 works"). The commitment-first gate must commit to THAT
time (state → committed, `commitmentDetail: "callback_window: <time>"`,
`commitmentVerified: false`) rather than enforcing the deterministic two-slot
offer. Skipping this makes the AI ignore a time the lead already gave and
re-offer its own slots — the reported "re-offer after the lead volunteered a
time" bug.

**Why:** the two-slot enforcement path was unconditional on qualification, so a
volunteered time was discarded.

**How to apply:**
- Reuse the existing free-form commit machinery: `parseSchedulingIntent` +
  `isWithinBusinessHours` (business hours via `mergeAgentAvailability(brokerage
  hours, null)` since no agent is assigned yet), and dispatch the committed
  downstream flow (`runPostQualificationDownstream({committed:true,...})`).
- The committed downstream flow does NOT send a lead-facing SMS, so the pipeline
  still sends the single confirmation reply — no double-send.
- **Critical guard:** only trust the parsed time when the message contains an
  explicit scheduling cue (day/time-of-day word, am/pm, "at <time>", "works",
  "call", "book", …). Without the cue, a bare numeric/clock-like token (a price,
  "12.15") can false-positive-commit a lead on a critical state transition.
  Trusting `parseSchedulingIntent` alone at this gate is unsafe — it is context-
  free and will classify any parseable time as "specific".
