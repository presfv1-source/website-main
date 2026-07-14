ALTER TABLE "brokerages" ADD COLUMN IF NOT EXISTS "escalation_next_agent_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "brokerages" ADD COLUMN IF NOT EXISTS "escalation_business_hours_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "brokerages" SET "escalation_business_hours_only" = false WHERE "escalation_business_hours_only" IS NULL;--> statement-breakpoint
ALTER TABLE "brokerages" ALTER COLUMN "escalation_business_hours_only" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "brokerages" ALTER COLUMN "escalation_business_hours_only" SET NOT NULL;
