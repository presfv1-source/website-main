ALTER TABLE "leads"
  ADD COLUMN IF NOT EXISTS "nba_history" jsonb,
  ADD COLUMN IF NOT EXISTS "decision_outcomes" jsonb;

CREATE TABLE IF NOT EXISTS "override_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "lead_id" uuid NOT NULL REFERENCES "leads"("id"),
  "brokerage_id" uuid NOT NULL REFERENCES "brokerages"("id"),
  "user_id" uuid REFERENCES "users"("id"),
  "overridden_nba_action" varchar(50),
  "overridden_nba_reason" text,
  "human_action" varchar(100) NOT NULL,
  "human_action_detail" text,
  "playbook_id" uuid,
  "lead_source" varchar(100),
  "created_at" timestamp DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "override_logs_lead_id_idx" ON "override_logs"("lead_id");
CREATE INDEX IF NOT EXISTS "override_logs_brokerage_id_idx" ON "override_logs"("brokerage_id");
CREATE INDEX IF NOT EXISTS "override_logs_created_at_idx" ON "override_logs"("created_at");
