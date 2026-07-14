ALTER TABLE "crm_connections"
  ADD COLUMN IF NOT EXISTS "external_account_id" varchar(255);
--> statement-breakpoint

UPDATE "crm_connections"
SET "external_account_id" = nullif("config"->>'fubAccountId', '')
WHERE "provider" = 'followupboss'
  AND "external_account_id" IS NULL;
--> statement-breakpoint

-- Refuse to guess which live connection should win. The migration stops before
-- adding constraints so an operator can resolve unsafe historical duplicates
-- without deleting credentials or silently moving an account.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "crm_connections"
    WHERE "status" = 'connected'
    GROUP BY "brokerage_id", "provider"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Unsafe duplicate connected CRM connections exist for one brokerage/provider';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "crm_connections"
    WHERE "provider" = 'followupboss'
      AND "status" = 'connected'
      AND "external_account_id" IS NOT NULL
    GROUP BY "external_account_id"
    HAVING count(DISTINCT "brokerage_id") > 1
  ) THEN
    RAISE EXCEPTION 'One Follow Up Boss account is connected to multiple brokerages';
  END IF;
END $$;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "crm_connections_connected_brokerage_provider_uniq"
  ON "crm_connections" ("brokerage_id", "provider")
  WHERE "status" = 'connected';
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "crm_connections_connected_fub_account_uniq"
  ON "crm_connections" ("external_account_id")
  WHERE "provider" = 'followupboss'
    AND "status" = 'connected'
    AND "external_account_id" IS NOT NULL;
--> statement-breakpoint

-- Upgrade recoverable legacy write-back jobs in place. Ambiguous rows remain
-- version 1 and will be refused by the version-2 runner rather than sent to an
-- account that was not durably bound when the job was created.
UPDATE "inbound_jobs" AS job
SET "payload" = job."payload" || jsonb_build_object(
  'version', 2,
  'connectionId', connection."id"::text,
  'provider', connection."provider",
  'accountId', connection."external_account_id"
)
FROM "crm_connections" AS connection
WHERE job."channel" = 'crm_writeback'
  AND job."brokerage_id" = connection."brokerage_id"
  AND connection."status" = 'connected'
  AND coalesce((job."payload"->>'version')::int, 1) = 1
  AND (
    SELECT count(*)
    FROM "crm_connections" AS candidate
    WHERE candidate."brokerage_id" = job."brokerage_id"
      AND candidate."status" = 'connected'
  ) = 1;
