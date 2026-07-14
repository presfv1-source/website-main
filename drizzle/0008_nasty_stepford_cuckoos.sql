CREATE TABLE IF NOT EXISTS "cron_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_name" varchar(50) NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"finished_at" timestamp,
	"ok" boolean,
	"duration_ms" integer,
	"detail" jsonb DEFAULT '{}'::jsonb
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "inbound_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel" varchar(20) DEFAULT 'sms' NOT NULL,
	"message_sid" varchar(128) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp,
	"processing_started_at" timestamp,
	"completed_at" timestamp,
	"last_error" text,
	"brokerage_id" uuid,
	"lead_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "inbound_jobs_message_sid_unique" UNIQUE("message_sid")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "inbound_jobs" ADD CONSTRAINT "inbound_jobs_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_jobs" ADD CONSTRAINT "inbound_jobs_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cron_runs_job_started_idx" ON "cron_runs" USING btree ("job_name","started_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbound_jobs_status_next_attempt_idx" ON "inbound_jobs" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbound_jobs_created_at_idx" ON "inbound_jobs" USING btree ("created_at");