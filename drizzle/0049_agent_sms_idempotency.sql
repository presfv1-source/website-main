-- Task #176: agent SMS idempotency stamps on `leads`.
-- Used by sendAgentSms (src/lib/notifications/agent-sms-send.ts) for the
-- atomic claim that prevents duplicate sends within a 60s window and
-- supersedes pre-commit `agentLeadRouted` when `agentCommitmentLocked`
-- has already fired for the same agent.
ALTER TABLE "leads"
  ADD COLUMN IF NOT EXISTS "last_agent_sms_template" varchar(50),
  ADD COLUMN IF NOT EXISTS "last_agent_sms_at" timestamp,
  ADD COLUMN IF NOT EXISTS "last_agent_sms_recipient_id" uuid REFERENCES "users"("id");

CREATE INDEX IF NOT EXISTS "leads_last_agent_sms_at_idx"
  ON "leads" ("last_agent_sms_at");
