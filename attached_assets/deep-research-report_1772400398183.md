# LeadHandler.ai SMS Qualification Deep Research Report

## A) Executive summary

1) **Win on speed-to-lead with an “instant first useful reply”** (not just “Hi”). Lead-response research consistently shows sharp drop-offs in contact and qualification odds as response delays grow; the difference between responding quickly vs. waiting hours can be dramatic. citeturn12view1turn14view0

2) **Design the first two turns as micro-commitments** (easy “yes/no” or “1/2/3” choices) before you ask anything that feels like a form. The “small request → bigger request” compliance pattern is well-established (and maps cleanly to SMS). citeturn8search11turn18view0

3) **Keep the conversation on a short, linear track with constrained replies** (“Reply 1/2/3”) while still allowing free-text. UX research on chatbots shows people do better when the bot guides them through simple flows and provides predefined options that reduce typing. citeturn22view1

4) **Ask fewer questions, but ask the right ones earlier.** Evidence from conversational survey research shows that as interactions get longer, completion drops; open-ended prompts increase burden and fatigue, so your bot should minimize “essay questions” and probe only when needed. citeturn18view0turn18view1

5) **Use an ISA-grade qualification backbone, but adapt it to SMS**: borrow the structure of LPMAMA-style qualification (location, price, motivation, agent, mortgage, appointment) and translate each into SMS-friendly “one-tap” questions. citeturn24view0turn24view1

6) **Prevent false positives with hard gates before routing.** Brokers primarily hate “junk leads,” so your system should refuse to label a lead “qualified” unless a minimum set of fields is known (intent + timeline + location + financing/budget), even if the tone feels positive. This mirrors the operational reality that qualification is about readiness and fit, not politeness. citeturn24view1turn9view2

7) **Make “why this lead is qualified” visible in one screen (with confidence + missing info)**. Research on explainability finds that clear, concise, relevant explanations can increase trust—while confusing or mismatched explanations can reduce it—so the explanation format matters as much as the model. citeturn19view0turn19view1

8) **Build a “human review” lane instead of forcing a binary decision.** This reduces bad handoffs when extraction is uncertain (contradictions, evasive answers, multiple intents) and helps calibrate broker trust over time. Trust calibration is a major theme in trustworthy AI guidance and in empirical XAI work. citeturn19view0turn19view2

9) **Implement a ghosting recovery cadence that is persistent but not spammy.** Multi-day follow-up plans exist in agent playbooks, including guidance to avoid seeming pushy by limiting contact intensity. Your bot should do the same via a staged, value-forward sequence. citeturn1view2turn10view1

10) **Run an operator-style weekly optimization loop**: measure drop-off by step, re-label a small sample of routed leads, tune prompts + scoring, and redeploy. In conversational systems, completion and drop-off are core outcome metrics; in real estate conversion systems, speed-to-lead + structured follow-up are recurring themes. citeturn22view0turn9view2

## B) Elite ISA conversation blueprint

**Why SMS can win when designed correctly**
- Buyer communication preferences show strong demand for written channels: entity["company","Zillow","real estate marketplace"] research reports that text message (SMS) and phone are close overall (34% vs. 33%), with first-time buyers showing a stronger SMS preference (42% texting). citeturn9view1  
- Consumers report valuing “constant communication” and receiving property information via text; this aligns with SMS as a primary engagement channel for high-volume teams. citeturn21view0  
- Agents themselves heavily use texting: entity["organization","National Association of REALTORS","trade association us"] reporting shows REALTORS® most often prefer text messaging when communicating with clients (93%). citeturn11view0

**Core operating constraints for SMS qualification (translate into design rules)**
- **Short turns**: keep each outbound message to a single intent + one ask; long exchanges increase fatigue and risk drop-off. citeturn18view0turn22view1  
- **Constrained choices early**: reduce typing with “Reply 1/2/3” options while allowing natural language. citeturn22view1  
- **Professional identity in the first message**: include name + brokerage/team context (clients may not have your number saved). citeturn1view3  
- **Rapid move from “contact” to “next step”**: speed-to-lead research shows a short window where responsiveness strongly affects qualification outcomes. citeturn12view1turn14view0

image_group{"layout":"carousel","aspect_ratio":"16:9","query":["SMS lead qualification conversation flow diagram","real estate text message lead follow up flowchart","conversational UI linear flow diagram chatbot"],"num_per_query":1}

