-- Task #115: brokerage opt-in to allow test leads to send to real phone numbers.
-- Default false (safe) — owners must explicitly set this in Trust Center settings
-- before test traffic reaches real subscribers.
ALTER TABLE brokerages
  ADD COLUMN IF NOT EXISTS send_test_traffic_to_real_numbers boolean NOT NULL DEFAULT false;
