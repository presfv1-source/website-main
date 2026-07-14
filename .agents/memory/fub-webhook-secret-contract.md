---
name: FUB webhook secret contract
description: Follow Up Boss inbound webhook URLs must carry the brokerage secret, or the receiving route rejects with 401.
---

# FUB webhook registration must be secret-bearing

The Follow Up Boss inbound webhook receiver verifies a per-brokerage secret on
every POST: it accepts the secret via `x-webhook-secret` / `x-fub-signature`
header OR a `?secret=` query param, and compares against `brokerages.webhookSecret`.
If the brokerage has no stored secret, or the request carries none, it fails
closed (401/“Missing/Invalid webhook secret”).

**Rule:** Any code that registers FUB webhooks with Follow Up Boss MUST (1)
ensure the brokerage has a stored `webhookSecret` (generate + persist a random
one if absent) and (2) embed that secret in the registered callback URL
(`?brokerageId=...&secret=...`). FUB stores the URL verbatim and replays it, so a
secret-less registration URL produces webhooks that can never authenticate.

**Why:** A launch patch centralized registration into a shared helper that built
the URL with only `brokerageId` and no secret. It type-checked and looked correct,
but every newly registered webhook would 401 in production — silent ingestion
breakage. The secret-ensuring + secret-embedding logic lives with the
registration helper, not the caller.

**How to apply:** When touching FUB webhook registration, confirm the registered
URL still includes the secret and that the secret is ensured before the FUB POST.
The ensure step should ideally be idempotent under concurrency to avoid a rare
double-register secret mismatch.
