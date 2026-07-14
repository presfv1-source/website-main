---
name: First-message compliance suffix is a footer, not a greeting
description: Why buildFirstMessageSuffix must stay a concise disclosure footer and never re-greet/re-introduce the brokerage
---

The first-message compliance suffix (`buildFirstMessageSuffix` in
`src/lib/sms/first-message-suffix.ts`, appended atomically by
`applyFirstMessageDisclosure`) must be a concise footer, e.g.
`\n\nAI assistant for {brokerage}. Reply STOP anytime to opt out.`

**Why:** It used to open with a greeting/intro ("— Hi, this is the AI assistant
for {brokerage}. I help match you with the right agent. Reply STOP..."). The LLM
opener already greets and names the brokerage (e.g. "hi! thanks for reaching out
to Realty Group. before we dive in, what's your name?"), so the suffix produced a
second stacked intro in the SAME single SMS. Users reported this as the first
message being "double sent" (especially when the lead's name is unknown, since
then the LLM opener is a full generic greeting). Prod confirmed only ONE outbound
SMS was sent — the duplication was wording, not transport.

**How to apply:** Keep the suffix to the three compliance essentials only —
AI/sender disclosure, brokerage name, literal "Reply STOP" opt-out (A2P 10DLC /
TCPA). Never start it with "Hi," or a greeting, and don't restate the assistant's
purpose ("I help match you..."). The LLM FIRST MESSAGE RULE (llm.ts) already
forbids the model from announcing AI or including "reply STOP", so the suffix is
the SOLE source of the AI disclosure — don't reintroduce a greeting there. The
suffix wording is asserted in `src/__tests__/first-message-suffix.test.ts`; keep
them in sync.