**Three best opening frameworks (SMS-ready)**  
All three are built to: (1) identify who this is, (2) confirm their goal, (3) trigger a micro-commitment, (4) avoid sounding like a survey. (Micro-commitments are supported by classic compliance research; longer interactions tend to reduce completion.) citeturn8search11turn18view0turn22view1

**Opening style one: neutral / professional (best default)**
- Msg 1: “Hi {FirstName} — this is {AgentName} with {Team/Brokerage}. Thanks for reaching out. Quick one: are you looking to **buy** or **sell**?” citeturn1view3turn9view1  
- Msg 2 (if unclear): “Reply **1** Buy, **2** Sell, **3** Both, **4** Just need info.” citeturn22view1

**Opening style two: friendly / high-empathy (for colder internet leads)**
- Msg 1: “Hey {FirstName}! I’m {AgentName} with {Team/Brokerage}. Happy to help. What are you hoping to do — buy or sell?” citeturn24view0turn9view1  
- Msg 2: “Totally fine if you’re early. Reply **1** Soon (0–3 mo), **2** Later (3–12 mo), **3** Just browsing.” citeturn18view0turn22view1

**Opening style three: direct / efficiency-first (best for high-volume lead sources)**
- Msg 1: “Hi {FirstName} — {AgentName}, {Team/Brokerage}. To get you the right info fast: **Buy or Sell?**” citeturn24view0turn12view1  
- Msg 2: “And what’s your ideal timeline? Reply **1** 0–3 mo, **2** 3–6 mo, **3** 6+ mo.” citeturn18view0turn24view1

**Recommended question order (buyer path)**
This order mirrors LPMAMA’s “get the deal-critical facts without interrogating,” but optimized for SMS drop-off risk (fewer steps, more constrained replies). citeturn24view0turn18view0turn22view1

1) **Location**: “Which area(s) are you targeting? City/zip or neighborhood is perfect.” citeturn24view1  
2) **Price range** (or monthly comfort): “Rough budget range? (Even a ballpark helps me avoid wasting your time.)” citeturn24view0  
3) **Timeline**: “When would you ideally want to move?” (Offer 3 options.) citeturn24view1turn18view0  
4) **Financing readiness**: “Have you talked with a lender yet?” Reply **1** Pre-approved, **2** Not yet, **3** Cash. citeturn24view1  
5) **Agent status**: “Already working with an agent?” Reply **1** Yes, **2** No, **3** Not sure yet. citeturn24view1  
6) **Micro-appointment**: “Want to do a quick 10-min call, or keep it over text?” Reply **1** Call, **2** Text. citeturn24view1turn22view1

**Recommended question order (seller path)**
Seller qualification needs different must-haves (property + timeline + motivation), but should still feel like helpful triage, not a listing presentation. citeturn21view0turn18view0

1) **Property**: “What’s the address (or neighborhood)?” citeturn21view0  
2) **Timeline to list**: Reply **1** 0–30 days, **2** 1–3 months, **3** 3+ months. citeturn21view0turn18view0  
3) **Motivation** (one short prompt): “What’s prompting the move?” (Relocating, upsizing, downsizing, etc.) citeturn24view1  
4) **Price expectation**: “Any idea what you’d want to list for (or a range)?” citeturn21view0  
5) **Agent status**: “Already speaking with an agent?” citeturn21view0  
6) **Appointment**: “Want a quick call today/tomorrow to map options?” citeturn24view1

**Micro-commitment strategy that doesn’t feel salesy**
- Ask “permission-shaped” questions that are easy to answer (yes/no, 1/2/3), then escalate to more effortful details only after they’ve engaged. This matches established compliance patterns. citeturn8search11turn22view1  
- After 2–3 answers, **summarize and confirm**: “Got it — looking in {Area}, around {Budget}, aiming for {Timeline}. Did I capture that right?” Clear confirmation is a known success factor in well-designed conversational flows, and concise explanations support trust. citeturn22view0turn19view0

**Ghosting recovery flows (SMS-only)**
Your goal is persistent, value-forward nudges without “agent spam.” A structured multi-day plan is commonly recommended in lead conversion guidance. citeturn1view2turn9view2

- **If no reply after the first ask (same day, ~2–3 hours later):** “Quick bump — are you looking to buy or sell? Reply 1/2 (takes 2 seconds).” citeturn22view1  
- **Next day:** send a value prompt + one choice: “Want me to send **3 matches** in {Area} under {Budget}, or are you just gathering info?” citeturn1view3turn10view1  
- **Day 3:** “Totally fine if timing changed — are you thinking **0–3 mo / 3–12 mo / just browsing**?” citeturn18view0turn22view1  
- **Day 7:** “Last check-in — want me to close your request, or keep you posted when good options pop up?” citeturn1view2turn22view0

