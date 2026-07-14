---
name: Booking confirmation & auto-assign contract
description: How the AI booking message, the (removed) confirmation SMS, and assignment-failure visibility fit together in the commitment flow.
---

# Booking message = the handler reply, not a separate SMS

**Rule:** When a callback is locked, the lead receives exactly ONE booking
message — the committed-state handler's own `reply`. `runPostCommitmentFlow`
does NOT send a separate lead-facing confirmation SMS anymore (it only does
agent handoff + calendar event). The booking copy states time + who will call
and promises nothing else (no "you'll get a confirm shortly", no
RESCHEDULE/CANCEL footer).

**Why:** A second "you're confirmed" SMS duplicated the timeline and
over-promised. Removed the lead-confirmation send block and the
`buildLeadConfirmationSms` builder.

**How to apply:**
- Commit branches in `confirmation-sms.ts` (free-form + slot-pick) return
  `outboundAlreadySent: false` so the orchestrator sends the reply. Historically
  they returned `true` because the flow owned the send — do not revert that.
- Resolve "who will call" by re-reading `leads.assignedAgentId` AFTER the flow
  runs (routing may have just assigned an agent). Fallback: "one of our agents".
- `agentTasks.leadConfirmationSentAt` is now vestigial — never stamped by the
  flow. Tests assert it stays null.

# Assignment-failure visibility

**Rule:** `routeLead` returns `{ agentId, mode, reason }`. Genuine auto-routing
failure (normal mode, auto-routing on, no agent produced or routing threw)
records `leads.conversationStateReason = "assignment failed: <reason>"`.
Claim/manual modes are intentionally unassigned — NOT failures — so they keep
the normal `commitment: <source> — <detail>` reason and still escalate via
`needsActionReason = "no_assigned_agent"`.

**Why:** Owners need to see WHY a committed lead is unassigned, not a generic
needs-review line.

# Round-robin agent resilience

`getActiveAgents` dedupes rows by email (case-insensitive), falling back to id,
after the load-ordered query — collapses duplicate/stale agent rows so routing
picks a real least-loaded agent instead of a ghost.
