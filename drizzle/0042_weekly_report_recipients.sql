-- Task #97: Optional override list of email recipients for the weekly broker report.
-- When NULL/empty, the cron + send endpoint fall back to all owner emails for the brokerage.

ALTER TABLE "brokerages" ADD COLUMN IF NOT EXISTS "weekly_report_recipients" jsonb;
