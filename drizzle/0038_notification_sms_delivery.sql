ALTER TABLE "notification_logs" ADD COLUMN "brokerage_id" uuid REFERENCES "brokerages"("id");
ALTER TABLE "notification_logs" ADD COLUMN "recipient_phone" varchar(20);
ALTER TABLE "notification_logs" ADD COLUMN "purpose" varchar(50);
ALTER TABLE "notification_logs" ADD COLUMN "twilio_sid" varchar(255);
ALTER TABLE "notification_logs" ADD COLUMN "delivery_status" varchar(20);
ALTER TABLE "notification_logs" ADD COLUMN "delivery_error" text;
ALTER TABLE "notification_logs" ADD COLUMN "delivery_updated_at" timestamp;

CREATE INDEX IF NOT EXISTS "notification_logs_brokerage_id_idx" ON "notification_logs" ("brokerage_id");
CREATE INDEX IF NOT EXISTS "notification_logs_twilio_sid_idx" ON "notification_logs" ("twilio_sid");
