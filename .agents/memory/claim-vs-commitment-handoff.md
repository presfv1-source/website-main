---
name: Claim vs commitment handoff rule
description: The two agent-handoff lanes, why claim must not fire for committed leads, and where it's enforced.
---

# Claim exists only before commitment

Two agent-handoff lanes, and they must not collide:

- **Lane 1 — Claim (pre-commitment):** a qualified-but-not-booked lead is
  broadcast to the agent pool with a "reply CLAIM <code>" text; first to reply
  wins. About accountability.
- **Lane 2 — Committed appointment:** a lead that booked a callback/consult is
  assigned to one agent who gets a "Callback locked — …" handoff (+ calendar
  event); no claim needed. About conversion.

**Sacred rule:** a *committed* lead must never be offered for claim. A booked
appointment that's also "up for grabs" is the collision the product must avoid.

**Where enforced / key facts:**
- `sendClaimNotifications` (the Lane-1 broadcast) has exactly ONE caller:
  `runPostQualificationDownstream` in `src/lib/pipeline/downstream.ts`. It is
  gated on `isPro && !committed`. The claim-timeout cron does NOT re-broadcast;
  it auto-reroutes after the window.
- Committed leads are handled exclusively by the commitment spine
  (`runPostCommitmentFlow` → `ensureCommittedLeadAccountability`).

**Known gap (intentional, tested):** in **claim mode**
(`routingMode==='claim'`), the spine still leaves a committed lead unassigned as
a `CLAIM_REQUIRED` task + stamps `claimSentAt` (asserted by
`ensure-accountability-routing.test.ts`); the claim-timeout cron later
auto-reroutes it. So committed leads aren't broadcast for claim, but in claim
mode they assign via cron (delayed) rather than immediately. Making commitment
force immediate assignment regardless of mode is a deliberate behavior change
that would break that test — get explicit sign-off before flipping it.
