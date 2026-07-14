ALTER TABLE brokerages
  ADD COLUMN IF NOT EXISTS escalation_next_agent_enabled boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS escalation_business_hours_only boolean DEFAULT false NOT NULL;