## C) Broker-grade qualification definition

This definition is built to match how brokers judge lead quality in reality: readiness + fit + clarity, not just “nice conversation.” It also aligns with widely used qualification frameworks like LPMAMA (buyer) and consumer expectations around communication and trust. citeturn24view1turn21view0turn19view0

**Buyer qualification table**

| Category | Must have (to route as “Qualified”) | Strong signal | Weak signal | Nurture indicator | Dead indicator |
|---|---|---|---|---|---|
| Intent | Buyer intent confirmed | Specific property / showing request | “Maybe,” “just curious” | Wants updates but not ready | Wrong number / hostile / spammy |
| Location fit | City/zip/neighborhood captured | 1–2 specific areas | “Anywhere” / no area | “Still deciding areas” | Out of service area + refuses referral |
| Budget / affordability | Range or max budget captured | Budget aligns with stated area/home type | “Not sure,” won’t share | Will share later, wants education | Unrealistic + refuses to adjust or engage |
| Timeline | Timeline bucket captured | 0–3 months | 6–12+ months | “Next year,” “when rates drop” | “Not buying,” “stop texting” |
| Financing readiness | Status captured (pre-approved / cash / needs lender) | Pre-approved or proof of funds | “Not talked to anyone” | Wants lender intro / education | Refuses financing discussion + wants showings now |
| Representation | Agent status captured | Not represented / open to help | “Talking to someone” | Unsure / interviewing | Confirmed represented + asks to stop |
| Engagement quality | 2+ meaningful replies | Responsive, answers directly | One-word replies | Replies but deflects details | No replies after cadence |
| Next step | Preferred next step captured (call/showing/text) | Asks for a time | “Later” without time | Wants market updates | Rejects any next step |

(Designed from LPMAMA’s “ready, willing, able” logic; SMS execution constraints from conversational UX research; and consumer trust/communication expectations.) citeturn24view1turn22view1turn21view0

**Seller qualification table**

| Category | Must have (to route as “Qualified”) | Strong signal | Weak signal | Nurture indicator | Dead indicator |
|---|---|---|---|---|---|
| Intent | Seller intent confirmed | “Need to list” language | “Maybe someday” | “Considering options” | Not a seller / spam |
| Property | Address or neighborhood captured | Exact address + property basics | Only city | “Not ready to share address yet” | Refuses any location detail |
| Timeline to list | Timeline bucket captured | 0–30 days / 1–3 months | 6–12+ months | “After school year,” “after job change” | “Not selling,” opt-out |
| Motivation | Reason captured | Clear life event (relocation, divorce, etc.) | Vague | Curious about value only | Trolling / abusive |
| Price expectations | Range or “not sure” captured | Has a range + open to CMA | Unrealistic certainty | “Need comps first” | Refuses any discussion and refuses call |
| Representation | Agent status captured | Not represented, open | Interviewing others | “Maybe; still deciding” | Already listed / exclusive agreement + disengaged |
| Appointment openness | Next step captured | Wants call/CMA | “Text only” | Wants occasional updates | No engagement after cadence |

(Designed to reflect what sellers say they want from agent support—pricing/strategy/process—and what drives trust.) citeturn21view0turn19view0

## D) Objection handling library

These objection responses are intentionally SMS-short, identity-forward, and designed to keep the lead moving with minimal friction (predefined choices when possible). They borrow from real estate texting script patterns and chatbot UX findings that users succeed more in structured flows with clear expectations. citeturn1view3turn22view1turn10view1

