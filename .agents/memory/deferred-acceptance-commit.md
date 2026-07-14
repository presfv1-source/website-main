---
name: Deferred-acceptance commit at qualification
description: Honoring a concrete time the lead volunteered a turn earlier, once the final qualification gate clears.
---

# Deferred-acceptance commit at qualification

When the pipeline crosses into qualified/commit-enforce, the direct-commit override historically only honored a concrete time if the CURRENT message carried a scheduling cue. Real flows break this: a lead accepts "Monday at 3 works" while a hard gate (e.g. "are you working with an agent?") is still open, then answers that gate ("No") — a message with no scheduling cue — so the accepted time was dropped and fresh slots were re-offered (the "double slot offer" bug).

**Rule:** capture the most recent `specific` scheduling intent (full datetime) from recent inbound messages as `contextSpecificAt`, and add a fallback that commits to it directly when `shouldEnforceCommitment && !acceptedCommitment && !hasSchedulingCue && !hasNegativeSchedulingIntent` and the time is future + in business hours.

**Why:** the lead already committed to a time; re-asking the scheduling question is a regression. But auto-committing a stale time is dangerous if the current message is a rejection.

**How to apply:** scope with two guards. (1) `!hasSchedulingCue` — if the current message IS about scheduling (accepting a different time / rejecting / changing), leave it to the parser/re-offer path. (2) `!hasNegativeSchedulingIntent` — an explicit cue-less rejection ("cancel", "different time", "no longer", "never mind", "reschedule") must skip the fallback. Critically, a bare "no" must NOT be treated as negative intent — it is the expected answer to the final qualification gate and must still commit the earlier time. Most rejections ("doesn't work", "not available") already trip `hasSchedulingCue`; the negative-intent regex only backstops the cue-less ones.
