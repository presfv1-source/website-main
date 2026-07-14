ALTER TABLE "brokerages" ADD COLUMN IF NOT EXISTS "public_intake_token" varchar(16);--> statement-breakpoint
ALTER TABLE "brokerages" ADD COLUMN IF NOT EXISTS "email_intake_trigger_ai" boolean DEFAULT true;--> statement-breakpoint
UPDATE "brokerages"
SET "email_intake_trigger_ai" = true
WHERE "email_intake_trigger_ai" IS NULL;--> statement-breakpoint
ALTER TABLE "brokerages" ALTER COLUMN "email_intake_trigger_ai" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "brokerages" ALTER COLUMN "email_intake_trigger_ai" SET NOT NULL;--> statement-breakpoint
UPDATE "brokerages"
SET "public_intake_token" = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
WHERE "public_intake_token" IS NULL;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'brokerages_public_intake_token_unique'
  ) THEN
    ALTER TABLE "brokerages"
      ADD CONSTRAINT "brokerages_public_intake_token_unique" UNIQUE("public_intake_token");
  END IF;
END $$;