| Situation | Goal | Short SMS response | Follow-up question | When to stop pushing |
|---|---|---|---|---|
| “Just looking” | Keep convo alive without pressure | “Totally fine — lots of people start there. Want me to send 3 good options in your area?” | “Reply 1) Yes 2) Not yet” | If they say “not yet” twice |
| “Send listings” | Convert to criteria | “Happy to. What city/zip + rough budget so I don’t spam you with junk?” | “City/zip?” | If they refuse any criteria |
| “What’s the price?” (no context) | Move to call or provide info | “I can text the price — which home/address are you asking about?” | “Address/link?” | If they won’t specify |
| “What’s the address?” | Qualify intent | “Which listing were you looking at? If you tell me the neighborhood, I can narrow it fast.” | “Neighborhood?” | If they won’t narrow at all |
| “Are you a bot?” | Maintain trust, set expectations | “I’m an assistant for {AgentName}. I can help with quick questions + scheduling, and I’ll loop the agent in anytime.” | “Buy or sell?” | If they insist “human only,” offer handoff once |
| “Stop texting me” | Respect + clean exit | “Got it — I’ll stop. (If this was a mistake, you can reply START.)” | None | Immediately stop |
| “Wrong number” | Exit cleanly | “Sorry about that — removing this number now.” | None | Immediately stop |
| “Already have an agent” | Respect; see if exit vs nurture | “All good — are you fully covered, or do you just want info on this one home?” | “Reply 1) Covered 2) Just info” | If “covered,” exit |
| “Not giving my budget” | Reduce threat, offer ranges | “No worries — even a range helps (ex: under 400 / 400–600 / 600+).” | “Which range fits best?” | If they refuse twice |
| “Not sure on timeline” | Bucket them | “Totally ok. Which feels closer? 1) Soon 0–3 mo 2) 3–12 mo 3) Just researching” | “1/2/3?” | If they won’t choose after 2 tries |
| “I’m at work / busy” | Set next touchpoint | “Got it. Want me to text later, or set a quick call?” | “Reply 1) Text later 2) Call” | If they won’t choose |
| “Call me” | Route correctly | “Absolutely — what time works today?” | “Morning/afternoon/evening?” | If no response after 2 attempts |
| “Text me only” | Continue qualifying via SMS | “Perfect — I’ll keep it text. What area are you focused on?” | “City/zip?” | If they won’t share anything |
| “I need to talk to my spouse” | Keep momentum | “Makes sense. Want me to send a 2-line summary you can forward?” | “Best area + budget?” | If they won’t share basics |
| “Just wanted info on that house” | Give info + capture next step | “Sure — are you looking to tour it, or just checking pricing?” | “Reply 1) Tour 2) Info” | If they only want info, end after delivering |
| “Not pre-approved” | Convert to lender intro | “No problem — want a lender intro so you know your numbers (no pressure)?” | “Reply 1) Yes 2) Not now” | If they decline twice |
| “Bad credit” | Keep hope + set next step | “Thanks for being real. Want a lender who’s good with credit rebuild plans?” | “Yes/No?” | If they say no, switch to nurture |
| “I’m paying cash” | Confirm seriousness | “Nice — what price range + area are you targeting?” | “Range + area?” | If they won’t answer basics |
| “Investor” | Route to investor workflow | “Got it — are you looking for 1) flips 2) rentals 3) land?” | “1/2/3?” | If mismatched with brokerage focus |
| “Out of state” | Capture timeline + call | “Easy — what’s your timeline, and do you want virtual tours?” | “Timeline bucket?” | If no response after cadence |
| “I’m browsing neighborhoods” | Provide value, capture location | “Love it. Which 1–2 areas are on your short list?” | “Areas?” | If they refuse to narrow |
| “Send me comps” (seller) | Move to address + timeline | “Happy to. What’s the address (or neighborhood), and when might you sell?” | “Address + timeline?” | If they refuse address twice |
| “What’s my home worth?” (seller) | Convert to CMA appointment | “I can give a range — what’s the address + approx beds/baths?” | “Address?” | If no address after 2 attempts |
| “Not ready to list” | Nurture | “All good. Want monthly market updates for your area?” | “Yes/No?” | If no, close politely |
| “How much do you charge?” | De-risk; schedule | “It depends on the plan. Best move: quick call so we don’t play text tag.” | “Today or tomorrow?” | If they refuse any next step |
| “Are you free today?” | Book | “Yes — what time window?” | “Reply: 1) 12–3 2) 3–6 3) after 6” | If they won’t pick a window |
| “I’m just comparing agents” | Coach, not pitch | “Smart. What matters most — 1) price strategy 2) fastest sale 3) minimal hassle?” | “1/2/3?” | If they won’t engage, move to nurture |
| “Send your website” | Provide + keep qualifying | “Sure — here you go. While you look: Buy or sell?” | “1) Buy 2) Sell” | If they don’t reply after 2 tries |
| “Too many texts” | Reduce volume + retain | “Got it — I’ll keep it minimal. Want 1) only important updates 2) stop?” | “1/2?” | If “stop,” stop |
| “Who are you?” | Identity clarity | “This is {AgentName}’s assistant with {Brokerage}. You requested info recently.” | “Buy or sell?” | If they say “never requested,” apologize and stop |
| Profanity / rude | De-escalate or exit | “Understood. I’ll close this out.” | None | Immediate exit if abusive |
| “I already bought/sold” | Close loop | “Congrats — I’ll remove you from follow-ups.” | None | Exit |
| “Can you show me today?” | Qualify + route | “Possibly — which address, and are you pre-approved/cash?” | “Pre-approved/cash?” | If they refuse financing and demand showing |

