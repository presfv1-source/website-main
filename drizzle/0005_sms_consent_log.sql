CREATE TABLE IF NOT EXISTS "sms_consent_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" text NOT NULL,
	"phone" varchar(20) NOT NULL,
	"interest" text,
	"consent_text" text NOT NULL,
	"ip_address" varchar(64),
	"user_agent" text,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_sms_consent_log_phone_captured" ON "sms_consent_log" ("phone","captured_at");
