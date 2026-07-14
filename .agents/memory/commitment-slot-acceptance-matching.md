---
name: Commitment slot acceptance matching layers
description: How a committed lead's free-form reply is matched to a proposed time slot
---

When a lead has stored `proposedSlots` and replies free-form, acceptance is matched
in layers (in `handleAwaitingCommitment...` in confirmation-sms.ts), in order:
1. `statedAt` exact wall-clock match (parser recognized a time) → that slot.
2. Clock-token fallback (runs only when `!statedAt`) → match colon/meridiem tokens
   to a slot's wall-clock; auto-pick only when exactly one slot matches.
3. Affirmative / slot-ref shortcut ("yes", "the first one") → defaults to slot 1.

**Why the clock-token layer exists:** the scheduling parser only treats a time as
"specific" when it has am/pm or a preposition ("at/around/by"). A reply like
"the 12:15 one" (colon, no am/pm) parsed as no-time, so it fell through to the
affirmative default and booked slot 1 — the wrong time. A real incident confirmed
this.

**How to apply:** only tokens carrying a colon or am/pm count as times — bare
numbers ("option 2", "the first one") must NOT be treated as clock times or they
hijack slot-number picks. Match on 12-hour hour + minute (and meridiem when the
token has one), in the stored `proposedSlotsTimezone`. If two proposed slots share
the same wall clock the match is ambiguous → do not auto-pick (falls through); this
residual ambiguity is acceptable, not a regression.
