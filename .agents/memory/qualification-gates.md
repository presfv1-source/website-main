---
name: Lead qualification hard gates
description: How buyer/seller commitment is gated and the early-commit pitfall to avoid
---

# Lead qualification hard gates

Commitment/handoff fires in `deriveProductionDecision` (src/lib/pipeline/decision.ts)
via either `score.hardGatesPassed && score.total >= 60` OR
`llmResult.isQualified && score.hardGatesPassed`. The second path means the LLM's
own `is_complete` flag can commit a lead the moment `hardGatesPassed` is true even
if the numeric score is under 60. So the hard gates in `computeLeadScore`
(src/lib/pipeline/scoring.ts) are the real qualification floor — not the score.

**Pitfall (fixed):** a representation gate written as `agentStatus !== "represented"`
passes when status is `"unknown"` (never asked), and an `financingOrBudget` OR-gate
passes on budget alone. Together they let a buyer commit after only intent + area +
timeline + budget — without ever being asked about financing or agent status.

**Rule:** any "must have asked" gate must require a *resolved* value, e.g.
`agentStatus === "not-represented" || agentStatus === "unsure"` so `"unknown"` fails
and the AI keeps qualifying. Keep the prompt's COMPLETION list in llm.ts in sync with
the scoring hard gates, or the LLM will try to complete before the gates allow it.

**Why:** vague/early commitment was the owner's complaint — leads handed to agents
with almost no qualifying info. The gates are what make a routed lead worth an
agent's time.