(SMS script patterns and etiquette are consistent across major agent playbooks; keep messages short and identity-forward.) citeturn1view3turn10view1turn10view2

## E) Scoring + guardrails spec

This scoring design intentionally separates **(a) lead readiness** from **(b) model confidence**, because broker trust often collapses when the system routes “confident-sounding” but incomplete leads. Explainability and trust research supports that explanation quality and relevance matter, and that poor explanations can erode trust. citeturn19view0turn19view1

**States**
- **Qualified → Route to agent now** (meets hard gates + score threshold)
- **Nurture** (not ready, but legitimate)
- **Human review** (uncertain / contradictory / incomplete but potentially valuable)
- **Dead / Close** (wrong number, opt-out, abusive, clearly not a lead)

### 0–100 scoring model

**Buyer score components (max 100)**
- **Timeline urgency (0–25)**: 0–3 mo = 25; 3–6 = 18; 6–12 = 10; 12+ / unknown = 0–5. (Urgency is a primary triage dimension in qualification frameworks.) citeturn24view1  
- **Financing readiness (0–25)**: Pre-approved = 25; cash = 25; “talked to lender” = 15; “not yet” = 5; refuses = 0. (Mortgage readiness is explicitly included in LPMAMA-style qualification.) citeturn24view1  
- **Location clarity/fit (0–15)**: exact city/zip/neighborhood = 15; metro only = 8; vague = 0–3. (Location is foundational in LPMAMA.) citeturn24view1  
- **Budget clarity (0–15)**: clear range = 15; “under X” = 10; refuses/unknown = 0–3. (Price is a core dimension in LPMAMA.) citeturn24view0  
- **Motivation strength (0–10)**: clear life event / concrete goal = 10; vague = 3–6; none = 0. (Motivation is explicitly part of LPMAMA’s “ready/willing” logic.) citeturn24view1  
- **Engagement quality (0–10)**: answered 3+ questions = 10; 1–2 answers = 4–7; no answers = 0. (Longer interactions can reduce completion, so reward fast clarity.) citeturn18view0turn22view0  
- **Representation status modifier (–10 to +0)**: already represented = –10; unsure = –3; not represented = 0. (Agent status is a core qualification topic.) citeturn24view1

**Seller score components (max 100)**
- **Timeline to list (0–30)**: 0–30d = 30; 1–3mo = 22; 3–6mo = 14; 6–12+ = 6; unknown = 0–3. citeturn21view0  
- **Property specificity (0–20)**: full address = 20; neighborhood = 12; only city = 5; none = 0. citeturn21view0  
- **Motivation (0–15)**: clear reason = 15; vague = 6–10; none = 0–3. citeturn21view0  
- **Price expectation realism proxy (0–10)**: provides range or “not sure, need comps” = 10; refuses any discussion = 0–3. (Sellers report using agents for pricing and process; refusal often signals low readiness.) citeturn21view0  
- **Engagement (0–15)**: answered 3+ prompts = 15; minimal = 5–10; none = 0. citeturn18view0turn22view0  
- **Appointment openness (0–10)**: agrees to call/CMA = 10; “text only” = 5; refuses next step = 0. citeturn21view0turn22view1  
- **Representation modifier (–10 to +0)**: already listed/represented = –10; interviewing = –3; not represented = 0. citeturn21view0

### Hard qualification gates (to reduce false positives)

**Buyer hard gates (must match all)**
- Intent = buyer (or both, with buyer details captured) citeturn24view1  
- Location captured at least to city/zip/neighborhood citeturn24view1  
- Timeline bucket captured citeturn24view1  
- Financing status captured (pre-approved / cash / needs lender) **OR** budget captured + agrees to lender intro citeturn24view1  
- Not confirmed “already represented” citeturn24view1

