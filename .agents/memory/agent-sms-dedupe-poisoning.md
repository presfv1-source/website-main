---
name: Agent-SMS dedupe stamp poisoning
description: Why the agent handoff SMS dedupe claim must treat a non-queued send as failure
---

The agent-SMS idempotency claim stamps the dedupe key (`lastAgentSmsTemplate` +
`lastAgentSmsAt` on the lead row) BEFORE the Twilio send, as a compare-and-set to
win concurrency races. The stamp holds for a 60s window.

**Rule:** any caller of the send path must treat a non-throwing `{ queued: false }`
result as a failed send — release the claim and report `sent:false`. Only rolling
back on a thrown error is not enough.

**Why:** `sendNotificationSms` returns `queued:false` (without throwing) on several
silent paths (Twilio not configured, opt-out backstop, sender-resolution miss). If
the claim winner leaves the stamp after such a non-send, it poisons the 60s window:
every subsequent handoff attempt for that lead+agent returns `duplicate_window`
even though no SMS was ever delivered, and — because the caller reads `sent` — the
system believes the agent was notified and skips the owner-escalation backstop.
A real incident showed a commit-turn handoff logged failed/`duplicate_window` with
no preceding successful send; a retry only succeeded after the 60s window expired.

**How to apply:** the per-task handoff claim in `confirmation.ts` is intentionally
best-effort-once (no auto-retry; it relies on backstops). That design only works if
`sent` is accurate. Keep the queued-false → release-claim + `sent:false` handling so
`handoff.smsSent` is truthful and the owner backstop fires. A crash-after-stamp edge
remains, but is bounded by the 60s window expiry + the backstop.
