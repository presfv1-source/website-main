// Test-only env baseline. The source zips exclude .env, so suites that import
// modules with import-time env validation (src/lib/env.mjs, src/lib/app-url.ts)
// need these to load. Real values always win — each is set only when unset.
// Deliberately NOT set here: TWILIO_*, RETELL_*, STRIPE_*, CLERK_* — several
// suites assert the "provider not configured" behavior.
process.env.NEXT_PUBLIC_APP_URL ??= "http://localhost:3000";
process.env.DATABASE_URL ??= "postgresql://user:pass@127.0.0.1:5432/lh_test";
process.env.SESSION_SECRET ??= "test-session-secret-0123456789abcdef";
process.env.CRON_SECRET ??= "test-cron-secret-0123456789";
process.env.INTEGRATION_ENCRYPTION_KEY ??=
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
