-- Task #93: Commitment accountability spine
-- Adds: agent_tasks.commitment_source / commitment_type / escalation_at /
-- owner_escalation_notified_at, lead_events table.

ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "commitment_source" varchar(30);
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "commitment_type" varchar(50);
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "escalation_at" timestamp;
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "owner_escalation_notified_at" timestamp;

CREATE INDEX IF NOT EXISTS "agent_tasks_escalation_at_idx" ON "agent_tasks" ("escalation_at");

CREATE TABLE IF NOT EXISTS "lead_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "brokerage_id" uuid NOT NULL,
  "lead_id" uuid NOT NULL,
  "type" varchar(50) NOT NULL,
  "actor" varchar(20) NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb,
  "created_at" timestamp DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "lead_events" ADD CONSTRAINT "lead_events_brokerage_id_brokerages_id_fk"
    FOREIGN KEY ("brokerage_id") REFERENCES "brokerages"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "lead_events" ADD CONSTRAINT "lead_events_lead_id_leads_id_fk"
    FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "lead_events_lead_id_idx" ON "lead_events" ("lead_id", "created_at");
CREATE INDEX IF NOT EXISTS "lead_events_brokerage_idx" ON "lead_events" ("brokerage_id", "created_at");
CREATE INDEX IF NOT EXISTS "lead_events_type_idx" ON "lead_events" ("type");