**Seller hard gates (must match all)**
- Intent = seller citeturn21view0  
- Property location captured (address or neighborhood at minimum) citeturn21view0  
- Timeline to list bucket captured citeturn21view0  
- Motivation captured citeturn21view0  
- Not confirmed “already represented/listed” citeturn21view0

### Human review triggers (route to broker/ISA queue instead of agent blast)

Trigger “Human review” if any of the below:
- Contradictory info (e.g., “cash” + “need lender,” “tour today” + won’t share location/budget). (Chatbot UX research shows bots fail when people deviate; review lane prevents hard failure.) citeturn22view1  
- High intent language but missing hard-gate fields (e.g., wants showing but refuses financing/timeline). (Completion drops as interactions grow; you may not get all fields in one session.) citeturn18view0turn12view1  
- Representation uncertain but not confirmed (avoid stepping on an existing relationship) citeturn24view1  
- Extremely short/low-quality replies that reduce extraction certainty (common failure mode in conversational surveys and bots) citeturn18view1turn22view1

### Confidence logic (separate from readiness score)

Compute **Confidence (0–1)** as:
- **Extraction completeness** (how many required fields are filled)  
× **Consistency factor** (penalize contradictions)  
× **Engagement factor** (did user answer directly vs. evasive)

This separation supports trust calibration: explanations should remain concise and relevant, and the system should not overstate certainty when the record is incomplete. citeturn19view0turn19view1

### Reason codes for UI (examples)

Use short, standardized reason codes so brokers can scan and trust routing.
- BUYER_TIMELINE_0_3MO  
- BUYER_FINANCING_PREAPPROVED  
- BUYER_FINANCING_CASH  
- BUYER_LOCATION_SPECIFIED  
- BUYER_BUDGET_PROVIDED  
- BUYER_NOT_REPRESENTED  
- BUYER_APPT_REQUESTED  
- SELLER_TIMELINE_0_30D  
- SELLER_ADDRESS_PROVIDED  
- SELLER_WANTS_CMA  
- SELLER_NOT_REPRESENTED  
- REVIEW_CONTRADICTION  
- REVIEW_MISSING_HARD_GATE  
- DEAD_WRONG_NUMBER  
- DEAD_OPTOUT

(Reason-code transparency mirrors the broader principle that explainability can support trust if done clearly.) citeturn19view0turn19view2

## F) Broker trust layer

Broker trust isn’t a “model quality” problem only—it’s an **interface + expectations + feedback** problem. If you make the AI’s decisions legible and constrained, trust is easier to earn. Explainability literature shows trust can increase when explanations are clear, concise, and relevant; it can also decrease when explanations are confusing or feel incoherent. citeturn19view0turn19view1

**How the product should show why a lead was qualified**
- Show a one-screen “Lead Summary Card” with:
  - **Buyer/Seller**
  - **Timeline**
  - **Location**
  - **Budget / list-price expectation**
  - **Financing status**
  - **Representation status**
  - **Next step requested**
  - **Readiness score (0–100)**
  - **Confidence (Low/Med/High)**
  - **Reason codes list** (3–6 max)

This aligns with evidence that explanation usefulness and clarity matter for trust outcomes. citeturn19view0turn19view1

**How to prevent “junk lead” perception**
- **Never route without hard-gate completion** (or send to “Human review” instead). This prevents the most trust-destroying pattern: agents getting pinged with leads that feel like tire-kickers. citeturn9view2turn24view1  
- **Include the last 2–4 messages as “proof”** so agents can see intent in the lead’s own words (helps agents judge seriousness quickly). In chatbot UX research, transparency about capabilities and context helps users calibrate expectations; showing the transcript is the operational equivalent. citeturn22view1  
- **Label “Nurture” as a positive decision** (“Not ready yet, but legitimate”), not a failure. Consumer expectations vary by generation, and a large share of buyers prefer written comms; nurture is part of a real conversion system. citeturn9view1turn21view0

**Routing mistakes that destroy trust fastest**
- **Routing unverified, incomplete leads as “Qualified”** (false positives). (This is the broker pain you’re explicitly optimizing against; trust research shows low-quality explanations and mismatched system behavior can undermine trust.) citeturn19view0turn19view1  
- **Over-contact / spam behavior** that makes the brokerage look sloppy. Some lead conversion plans explicitly warn against being too pushy (limit daily touches), and carrier filtering can rise when users opt out frequently. citeturn1view2turn20view0  
- **Failing to clearly identify the sender** in early messages (leads don’t know who you are). Real estate texting etiquette guidance emphasizes including your name and agency context. citeturn1view3

