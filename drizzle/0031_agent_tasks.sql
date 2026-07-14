DO $$ BEGIN
  CREATE TYPE "agent_task_status" AS ENUM ('pending', 'completed', 'overdue', 'canceled', 'rescheduled', 'no_show');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "agent_tasks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "brokerage_id" uuid NOT NULL REFERENCES "brokerages"("id"),
  "lead_id" uuid NOT NULL REFERENCES "leads"("id"),
  "agent_id" uuid REFERENCES "users"("id"),
  "task_type" varchar(50) NOT NULL DEFAULT 'callback',
  "commitment_detail" text,
  "deadline" timestamp NOT NULL,
  "status" "agent_task_status" NOT NULL DEFAULT 'pending',
  "escalated" boolean NOT NULL DEFAULT false,
  "escalated_at" timestamp,
  "second_escalation" boolean NOT NULL DEFAULT false,
  "second_escalated_at" timestamp,
  "completion_notes" text,
  "completed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "agent_tasks_brokerage_id_idx" ON "agent_tasks" ("brokerage_id");
CREATE INDEX IF NOT EXISTS "agent_tasks_lead_id_idx" ON "agent_tasks" ("lead_id");
CREATE INDEX IF NOT EXISTS "agent_tasks_agent_id_idx" ON "agent_tasks" ("agent_id");
CREATE INDEX IF NOT EXISTS "agent_tasks_status_idx" ON "agent_tasks" ("status");
CREATE INDEX IF NOT EXISTS "agent_tasks_deadline_idx" ON "agent_tasks" ("deadline");
