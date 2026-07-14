---
name: A2P 10DLC readiness gate defaults ON
description: The global A2P_READY outbound gate defaults to enabled; only A2P_READY="false" disables it.
---

The outbound SMS gate's A2P 10DLC check defaults to READY. It blocks
production sends only when `A2P_READY` is explicitly set to the string
`"false"` (emergency kill-switch). A missing/unset value means ready.

**Why:** A brokerage cannot be provisioned an SMS number until its A2P 10DLC
campaign is already approved upstream, so by the time any send is even
possible the campaign is necessarily live. The global flag was therefore
redundant and was repeatedly tripping real sends with reason
`a2p_not_ready` when the env var was simply unset. The product owner
asked for it to be "true no matter what."

**How to apply:** The real per-send compliance protection still lives in the
other gates (opt-out, consent, subscription status, messaging paused) and in
the upstream number-provisioning requirement — do NOT reintroduce a
default-off A2P flag. If you ever need to halt all outbound at once, set
`A2P_READY="false"`. Non-production (`NODE_ENV !== "production"`) and
internal/test sends bypass this gate entirely.