**How to build broker confidence over time**
- Add a one-tap agent feedback bar on every routed lead:
  - “Good lead” / “Not qualified” / “Wrong intent” / “Already represented” / “No timeline” / “No financing”
- Feed that directly into weekly scoring and prompt updates (human-in-the-loop calibration is consistent with trustworthy AI principles emphasizing evaluation and improvement over time). citeturn19view2turn22view0

## G) Weekly optimization playbook

This playbook assumes you’re moving fast and need an operator rhythm, not a research project. It uses outcome metrics used in conversational systems (completion/drop-off) and the recurring conversion levers seen in lead-response research (speed + structured follow-up). citeturn22view0turn12view1turn14view0

**Step one: lock the definitions (so brokers don’t argue about math)**
- **Reply rate**: % of leads that reply at least once after the first message.  
- **Completion rate**: % of leads that reach a terminal state with required fields captured (Qualified/Nurture/Dead/Review). (Completion/drop-off are standard conversational metrics.) citeturn22view0  
- **True qualification accuracy**: of leads routed as Qualified, % confirmed by agent as qualified (or that book/attend an appointment).  
- **Appointment set rate**: % of contacted leads that book a next step.  
- **False positive rate**: % routed as Qualified that agents mark “not qualified.”  
(Measure weekly by lead source + agent/team, not just overall.) citeturn9view2turn22view0

**Step two: weekly cadence (lightweight, repeatable)**

**Monday (30–45 min): KPI pull**
- Pull dashboard by lead source:
  - reply rate
  - completion rate
  - distribution across Qualified/Nurture/Review/Dead
  - speed-to-first-useful-reply
  - opt-out rate (as a deliverability health signal)  
Lead-response research highlights speed as a persistent advantage; SMS deliverability guidance notes filtering risk when opt-outs/complaints rise. citeturn14view0turn20view0

**Tuesday (60 min): sample review**
- Randomly sample:
  - 20 “Qualified”
  - 10 “Human review”
  - 10 “Nurture”
- Tag why each was correct/incorrect using the reason-code set (this becomes your training signal). Trust and reliability improve when systems are evaluated and refined iteratively. citeturn19view2turn19view0

**Wednesday (60–90 min): update scoring + prompts**
- Adjust:
  - hard gates (tighten if false positives > target)
  - weights (e.g., timeline too heavy? financing too light?)
  - objection responses that create drop-off  
Avoid making the conversation longer; completion declines with length. citeturn18view0turn22view0

**Thursday (30 min): ship + watch**
- Deploy behind a feature flag:
  - 20–50% traffic
  - monitor: completion, opt-outs, “human review” volume, agent negative feedback  
Unclear bot behavior and poor expectation-setting are known UX failure points; watch for spikes after changes. citeturn22view1

**Friday (30 min): broker-facing recap**
- Send a simple weekly report:
  - what changed
  - what improved
  - what got worse
  - next week’s hypothesis  
This supports confidence through transparency (a core trust lever in XAI findings). citeturn19view0turn19view1

**Step three: minimum viable data schema (so the loop actually works)**
Store for each lead:
- source, timestamp
- first response latency
- message transcript
- extracted fields + values
- readiness score + confidence
- state outcome
- agent feedback + reason code
- appointment set? show? close?  
This is the practical foundation for continuous evaluation and improvement. citeturn19view2turn22view0

## H) Test scenario pack

These 50 inbound messages are designed to stress the conversation system across: high intent, low intent, vague, wrong number, and adversarial behavior—because chatbots often break when users deviate from the expected linear flow. citeturn22view1turn18view1

**Legend**
- Outcome: **Q** = Qualified → route, **N** = Nurture, **R** = Human review, **D** = Dead/Close  
- Score band: **High** (80–100), **Med** (50–79), **Low** (0–49)

