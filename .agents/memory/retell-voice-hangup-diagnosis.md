---
name: Retell voice "hangs up after first question" diagnosis
description: How to diagnose inbound voice calls that drop right after the agent's opening line
---

# Retell voice call drops after the first question

**Symptom:** Caller dials the Twilio number, the Retell agent greets + asks one question, then the call ends within ~7s.

**How to diagnose (do this FIRST, before touching code/deploy/secrets):**
Query Retell's own record of the call — it is authoritative.
- `GET https://api.retellai.com/v2/get-call/{call_id}` with `Authorization: Bearer $RETELL_API_KEY`. Read `disconnection_reason`, `duration_ms`, and `transcript`.
- `GET https://api.retellai.com/get-agent/{agent_id}` (NOTE: agents are NOT under `/v2/`; calls ARE under `/v2/`).
- `GET https://api.retellai.com/get-retell-llm/{llm_id}` for `general_prompt`, `general_tools` (look for `end_call`), `begin_message`, `model`.
Get the `call_id` from the production log line `[voice-webhook] Retell call registered: retellCallId=...`.

**Key signal:** `disconnection_reason: "agent_hangup"` + **empty user transcript** (only the agent's line) + duration *shorter* than Retell's silence timeout (~10s) = the agent actively ended the call right after greeting, NOT a silence timeout. That is a Retell-side issue, NOT the app.

**CONFIRMED ROOT CAUSE (this incident, June 2026):** Inspect `transcript_with_tool_calls` from get-call. It showed exactly two entries: the agent greeting, then a `tool_call_invocation` of `end_call` fired immediately after, with NO user turn between. The agent's LLM (model **gpt-5.1**) generates the opener and calls `end_call` in the same turn. Behavior began when the agent was bumped to gpt-5.1 (agent_version 14/15); every call since records `userTurns=0`. Earlier working calls (agent_version 4) had full multi-turn convos.

**How to verify the pattern fast:** `POST /v2/list-calls` and print per call: duration, `agent_version`, `disconnection_reason`, and userTurns (count transcript lines starting with `User:`). A model/config regression shows as a clean before/after split in userTurns at a version boundary.

**This is NOT caused by:** app request handling, the `/llm-websocket/{call_id}` custom-LLM path (only used when `RETELL_CUSTOM_LLM_AGENT_ID` is set — empty here, so WS is never touched), Replit deployment secrets, or republishing.

**Fix (in Retell, requires user approval — it's a write to their live agent):** switch the agent's LLM model off gpt-5.1 to a stable voice model (gpt-4o / gpt-4.1) via update-retell-llm, AND/OR add a hard prompt rule: never call `end_call` until the user has spoken and either committed or explicitly declined. Don't end right after the greeting.

**Why this trail mattered:** Production logs showed scary healthcheck-500 restart loops, but the server was up (~1h uptime) at call time and `leadhandler.ai` returned 200 — restart loop was an earlier deploy window, a red herring. Also do NOT assume one-way audio just from an empty transcript; the tool-call log distinguishes "model ended it" from "agent never heard caller." The truth came only from Retell's call API.

**Separate known issue (does NOT drop the call):** `[retell-webhook] Signature verification failed` 401s on `/api/webhooks/retell` — breaks post-call lead qualification. Code verifies with `retellVerify(rawBody, RETELL_API_KEY, sig)` and `x-retell-signature`; `RETELL_WEBHOOK_SECRET` is not set/used. Investigate the API-key-vs-signature mismatch separately.
