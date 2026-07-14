ALTER TABLE "notification_logs" ADD COLUMN IF NOT EXISTS "skip_reason" varchar(50);--> statement-breakpoint
ALTER TABLE "user_notification_preferences" ADD COLUMN IF NOT EXISTS "notify_via" varchar(10) DEFAULT 'both' NOT NULL;