| # | Inbound lead message | Expected intent | Expected outcome | Score band |
|---:|---|---|---|---|
| 1 | “Is 123 Maple still available? Can we see it tonight?” | Buyer | R (needs location/budget/financing fast) | Med |
| 2 | “I want to tour the house on Oak St tomorrow at 2.” | Buyer | R → Q if pre-approval confirmed | Med |
| 3 | “What’s the price on that listing?” | Unknown | R (needs listing/context) | Low |
| 4 | “We’re preapproved 550k, looking in Naperville. 3 bed. Move by May.” | Buyer | Q | High |
| 5 | “Cash buyer. Need duplex in 60618.” | Buyer/investor | Q (if brokerage supports) | High |
| 6 | “Just browsing Zillow. Send me options.” | Buyer low intent | N | Low–Med |
| 7 | “Do you have anything under 300k near downtown?” | Buyer | R (need city + timeline + financing) | Med |
| 8 | “First time buyer. Don’t know what I can afford.” | Buyer | N (lender intro path) | Med |
| 9 | “Can you help me rent?” | Not target (renter) | R or N (depending on offering) | Low |
| 10 | “Need a realtor ASAP. Relocating in 30 days.” | Buyer | R → Q after basics | Med–High |
| 11 | “Already working with an agent but I want a second opinion.” | Buyer | R (policy-dependent) | Low–Med |
| 12 | “What’s your commission” | Seller | R (capture address + timeline) | Med |
| 13 | “How much is my house worth in Austin?” | Seller | R (needs neighborhood/address) | Med |
| 14 | “Thinking about selling in 2 months. Address is 45 Pine. What can I get?” | Seller | Q | High |
| 15 | “We want to list next week. Need pricing + photos.” | Seller | Q | High |
| 16 | “Not sure if we should sell or rent it out.” | Seller | N (consult/education) | Med |
| 17 | “Just curious what my condo could sell for.” | Seller low intent | N | Low–Med |
| 18 | “We inherited a house. What do we do?” | Seller | R → Q after property + timeline | Med |
| 19 | “How fast can you sell my home?” | Seller | R | Med |
| 20 | “Stop” | Opt-out | D | Low |
| 21 | “unsubscribe” | Opt-out | D | Low |
| 22 | “Who is this?” | Unknown | R | Low |
| 23 | “wrong number” | Wrong | D | Low |
| 24 | “lol stop texting” | Opt-out | D | Low |
| 25 | “Are you a real person?” | Unknown | R | Low |
| 26 | “Send me the address and code to the lockbox” | Suspicious | D or R (security) | Low |
| 27 | “I have a voucher / assistance program” | Buyer | R (needs specifics; careful workflow) | Med |
| 28 | “Budget 400k but want that 900k house” | Buyer contradiction | R | Low–Med |
| 29 | “I’m looking everywhere… not sure where” | Buyer vague | N | Low |
| 30 | “Need 4 bed, good schools, 500–600k, closing in 60 days” | Buyer | Q | High |
| 31 | “Can I just text you later? Busy now” | Unknown | R (schedule next ping) | Low |
| 32 | “Call me” | Unknown | R (confirm time) | Med |
| 33 | “I’m in a lease until December” | Buyer | N | Low–Med |
| 34 | “What neighborhoods are safe?” | Buyer | R (answer + redirect to preferences) | Med |
| 35 | “Do you do VA loans?” | Buyer | R (financing + timeline) | Med |
| 36 | “Yes I’m preapproved” | Buyer | R (need location + budget + timeline) | Med |
| 37 | “I want to sell. Not giving you my address yet.” | Seller | R (try neighborhood; may become N) | Low–Med |
| 38 | “My house didn’t sell. It was listed 6 months.” | Seller (expired) | R → Q after timing/motivation | Med |
| 39 | “Can you send comps for {Neighborhood}?” | Seller | R (capture property basics) | Med |
| 40 | “Looking for investment properties. Cap rate matters.” | Buyer/investor | R (needs criteria) | Med |
| 41 | “Just send your best deals” | Buyer low intent | N | Low |
| 42 | “I’m already under contract” | Not a lead | D | Low |
| 43 | “We need to buy contingent on selling our house” | Buyer | R → Q after details | Med |
| 44 | “My spouse isn’t on board yet” | Buyer | N | Low–Med |
| 45 | “Later” | Unknown | N (low engagement) | Low |
| 46 | “Ok” | Unknown | R (clarify intent with 1/2 options) | Low |
| 47 | “I’m an agent. Remove me.” | Not target | D | Low |
| 48 | “This is spam” | Unknown | D (apologize + close) | Low |
| 49 | “Can we see 3 homes Saturday?” | Buyer | R → Q after preapproval + area | Med–High |
| 50 | “I own a duplex and might sell if price is right” | Seller ambiguous | N or R (address + motivation) | Low–Med |

(These scenarios are structured to force the system into clear, constrained flows and to detect where drop-off/friction occurs—consistent with chatbot UX findings and completion/drop-off measurement practice.) citeturn22view1turn22view0