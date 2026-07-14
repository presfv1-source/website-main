-- Add blockers (varchar[]), riskLevelReason, conversationStateReason to leads
ALTER TABLE "leads"
  ADD COLUMN IF NOT EXISTS "risk_level_reason" text,
  ADD COLUMN IF NOT EXISTS "conversation_state_reason" text;

-- Add blockers as text[] (applied with explicit USING cast for jsonb→text[] migration safety)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='leads' AND column_name='blockers') THEN
    ALTER TABLE "leads" ADD COLUMN "blockers" text[] DEFAULT '{}';
  END IF;
END $$;

-- Add policy jsonb to brokerages (null = use platform defaults via getEffectivePolicy())
ALTER TABLE "brokerages"
  ADD COLUMN IF NOT EXISTS "policy" jsonb;

-- Indexes for NBA-driven cron queries
CREATE INDEX IF NOT EXISTS "leads_nba_action_idx" ON "leads" ("nba_action");
CREATE INDEX IF NOT EXISTS "leads_nba_computed_at_idx" ON "leads" ("nba_computed_at");
