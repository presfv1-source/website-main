---
name: Production data mutations on Replit
description: How to mutate the deployed (production) database when agent tools can't reach it.
---

# Mutating production data

**Rule:** Replit dev and prod are SEPARATE Postgres databases. The agent's
`executeSql(environment:"production")` is READ-ONLY, and Replit does not expose
the prod `DATABASE_URL`. The ONLY process that can write prod is the deployed
app itself (running with the prod connection string).

**Why:** A one-off prod cleanup (wiping demo/fake data, hard-deleting users)
cannot be done from the agent environment. It must be shipped as an
owner/admin-triggered endpoint inside the app, then published, then invoked from
the live site.

**How to apply:**
- Add a guarded endpoint (auth: own-brokerage owner OR super_admin) scoped to
  `session.brokerageId` — never accept a caller-supplied brokerageId.
- Validate the FK delete order in a ROLLED-BACK transaction against dev first.
- Scope every user-FK config delete (routing_rules, crm_agent_mappings) by
  brokerageId too; also delete notification_logs by recipientUserId because its
  brokerage_id is nullable and would otherwise block the user delete.
- Note: `getAgentsForBrokerage` returns ALL users regardless of `is_active`, so
  the existing soft-delete (removeAgent sets is_active=false) does NOT hide fake
  agents from the UI — a hard delete is required.
