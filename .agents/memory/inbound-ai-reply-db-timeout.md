---
name: Inbound AI reply dropped on DB connect timeout
description: Why a live lead can text in and get no AI reply — fire-and-forget pipeline + swallowed transient DB errors.
---

Inbound SMS processing (`processInboundSms`) is fire-and-forget: the Twilio
route responds 200 immediately and does NOT await it, so the pipeline runs in
the background, unbounded by Twilio's ~15s webhook timeout. The AI-reply block
catches everything as `"AI reply failed (non-blocking)"` and then marks the
webhook processed — so a transient failure means the lead silently gets no reply.

**Why:** A real lead texted and got nothing. Production logs showed the inbound
webhook received, then ~51s of queries all failing with pg's
`timeout exceeded when trying to connect`. The pool's `connectionTimeoutMillis`
was 5000ms — too short for a cold / auto-suspended / briefly-saturated Postgres
compute to hand back a connection. Every query in that window failed to acquire.

**How to apply:**
- Pool connect timeout must tolerate a slow/waking DB. Keep
  `connectionTimeoutMillis` generous (15s), `keepAlive: true`, and a
  `pool.on("error")` handler (an idle-client error is otherwise unhandled and
  can crash the server). Because inbound processing is background, long timeouts
  are safe here — they do NOT risk a Twilio timeout.
- Only retry idempotent READS on transient connection errors
  (`withDbRetry` in `src/lib/db/index.ts`). NEVER wrap a block that also sends
  SMS or writes non-idempotently, or a retry double-sends.
- The remaining gap for a true "cannot happen" guarantee is a durable outbox:
  on AI-reply failure, persist the intent (keyed by inbound MessageSid+lead) and
  have a worker retry later. The current fix reduces the failure window; it does
  not add durable recovery.
