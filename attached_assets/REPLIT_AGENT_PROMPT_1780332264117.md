# Replit Agent Prompt: Apply LeadHandler Launch Fixes

You are working on the real LeadHandler.ai Replit project. I uploaded a folder named `changed-files` that mirrors the app's repository paths. Please apply these launch-readiness fixes by replacing the matching files in the Replit project with the files in `changed-files`.

Important:

- Delete `src/middleware.ts` if it still exists. Next.js now uses `src/proxy.ts`.
- Keep real environment variables already configured in Replit. Do not replace secrets with dummy values.
- After copying files, run:
  - `npm install`
  - `npm run typecheck`
  - `npm run lint -- --format stylish`
  - `npm run test`
  - `npm run build`
- Confirm production env has `NEXT_PUBLIC_APP_URL=https://leadhandler.ai`.

High-priority changes included:

- FUB webhook security now fails closed if no brokerage webhook secret exists.
- FUB OAuth now uses CSRF protection and verifies the callback brokerage belongs to the signed-in user.
- FUB OAuth now generates/stores a brokerage webhook secret and registers a secret-bearing webhook URL.
- Public form endpoints now have basic IP rate limiting.
- Production test-admin factory is disabled unless explicitly enabled with `ALLOW_SUPER_ADMIN_USER_FACTORY=true`.
- Settings now has an Escalation Policy UI so brokers/owners can set escalation minutes and recipient.
- Escalation API now normalizes/validates mobile numbers.
- Task escalation no longer treats phone escalation targets as email addresses.
- Next/React compiler compatibility fixes were applied so build/lint pass on the upgraded stack.
- Dependencies were upgraded to remove high-severity audit findings.

Manual production checks after deploy:

1. Open `/app/settings` and set Escalation Policy to a confirmed owner/manager mobile number and `15` minutes.
2. Open `/app/settings/trust-center`; readiness should improve after escalation is configured.
3. Run the owner QA/test-lead simulator if available.
4. Re-test Follow Up Boss and reconnect if needed so webhooks register with the new secret-bearing URL.
5. Create one fake FUB contact and verify it appears automatically in LeadHandler. If not, run `Sync FUB Now` and inspect webhook registration.
6. Confirm Twilio Messaging Service and brokerage sender are still configured.

Expected local verification before upload:

- Typecheck: pass
- Lint: pass with warnings only
- Tests: pass
- Build: pass
- `npm audit --omit=dev --audit-level=high`: pass, with only moderate Next/PostCSS advisory left
