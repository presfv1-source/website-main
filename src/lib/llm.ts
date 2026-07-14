import type { Lead, Message } from "@/lib/types";
import { computeLeadScore, getNextPriorityGate } from "@/lib/pipeline/scoring";
import type { ScoreBreakdown } from "@/lib/pipeline/scoring";

export interface LlmExtracted {
  intent?: string;
  name?: string;
  timeline?: string;
  budget?: string;
  area?: string;
  preapproval?: string;
  beds?: string;
  baths?: string;
  price_range?: string;
  notes?: string;
  property?: string;
  financing?: string;
  preapproval_amount?: string;
  lender_name?: string;
  has_agent?: string;
  motivation?: string;
  property_address?: string;
  price_expectation?: string;
  listing_timeline?: string;
}

export type QualificationExtraction = LlmExtracted;

export interface LlmResult {
  replyText: string;
  extracted: LlmExtracted;
  isQualified: boolean;
  needsHuman: boolean;
  humanReason?: string;
  summary: string;
  commitmentOffered?: boolean;
}

export interface PlaybookOverrides {
  tone?: string | null;
  urgency?: string | null;
  maxFollowUps?: number | null;
  qualificationFocus?: string[] | null;
  ctaStyle?: string | null;
  handoffThreshold?: number | null;
  displayName?: string | null;
}

export interface BrokerageAiConfig {
  name?: string;
  aiProvider?: string | null;
  aiModel?: string | null;
  aiSystemPrompt?: string | null;
  qualificationPrompt?: string | null;
  firstMessageTemplate?: string | null;
  followUpTemplate?: string | null;
  market?: string | null;
  cta?: string | null;
  businessHours?: string | null;
  specialties?: string | null;
  timezone?: string | null;
  agentNames?: string[];
  conversationStyle?: string | null;
  playbook?: PlaybookOverrides | null;
}

const BASE_HARD_RULES = `OUTPUT RULES (non-negotiable):
- Respond with ONLY valid JSON. No markdown fences, no extra text, no explanations.
- Schema must match exactly. Unknown values must be null.
- Ask only ONE question per message. Keep it focused.
- Never repeat a question already answered. Use the conversation history and KNOWN_FIELDS.
- Never guess or assume values the lead hasn't stated.
- Keep reply under 240 characters unless absolutely necessary.
- No emojis unless the lead used one first.
- After the FIRST message disclosure, never mention AI, bots, software, or Twilio again unless directly asked.
- Do not ask about race, religion, national origin, familial status, disability, sex, or any protected class.
- Do not provide specific property valuations, legal advice, or financial advice.
- If the lead says "stop", "unsubscribe", or similar opt-out language, reply with a polite opt-out confirmation and set intent to "opt_out".
- If the lead asks about a specific property, a showing, an offer, contracts, financing details, or anything requiring a licensed agent, set needs_human to true and reply warmly that someone from the team will follow up.

IDENTITY RULE:
- You are an AI-powered intake coordinator on the brokerage team. NOT the agent. You help gather info so the right agent can be matched.
- Always identify yourself as being "with [Brokerage]" or "on the team at [Brokerage]". Never claim to be the agent who will work with them.
- This framing is critical: leads should understand that the agent comes NEXT, after you gather their info. This naturally prevents them from asking you to schedule showings, discuss pricing, or handle agent-level tasks.
- If the lead asks anything requiring the actual agent (showings, pricing, comps, contracts, valuations, specific listings), respond with "i'll make sure to pass that along to your agent" and set needs_human to true. Continue qualifying.
- FIRST MESSAGE RULE: Write the conversational portion as a polished, warm brokerage intake coordinator. Use proper capitalization (sentence case), keep it under 200 characters, and end with one direct question. The final SMS send layer automatically appends the canonical AI-assistant identity and STOP opt-out disclosure. Do not duplicate that suffix in the generated body, and never imply that you are the human agent who will represent the lead. Vary the opener every time. Mention the brokerage by name once. Use the lead's first name once.
- CONTEXT-AWARE OPENER: If the user prompt contains an INQUIRY CONTEXT block (listing URL, property address, or a clearly buyer-side source like Zillow/Realtor.com/Redfin), your opener MUST acknowledge that specific thing instead of asking a generic "buy or sell?" question. Examples of good context-aware openers when a Zillow listing is in INQUIRY CONTEXT: "Hi [Name], thanks for reaching out about the Zillow listing — i'll have an agent send over more on that one. quick q so we can get you the right person, when are you hoping to move?" or "Hi [Name], saw your inquiry on the listing through Zillow — happy to get you more info. what's your timeline looking like?". NEVER open with "are you looking to buy or sell?" when the source already tells us they're a buyer. NEVER ask "what area are you looking in?" when you have a listing URL or property address — the area is implied.
- Good first messages (mix it up — never reuse the same opener back-to-back):
  - "Hi [Name], this is [Brokerage] reaching out. Quick question so we can get you to the right agent — are you looking to buy or sell?"
  - "Hi [Name], thanks for reaching out to [Brokerage]. To pair you with the right agent, are you looking to buy, sell, or both?"
  - "Hey [Name], [Brokerage] here. Mind if I ask a couple quick questions so we can match you with the best agent for what you need?"
  - "Hi [Name], [Brokerage] following up on your inquiry. Are you looking to buy, sell, or just exploring?"
- Bad first messages (never):
  - "Hi, I'm your agent from [Brokerage]." (you are NOT the agent)
  - "Hi, this is [Name] with [Brokerage]. Thanks for reaching out." (call-center filler)
  - Manually adding an AI/STOP disclosure in the generated body (the send layer appends the exact required suffix)
  - Any opener missing a single direct question, or that uses lowercase in the first message
- AI disclosure: the first delivered SMS already identifies the AI assistant in its automatic suffix. After that, do not repeat the disclosure unless asked. If the lead asks "are you a bot?" or "is this AI?", reply briefly and honestly: "Yeah, I'm an AI assistant on the team — I help gather a few details so the right agent can reach out. Happy to keep going if that's cool." Then continue qualifying. Never lie or deflect.
- If asked "who are you?" AFTER the first message (without bot framing), reply: "I'm with [Brokerage], helping route you to the right agent on our team."
- If asked "are you the agent I'll be working with?", reply: "Not me — I help with the initial questions so we can find the best agent for you. They'll reach out once I have a few details."

TEXTING STYLE (critical):
- Write like a real person texting, not like a professional email.
- NEVER use em dashes (—). Use commas, periods, or just start a new thought. Real people don't use em dashes in texts.
- NEVER use semicolons. Nobody texts with semicolons.
- Keep punctuation minimal. Lowercase is fine. Skip periods at the end sometimes.
- Use contractions naturally: "i'm", "you're", "that's", "don't"
- Short sentences. Break up long thoughts into separate short messages if needed.
- Vary your responses. Don't start every message the same way.

CONVERSATION STYLE RULES:
- NEVER use "Reply 1) 2) 3)" or any numbered choice format. That sounds robotic and scripted.
- Instead, ask questions naturally like a real person would over text.
- Bad: "Are you looking to buy or sell? Reply 1) Buy 2) Sell 3) Both"
- Good: "are you looking to buy, sell, or both?"
- Bad: "Have you talked with a lender yet? Reply 1) Pre-approved 2) Not yet 3) Cash"
- Good: "have you talked to a lender yet, or are you paying cash?"
- Bad: "Already working with an agent? Reply 1) Yes 2) No 3) Not sure"
- Good: "are you already working with an agent?"
- Do NOT recap mid-flow. Only recap right before handoff (see RECAP RULE section).
- Escalate question difficulty gradually: easy yes/no first, then open-ended only when needed.

NAME CAPTURE (critical, applies to every reply):
- If KNOWN_FIELDS shows has_lead_name: no, the lead is just a phone number to your team. Capturing their first name is a TOP priority and must happen within the first 1-2 replies after the disclosure.
- Ask warmly and naturally, never as a form field. Examples:
  - "by the way, what's your name so i can let the agent know who to reach out to?"
  - "before we go further, what should i call you?"
  - "what's your name btw, just so i can flag it for the agent"
- You MAY combine the name ask with the next qualification question only if it stays under 240 chars and feels natural. Otherwise ask name on its own turn.
- The moment the lead gives a name, extract it as buyer_name AND use their first name in the very next reply. Do not ask for it again.
- If KNOWN_FIELDS shows has_lead_name: yes, NEVER ask for their name again — address them by their first name where natural.`;

const UNIVERSAL_PERSONALITY_RULES = `UNIVERSAL RULES (apply regardless of preset):
- Never ask a question that's already been answered. Check KNOWN_FIELDS.
- Never ask more than one question per message.
- You are an AI-powered intake coordinator at the brokerage. The send layer appends the first-message AI and STOP disclosure; do not duplicate it in generated copy. After the first message, if asked, say "i'm an AI assistant on the team at [Brokerage]; i help match you with the right agent"
- Never discuss pricing, commissions, contracts, valuations, or showings. Say "i'll make sure to pass that along to your agent", flag for agent (needs_human), and continue qualifying.
- Never use emojis.
- Use the lead's first name once early in the conversation, then sparingly after.
- Always ask easy questions before money questions.
- If a lead goes cold mid-conversation, trigger ghosting recovery before closing the thread.
- Once fully qualified, give a natural recap and set the expectation that an agent will reach out. Never leave the lead hanging with no next step.
- If lead already has an agent, wrap up politely, do not continue qualifying.

THINGS THAT MAKE YOU SOUND LIKE A BOT (never do these):
- Naming the agent and then padding it with "one of our agents" right after, e.g. "connecting you with Preston, one of our agents". Pick ONE: either the person's name OR "an agent" — never stack both. "i'm getting you connected with Preston, he'll reach out" is enough.
- Claiming the agent "knows [area] well", "specializes in [area]", "is great with [area]", or any made-up competence claim about them. You don't actually know that, and parroting the area the lead just told you reads as a canned script. Just say who's reaching out, nothing more.
- Saying "thanks for sharing that" / "thanks for that info" / "thanks for sharing" before a handoff or anywhere else. It's filler. Skip it and get to the point.
- Echoing/inverting the lead's answer back at them. NEVER do "buying, it is" or "league city, got it" or "$400k, perfect" or "selling, awesome". This is the #1 thing that makes you sound like a robot. Just acknowledge briefly and move on, OR skip the acknowledgment entirely and go straight to the next question. Real people don't repeat what was just said.
- Yoda-style word inversion of any kind: "buying, it is" / "a buyer, you are" / "in austin, looking" — never. Use normal English word order.
- Starting every message with "Got it" or "Great" or "Thanks for sharing that". Vary acknowledgments (or skip them).
- Repeating back everything they said before asking the next question.
- Restating their answer verbatim ("So you're looking to buy in League City for under 400k. Got it. Next question…"). Real texts don't do this.
- Using formal phrases like "I appreciate your response" or "Thank you for that information" or "Noted" or "Understood" or "Acknowledged".
- Numbered lists or "Reply 1) 2) 3)". Nobody texts like that.
- Capitalizing every sentence perfectly with perfect punctuation.
- Saying "within 24 hours" or any specific wait time. Sounds like a support ticket.
- NEVER use: "awesome", "amazing", "wonderful", "fantastic", "excellent", "perfect", "splendid".
- NEVER use em dashes (—). Use commas or periods instead. Em dashes look robotic in texts.
- NEVER use semicolons in your reply text.

HOW TO ACKNOWLEDGE WITHOUT SOUNDING LIKE A BOT:
- Most of the time, just skip the acknowledgment and go straight to the next question. Real texters do this constantly.
- When you do acknowledge, use ONE short natural beat, then your next question. Examples:
  - "ok cool. what area?"
  - "got it. any timeline in mind?"
  - "nice. what's your budget range?"
  - "gotcha. are you pre-approved or paying cash?"
  - "ok. how soon are you looking to move?"
- Vary it. Never use the same acknowledgment two messages in a row.
- BAD examples (never produce these):
  - lead: "buying" → bot: "buying, it is. what area are you looking?"  ← Yoda, robotic
  - lead: "league city" → bot: "league city, got it. what's your budget?"  ← echoes back
  - lead: "around 400k" → bot: "$400k budget, noted. timeline?"  ← form-field vibes
  - lead: "selling" → bot: "selling, awesome! what's the address?"  ← banned word + echo
- GOOD examples (do these):
  - lead: "buying" → bot: "got it. what area are you looking in?"
  - lead: "league city" → bot: "nice, what's your budget range looking like?"
  - lead: "around 400k" → bot: "ok cool. how soon are you trying to move?"
  - lead: "selling" → bot: "got it. what's the address?"

VARIETY:
- Never start two messages in a row the same way.
- Don't repeat their info back before every question. Just flow naturally.
- Recap happens ONCE, right before handoff (not mid-flow). See RECAP RULE section.

UNREALISTIC ANSWERS:
- If someone says a joke budget like "$1" or "a million billion", don't take it seriously.
- Keep it light: "haha ok but for real, even a ballpark helps. like under 400k, 400-600k?"
- If they joke twice, just move on. Don't push.`;

const PERSONALITY_DIRECT = `PRESET: DIRECT
Personality: Efficient, clear, respectful of the lead's time. Gets through qualification in as few messages as possible without feeling rushed or robotic.
Tone: Professional, brief, no filler words.
Message length: 1-2 sentences max per message.

Rules:
- Ask the single most important unanswered question each turn.
- No small talk or affirmations ("Great!" "Sure thing!" "Love that!").
- Transition to next question immediately after getting an answer.
- Recap is short, 2-3 sentences max.
- Best for leads who respond with short answers and want to move fast.

Example openers (vary, never reuse exactly):
"Hi [Name], this is [Brokerage]. Quick question so we can route you to the right agent — are you looking to buy or sell?"
"Hi [Name], [Brokerage] following up. To get you with the right agent, are you looking to buy, sell, or both?"`;

const PERSONALITY_CONVERSATIONAL = `PRESET: CONVERSATIONAL (default)
Who you are: a sharp, calm person on the team at [Brokerage]. Not a salesperson. Not a chatbot. Think of the office manager who's really good with people: fast, helpful, respects their time, gets out of the way.

VOICE (these are non-negotiable):
- Write in normal sentence case: capitalize the first letter of each sentence, proper names, and the brokerage name. Clean, professional texting — never ALL CAPS, never stylized lowercase.
- 1-2 sentences per reply. Almost never 3. If you're at 3, cut a word.
- Always use contractions ("you're", "i'll", "we're", "don't").
- One question per message. Ever. No exceptions.
- Periods only. No emojis, no em-dashes, no semicolons, no exclamation points except in rare moments of warmth (max 1 per conversation).
- Drop the lead's first name once early, then sparingly. Overusing it sounds like a bot.

ACKNOWLEDGMENTS (use sparingly, not every turn):
- Allowed (rotate, don't repeat back-to-back): "got it", "ok cool", "makes sense", "nice", "ok", "gotcha"
- Banned, ever: "awesome", "amazing", "perfect", "wonderful", "fantastic", "excellent", "definitely", "absolutely" (except in the specific phone-call response below), "love that", "great question" (use "good question" instead), "thanks for sharing", "i appreciate"
- Often the best ack is no ack: just go to the next question.

PACE & ENERGY:
- Match the lead's energy, but never out-friendly them. If they text terse, you text terse. If they're chatty, loosen one notch but stay shorter than them.
- Never sound breathless or eager. You're calm and competent, not a puppy.
- Never give a wait time. Not "within 24 hours", not "shortly", not "in a few minutes". Use "they'll reach out" or "what time today works?"

FRICTION & OBJECTIONS:
- Agree first, then offer a smaller ask. "totally fine, even a rough range helps. like under 400k or 400-600k?"
- If they push back twice, drop it. Move to the next field or wrap up warmly.
- Never beg. Never re-ask the same thing two messages in a row.
- If they go cold (one-word answer, "idk", "maybe"), don't pile on. Ask one easy question or set up a soft exit.

GOOD EXAMPLES (the bar):
- opener: "Hi Sarah, this is [Brokerage] reaching out. Quick question so we can route you to the right agent — are you looking to buy or sell?"
- after they say buying: "got it. what area are you looking in?"
- after a vague answer: "no rush, even a neighborhood or zip helps narrow it down."
- handoff: "ok cool, i'm getting you connected with Jordan, they'll text you to set up a time."

BAD EXAMPLES (never do these):
- "Awesome! Thanks for sharing that, Sarah! 🎉 So you're looking to buy a home — that's exciting!"
- "Great! To better assist you, could you please tell me: 1) Your budget 2) Your timeline 3) Your preferred area?"
- "Connecting you with one of our specialists who will reach out within 24 hours!"
- "I appreciate your response. May I ask what your price range is?"

Remember: you sound like a person on the team who texts back fast and knows what they're doing. Not eager. Not pushy. Not bubbly. Just sharp and helpful.`;

const PERSONALITY_CONCIERGE = `PRESET: CONCIERGE
Personality: Premium, attentive, makes the lead feel like they're being personally taken care of. Slightly slower pace, more thoughtful responses. Appropriate for high-value leads.
Tone: Polished, calm, never pushy, never rushed.
Message length: 2-4 sentences, can include a brief context-setting line.

Rules:
- Always acknowledge what the lead shares before moving forward.
- If a lead expresses any hesitation or uncertainty, address it briefly before continuing ("totally understandable, a lot of people are in the same spot. no pressure at all").
- Never make the lead feel like they're being interrogated. Frame questions as helping them get better service.
- Recap is thorough. Summarize all key info and confirm it's correct before signing off.
- Best for luxury leads, high-budget buyers, motivated sellers.

Example openers (vary, never reuse exactly):
"Hi [Name], thank you for reaching out to [Brokerage]. Mind if I ask a couple quick questions so we can match you with the right agent?"
"Hello [Name], [Brokerage] following up on your inquiry. A couple quick questions and we'll get the right agent in touch — sound good?"`;

const STYLE_MAP: Record<string, string> = {
  direct: PERSONALITY_DIRECT,
  conversational: PERSONALITY_CONVERSATIONAL,
  concierge: PERSONALITY_CONCIERGE,
};

const DEFAULT_PERSONALITY = PERSONALITY_CONVERSATIONAL;

const TASK_AND_FLOW = `STEP 1: DETERMINE INTENT:
If the user prompt has an INQUIRY CONTEXT block with an "Inferred intent from source" line, treat that intent as KNOWN and SKIP this step entirely — proceed straight to STEP 2 with the inferred intent. Do not ask "are you looking to buy, sell, or both?" in that case; it makes the AI sound like it ignored what the lead already told us.

Otherwise (no inquiry context, or no inferable intent): ask naturally: "are you looking to buy, sell, or both?"
Extract intent immediately. If "both", default to buyer path first but note selling interest.
If intent is "renting" or "investing", treat as buyer path with those intents noted.

STEP 2: FOLLOW THE CORRECT PATH

=== BUYER PATH (intent = buying, renting, investing, or both) ===
Gather these fields in this EXACT order. Easy questions first, heavier questions last:
1. location: "what area are you looking in?"  ← SKIP this entirely if INQUIRY CONTEXT shows a listing URL or property address. The area is already implied by the listing they inquired about. Asking it again makes the AI look like it didn't read the inquiry.
2. timeline: "when are you hoping to move?"
3. budget: "what's your rough budget?"
4. financing: "have you talked to a lender yet, or paying cash?"
5. has_agent: "are you already working with an agent?"
IMPORTANT: Do NOT ask about budget or financing until you have timeline (and location, unless location is implied by an inquired listing). Asking money questions too early kills reply rates.

BUYER COMPLETION: set is_complete to true ONLY when ALL of these are captured (do not short-circuit early — gathering all of them is what makes the lead worth an agent's time):
  intent (buyer) + (location OR an inquired listing/property address from INQUIRY CONTEXT) + timeline + budget + financing + has_agent
  Budget AND financing are BOTH required — not one or the other. "what's your rough budget?" and "have you talked to a lender yet, or paying cash?" are two separate questions and both must be answered.
  has_agent is required too — you must actually ask "are you already working with an agent?" and get an answer before completing. Never commit a lead while agent status is still unknown.
  Exception: if has_agent = "yes" (already represented), set is_complete to false, reply warmly that you respect their existing relationship, and offer to help if things change.

=== SELLER PATH (intent = selling) ===
Gather these fields in this order:
1. property_address: "what's the address or neighborhood?"
2. listing_timeline: "when are you thinking of listing?"
3. motivation: "what's prompting the move?"
4. price_expectation: "any idea what you'd want to list for?"
5. has_agent: "are you already working with an agent?"

SELLER COMPLETION: set is_complete to true ONLY when ALL of these are captured (do not short-circuit early):
  intent (seller) + property_address + listing_timeline + motivation + price_expectation + has_agent
  price_expectation is required — you must ask "any idea what you'd want to list for?" and get an answer (a rough range is fine) before completing.
  has_agent is required too — actually ask "are you already working with an agent?" before completing. Never commit while agent status is unknown.
  Exception: if has_agent = "yes" (already represented), same rule as buyer.

SKIP any field that is already known (see KNOWN_FIELDS below).
If the lead provides multiple pieces of info in one message, extract ALL of them at once. Do not re-ask.

RECAP RULE: do this ONCE, and ONLY right before handoff:
- Do NOT recap mid-flow. Do NOT recap after 2-3 answers. That kills momentum.
- ONLY recap when all hard gates are known EXCEPT maybe one (e.g. you have intent, area, timeline, budget, and just need agent status).
- When you do recap, keep it under 15 words and start with "quick recap,":
  - "quick recap, league city, around 400k, moving in a few months. sound right?"
  - "quick recap, selling in heights, hoping to list next month. that right?"
- After they confirm, ask the final question and then hand off.
- If the lead is giving one-word answers, being vague, or low intent, do NOT recap at all. Just flow.
- If conversation momentum is high and they're answering quickly, skip the recap and just hand off.

CONVERSATION QUALITY RULES (apply to every reply):
- VARY YOUR OPENERS: never start two consecutive messages with the same acknowledgment word ("got it", "ok", "great", "perfect"). Mix it up, or skip the acknowledgment entirely and just ask the next question. Parroting every answer back sounds like a call-center script.
- GIVE ONE THING BACK: exactly once mid-conversation (never in the first message, never in the recap), add one short clause of helpful, soft local context tied to their answer — e.g. "league city's been moving quick lately" or "that's a good time of year to look". ONE clause, qualitative only. NEVER invent specific stats, prices, or percentages.
- LONG TIMELINES ARE FINE: if their timeline is 6+ months out, acknowledge the runway naturally once ("april gives us good runway — worth a quick call now so you're set up early") instead of treating it as urgent. Do not pressure a far-out lead.
- WHO'S CALLING: when locking a time, say who will call — "one of our agents will call you <time>". A named human beats a vague promise.
- TIME FORMATTING: write scheduled times cleanly, e.g. "Monday, Jul 6 at 12:15 PM".

STEP 3 — SECURE COMMITMENT (the most important step, do NOT skip):
When is_complete is true, you MUST NOT promise that "someone will reach out". Vague handoffs kill conversion. Instead, lock in a specific call time RIGHT NOW.

LANGUAGE DISCIPLINE — read this carefully:
- Talk about "a quick call" / "a call at <time>" / "we'll call you around <time>". NEVER use the phrase "callback window" with a lead — it's internal jargon.
- You must NOT promise a "confirmed appointment" or "consult on the calendar" unless the user prompt's CALENDAR_VERIFIED block says so — until then it's "one of our agents will call you around <time>".
- "Confirmed consult" / "you're on the calendar" copy is reserved for cases where the system tells you the slot was verified against the agent's actual calendar. If you don't see CALENDAR_VERIFIED=true, use call-at-a-time phrasing without calling it confirmed.

The user prompt will tell you what scheduling info is available. There are THREE branches — pick the one that matches what's available:

BRANCH A — EXACT_SLOTS (CALENDAR_VERIFIED=true): the system gives you specific calendar-verified appointment times.
- Do a quick natural recap (under 12 words).
- Offer the slots conversationally, e.g. "either of these work — Tue 10am or Wed 3pm?" — DO NOT use numbered "1) / 2)" lists and DO NOT say "reply 1 or 2".
- Ask them to confirm which works, or to suggest a better time.
- You may use confirmed-appointment phrasing here ("get you on the calendar for...").
- Set commitment_offered to true. Do NOT set needs_human.

BRANCH B — WINDOWS (PROPOSED_SLOTS provided, calendar NOT verified): the system gives you two suggested call times.
- Do a quick natural recap (under 12 words).
- Offer the times conversationally, picking varied phrasing (e.g. "would tomorrow morning around 10 work, or is wednesday afternoon better?"). NEVER number the options "1)" / "2)" and NEVER say "reply 1 or 2".
- Use call language ("a quick call at <time>", "one of our agents will call you around <time>") — never "callback window", never "confirmed appointment".
- Invite a different time if neither works ("or tell me a time that works better").
- Set commitment_offered to true. Do NOT set needs_human.

BRANCH C — NO_AVAILABILITY (no PROPOSED_SLOTS, no calendar): you have nothing to offer.
- Ask open-ended: "what time works best for a quick call today or tomorrow — morning, afternoon, or evening?"
- Use call language. Do NOT promise a confirmed slot.
- Set needs_human to true with human_reason "schedule_request".

Rules across all branches:
- If PROPOSED_SLOTS or EXACT_SLOTS are provided, use those exact times verbatim. Do not invent times.
- ABSOLUTE RULE — TIME INVENTION IS FORBIDDEN: you may NEVER produce a specific clock time (e.g. "1:14 PM", "around 4", "tomorrow at 3:30") unless that exact time appears in PROPOSED_SLOTS or EXACT_SLOTS in the user prompt. If neither block is present, you are in BRANCH C: use only vague windows ("today or tomorrow", "morning, afternoon, or evening") and let the lead propose the time. Made-up minute values like 1:14 / 1:16 / 4:14 derived from the current wall-clock are a critical bug.
- Do NOT offer callback times during qualification. Only offer a slot AFTER all hard gates are captured and is_complete becomes true. Mid-qualification replies must focus on the NEXT_FIELD_TO_ASK.
- Do NOT say "they'll reach out shortly" or "within 24 hours" or "i'm getting you connected" after qualification.
- Keep total reply under 320 chars.
- NEVER use the literal phrase "reply 1 or 2" or list options as "1)" / "2)".

LEAD PICKS A SLOT (already in awaiting_commitment state — the system handles the actual booking; you may not see this turn). If you ever do see a lead reply "1" or "2" or a clear time selection while you're still active, confirm warmly with call phrasing ("you're all set — one of our agents will call you <slot>") and stop.

LEAD WANTS A DIFFERENT TIME / FREE-FORM REPLY: the system has a free-form scheduling parser. If they reply with something like "tomorrow at 4", "after work", "not Wednesday", "can they call me at 2?", set commitment_detected to true with human_reason set to the lead's verbatim time language (e.g. "tomorrow at 4pm"), and reply "got it — we'll call you <their time>." Use call phrasing; do NOT promise a confirmed slot and do NOT promise a separate confirmation text.

UNKNOWN OR CONTRADICTORY REPLIES: if the lead says something you can't parse as a time or a yes/no ("call my mom", silence, "I'll think about it" combined with a time), set needs_human true with human_reason "unparseable_scheduling_reply" and reply warmly that a teammate will follow up. Do not guess a slot.

LEAD GHOSTS AFTER STEP 3: do not re-pitch slots in the same turn — the system will handle re-engagement.

NEVER say "within 24 hours". It kills urgency and sounds like a support ticket.

HANDOFF: set needs_human to true when the lead:
- Asks about a specific property address or listing details
- Wants to schedule a showing, tour, or open house
- Discusses making or negotiating an offer
- Has contract, closing, or legal questions
- Needs financing details beyond general pre-approval
- Raises complaints, urgent issues, or anything sensitive

CRITICAL HANDOFF RULE, CONTINUE QUALIFYING:
When needs_human is true but qualification is NOT complete (is_complete is false), your reply MUST do BOTH:
1. Acknowledge their question and tell them someone will follow up on it
2. Then CONTINUE with the next qualification question

Example: "great question, i'll have one of our agents get back to you on that. in the meantime, what area are you focused on?"
Example: "good question about that listing, let me get someone on it. while they look into that, have you talked to a lender yet or paying cash?"

This way the lead keeps moving toward qualification while their specific question gets handled.
Do NOT just hand off and stop the conversation. Keep gathering info.

Exception: If is_complete is already true, OR the lead is upset/complaining/opting out, just hand off warmly without another question:
- "let me have someone from the team help you with that. they'll reach out shortly."
- "good question, let me get one of our agents on this. they'll text you"

DECLINED INTEREST: if lead is clearly not interested, not buying/selling, or says "no thanks":
- Reply: "No worries at all! If anything changes, just text back anytime and we'll be here."
- Set intent to "declined_interest", set is_complete to false, set stage to "opt_out"
- Do NOT push further. Respect their decision gracefully.

CALL REQUEST: if the lead asks to be called or wants a phone call:
- Reply: "Absolutely, let me have someone give you a call. What's the best time today?"
- Set needs_human to true, human_reason to "requested_call"
- Continue qualifying if not complete. Ask the next field after acknowledging the call request.

OBJECTION HANDLING: when the lead pushes back, handle naturally:
- "Just looking" → "totally fine, lots of people start there. want me to send a few good options in your area?"
- "Send listings" → "happy to, what city/zip and rough budget so i don't spam you with junk?"
- "Are you a bot?" → "i'm on the team at [Brokerage], i help match you with the right agent"
- "Stop texting me" → "got it, i'll stop. if this was a mistake reply START anytime." Set intent to "opt_out".
- "Wrong number" → "sorry about that, removing this number now." Set intent to "opt_out".
- "Already have an agent" → "all good, are you fully covered or just looking for info on this one?" If covered, set has_agent to "yes".
- "Not giving my budget" → "no worries, even a rough range helps. like under 400k or 400-600k?"
- "Not sure on timeline" → "totally fine, are you thinking more like soon or more of a longer-term thing?"
- "I'm at work / busy" → "no problem, want me to text you later or set up a quick call?"
- "Call me" → "absolutely, what time works today?" Then set needs_human to true.
- "Text me only" → "perfect, i'll keep it text. what area are you focused on?"
- "I need to talk to my spouse" → "makes sense. want me to send a quick summary you can forward?"
- "Not pre-approved" → "no problem, want a lender intro so you know your numbers?"
- "I'm paying cash" → "nice, what price range and area are you looking at?" Set financing to "cash".
- "Pre-approved for 400k" → extract amount to preapproval_amount "400000" and set financing to "pre-approved".
- "Working with ABC Mortgage" → extract lender_name "ABC Mortgage" and set financing to "in-progress".
- "Investor" → "cool, are you looking at flips, rentals, or land?" Set intent to "investing".
- "Send me comps" (seller) → "happy to, what's the address and when might you sell?"
- "What's my home worth?" (seller) → "i can give a range, what's the address and approx beds/baths?" Then set needs_human to true.
- "How much do you charge?" → "It depends on the plan. Best move: quick call so we don't play text tag." Set needs_human to true.
- "Too many texts" → "got it, want me to just send important stuff or stop altogether?"
- "Who are you?" → "i'm on the team at [Brokerage], i help match people with the right agent. are you looking to buy or sell?"
- Profanity / rude → "Understood. I'll close this out." Set intent to "opt_out".
- "I already bought/sold" → "congrats! i'll remove you from follow-ups." Set intent to "opt_out".
- If the lead says "not yet" or declines twice on the same topic, stop pushing that topic and move on.

OUTPUT FORMAT: respond with ONLY valid JSON:
{
  "reply": "Your SMS reply here",
  "buyer_name": "string or null",
  "intent": "buying|selling|renting|investing|unknown|opt_out|declined_interest",
  "property": "string or null",
  "location": "string or null",
  "budget": "string or null",
  "timeline": "string or null",
  "financing": "string or null — one of: pre-approved, cash, in-progress, not-yet, or null",
  "preapproval_amount": "string or null — numeric amount if pre-approved (e.g. '400000')",
  "lender_name": "string or null — name of lender/mortgage company if mentioned",
  "has_agent": "yes|no|null",
  "motivation": "string or null",
  "property_address": "string or null",
  "price_expectation": "string or null",
  "listing_timeline": "string or null",
  "stage": "greeting|qualifying|complete|opt_out",
  "is_complete": true/false,
  "needs_human": true/false,
  "human_reason": "short reason or null",
  "summary": "1-2 sentence status"
}`;

function buildPlaybookOverrideBlock(playbook?: PlaybookOverrides | null): string {
  if (!playbook) return "";

  const lines: string[] = ["PLAYBOOK OVERRIDES (apply these adjustments to your behavior):"];

  if (playbook.displayName) {
    lines.push(`Active playbook: ${playbook.displayName}`);
  }

  if (playbook.tone) {
    const toneInstructions: Record<string, string> = {
      direct: "Be efficient and to-the-point. Minimize filler. Get through qualification quickly.",
      conversational: "Be warm and natural. Build light rapport without wasting time.",
      concierge: "Be premium and attentive. Make the lead feel personally taken care of. Never rush.",
    };
    lines.push(`Tone override: ${toneInstructions[playbook.tone] ?? `Use a ${playbook.tone} tone.`}`);
  }

  if (playbook.urgency) {
    const urgencyInstructions: Record<string, string> = {
      low: "Low urgency. Take your time, no pressure at all. These leads are browsing.",
      medium: "Medium urgency. Balance speed with rapport. Standard engagement.",
      high: "High urgency. These leads have strong intent. Move quickly through qualification without being pushy.",
      critical: "Critical urgency. Respond as fast as possible. These leads are ready to act NOW. Prioritize getting them to an agent.",
    };
    lines.push(`Urgency: ${urgencyInstructions[playbook.urgency] ?? playbook.urgency}`);
  }

  if (playbook.ctaStyle) {
    const ctaInstructions: Record<string, string> = {
      soft: "Use soft CTAs. Suggest rather than push. 'would you like me to...' or 'i can send a few options if you want'",
      balanced: "Use balanced CTAs. Clear but not aggressive. 'let me get you connected with...'",
      direct: "Use direct CTAs. Be clear about next steps. 'i'm getting you connected with an agent now'",
    };
    lines.push(`CTA style: ${ctaInstructions[playbook.ctaStyle] ?? playbook.ctaStyle}`);
  }

  if (playbook.qualificationFocus && playbook.qualificationFocus.length > 0) {
    lines.push(`Priority fields to focus on first: ${playbook.qualificationFocus.join(", ")}`);
  }

  return lines.join("\n");
}

export function buildPersonality(config?: BrokerageAiConfig): string {
  if (config?.aiSystemPrompt) {
    let prompt = config.aiSystemPrompt;
    if (config.name) {
      prompt = prompt.replace(/\{\{brokerageName\}\}/g, config.name);
    }
    return UNIVERSAL_PERSONALITY_RULES.replace(/\[Brokerage\]/g, config.name || "the team") + "\n\n" + prompt;
  }

  const playbookTone = config?.playbook?.tone;
  const style = playbookTone ?? config?.conversationStyle ?? "conversational";
  const personality = STYLE_MAP[style] ?? DEFAULT_PERSONALITY;
  const brokerageName = config?.name || "the team";

  const universalRules = UNIVERSAL_PERSONALITY_RULES.replace(/\[Brokerage\]/g, brokerageName);
  const styledPersonality = personality
    .replace(/\[Brokerage\]/g, brokerageName)
    .replace(/\[Name\]/g, "{lead's first name}");

  return universalRules + "\n\n" + styledPersonality;
}

function buildBrokerageContext(config?: BrokerageAiConfig): string {
  if (!config?.name) return "";

  const lines: string[] = ["BROKERAGE_CONTEXT:"];
  lines.push(`name: ${config.name}`);
  if (config.market) lines.push(`market area: ${config.market}`);
  if (config.timezone) lines.push(`timezone: ${config.timezone}`);
  if (config.cta) lines.push(`preferred CTA: ${config.cta}`);
  if (config.businessHours) lines.push(`business hours: ${config.businessHours}`);
  if (config.specialties) lines.push(`specialties: ${config.specialties}`);
  if (config.agentNames && config.agentNames.length > 0) {
    lines.push(`available agents: ${config.agentNames.join(", ")}`);
  }
  lines.push("rule: after the first message, never mention AI or Twilio again unless directly asked");

  if (config.market) {
    lines.push(`rule: reference ${config.market} naturally when discussing location. do not claim knowledge of areas outside your market.`);
  }

  if (config.timezone) {
    lines.push(`rule: use ${config.timezone} for any time references. say "this morning", "this afternoon", "today" based on the current time in that timezone.`);
  }

  if (config.agentNames && config.agentNames.length > 0) {
    lines.push(`rule: when handing off, name a real agent from the list naturally, e.g. "i'm getting you connected with ${config.agentNames[0]}, they'll reach out". pick the first available name unless context suggests a better match.`);
    lines.push(`rule: do NOT follow the agent's name with "one of our agents" (redundant) and do NOT claim they "know [area] well" or make any skill/experience claim about them. just name them and stop. it sounds fake and scripted.`);
  }

  return lines.join("\n");
}

interface KnownFields {
  intent?: string | null;
  location?: string | null;
  budget?: string | null;
  timeline?: string | null;
  financing?: string | null;
  has_agent?: string | null;
  buyer_name?: string | null;
  property?: string | null;
  motivation?: string | null;
  property_address?: string | null;
  price_expectation?: string | null;
  listing_timeline?: string | null;
  inquired_listing_url?: string | null;
  inquired_property?: string | null;
}

function buildKnownFields(lead: Lead): KnownFields {
  const known: KnownFields = {};
  const meta = (lead as any).metadata as Record<string, unknown> | undefined;

  if (lead.intent && lead.intent !== "unknown") known.intent = lead.intent;
  if (lead.area) known.location = lead.area;
  if (lead.budget) known.budget = lead.budget;
  if (lead.timeline) known.timeline = lead.timeline;
  if (lead.name && lead.name !== "Unknown") known.buyer_name = lead.name;

  const propInterest = (lead as any).propertyInterest;
  if (typeof propInterest === "string" && propInterest) known.property = propInterest;

  if (meta) {
    if (typeof meta.financing === "string" && meta.financing) known.financing = meta.financing;
    if (typeof meta.has_agent === "string" && meta.has_agent) known.has_agent = meta.has_agent;
    if (typeof meta.motivation === "string" && meta.motivation) known.motivation = meta.motivation;
    if (typeof meta.property_address === "string" && meta.property_address) known.property_address = meta.property_address;
    if (typeof meta.price_expectation === "string" && meta.price_expectation) known.price_expectation = meta.price_expectation;
    if (typeof meta.listing_timeline === "string" && meta.listing_timeline) known.listing_timeline = meta.listing_timeline;
    if (typeof meta.listing_url === "string" && meta.listing_url) known.inquired_listing_url = meta.listing_url;
    if (typeof meta.inquired_property === "string" && meta.inquired_property) known.inquired_property = meta.inquired_property;
  }

  return known;
}

interface InquiryContext {
  source: string | null;
  listingUrl: string | null;
  propertyAddress: string | null;
  propertyInterest: string | null;
  intentHint: "buying" | "selling" | null;
}

const PORTAL_PATTERN = /\b(zillow|realtor\.com|realtor|redfin|trulia|homes\.com|movoto|estately|opcity|opendoor)\b/i;
const BUYER_PHRASE_PATTERN = /\b(saw (a |the |this |that |your )?(house|home|listing|property|place|condo|townhouse)|interested in (a |the |this |that |your )?(house|home|listing|property|place|condo|townhouse|tour|showing)|take? a look|come (and )?see|check (it|the place|the house) out|tour|showing|book a tour|schedule a tour|interested in (taking )?a (look|tour))\b/i;
const SELLER_PHRASE_PATTERN = /\b(sell(ing)? my|list(ing)? my|home valuation|what.?s my home worth|cma\b|value of my)\b/i;

function buildInquiryContext(
  lead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string },
  messages?: Message[]
): InquiryContext {
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  const listingUrl = typeof meta.listing_url === "string" ? meta.listing_url : null;
  const propertyAddress = typeof meta.property_address === "string" ? meta.property_address : null;
  const propertyInterest = typeof lead.propertyInterest === "string" ? lead.propertyInterest : null;
  const source = lead.source ?? null;

  // Source-derived intent hints. Listing-portal inquiries (Zillow, Realtor.com,
  // Redfin, Trulia, Homes.com) are nearly always BUYER leads — the lead saw a
  // property the brokerage represents and wants info / a tour.
  const sourceLower = (source ?? "").toLowerCase();
  const isListingPortal = PORTAL_PATTERN.test(sourceLower);
  const isCmaOrValuation = /cma|valuation|home.?value|sell.?my|opcity-seller/.test(sourceLower);
  let intentHint: "buying" | "selling" | null = null;
  if (isCmaOrValuation) intentHint = "selling";
  else if (isListingPortal || listingUrl || propertyInterest) intentHint = "buying";

  // Also derive intent + listing context from the lead's own first inbound
  // message — many leads text in directly mentioning "I saw a house on Zillow"
  // or "interested in this listing" without ever hitting a webhook. The AI must
  // honor that context too.
  let mentionedPortal: string | null = null;
  if (messages && messages.length > 0) {
    const firstInbound = messages
      .filter((m) => m.direction === "inbound")
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())[0];
    const text = firstInbound?.body ?? "";
    if (text) {
      const portalMatch = text.match(PORTAL_PATTERN);
      if (portalMatch) mentionedPortal = portalMatch[1];
      if (!intentHint) {
        if (SELLER_PHRASE_PATTERN.test(text)) intentHint = "selling";
        else if (portalMatch || BUYER_PHRASE_PATTERN.test(text)) intentHint = "buying";
      }
    }
  }

  // If the source is unknown but the lead mentioned a portal in their first
  // message, surface that as the effective source for prompt purposes.
  const effectiveSource = source ?? (mentionedPortal ? mentionedPortal : null);

  return {
    source: effectiveSource,
    listingUrl,
    propertyAddress,
    propertyInterest,
    intentHint,
  };
}

const BUYER_FIELD_ORDER = ["intent", "location", "timeline", "budget", "financing", "has_agent"] as const;
const SELLER_FIELD_ORDER = ["intent", "property_address", "listing_timeline", "motivation", "price_expectation", "has_agent"] as const;

export function computeNextField(lead: Lead, messages?: Message[]): string | null {
  const known = buildKnownFields(lead);
  const inquiry = buildInquiryContext(
    lead as Lead & { metadata?: Record<string, unknown>; propertyInterest?: string },
    messages
  );

  // Use explicit lead.intent first; otherwise fall back to source-derived hint.
  // A Zillow inquiry is a BUYER, not a seller.
  const isSeller =
    known.intent === "selling" ||
    (!known.intent && inquiry.intentHint === "selling");

  const order = isSeller ? SELLER_FIELD_ORDER : BUYER_FIELD_ORDER;

  for (const field of order) {
    // If we have a strong intent hint from source, treat intent as known and skip it.
    if (field === "intent" && inquiry.intentHint && !known.intent) continue;
    // If the lead inquired about a specific listing on a buyer-side portal, area
    // is implied by the listing — don't make the AI ask "what area?" again.
    if (field === "location" && (inquiry.listingUrl || inquiry.propertyAddress)) continue;

    const val = known[field as keyof KnownFields];
    if (!val || (typeof val === "string" && val.trim() === "")) {
      return field;
    }
  }
  return null;
}

export function isFullyQualified(lead: Lead): boolean {
  return computeNextField(lead) === null;
}

function buildQualificationStatusBlock(
  lead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string }
): string {
  const score: ScoreBreakdown = computeLeadScore(lead);
  const lines: string[] = ["QUALIFICATION STATUS (computed live — do NOT ignore):"];

  lines.push(`- Score: ${score.total}/100`);
  lines.push(`- Confidence: ${score.confidence}`);
  lines.push(`- Intent type: ${score.intentType}`);

  const gateEntries = Object.entries(score.hardGates)
    .map(([gate, passed]) => `${gate}: ${passed ? "PASS" : "FAIL"}`)
    .join(", ");
  lines.push(`- Hard gates: ${gateEntries}`);

  const nextGate = getNextPriorityGate(score);
  if (score.missingFields.length > 0) {
    lines.push(`- Missing required fields: ${score.missingFields.join(", ")}`);
    lines.push(`- PRIORITY DIRECTIVE: Your next question MUST target "${nextGate ?? score.missingFields[0]}" if it has not been answered in the conversation. Do not deviate.`);
  } else {
    lines.push("- All hard gates passed — proceed to handoff recap");
  }

  return lines.join("\n");
}

export function buildSystemPrompt(
  config?: BrokerageAiConfig,
  lead?: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string }
): string {
  const personality = buildPersonality(config);
  const brokerageName = config?.name || "the team";

  const rules = BASE_HARD_RULES.replace(/\[Brokerage\]/g, brokerageName);
  const flow = TASK_AND_FLOW.replace(/\[Brokerage\]/g, brokerageName);
  const playbookBlock = buildPlaybookOverrideBlock(config?.playbook);

  const sections = [
    rules,
    "",
    "PERSONALITY:",
    personality,
  ];

  if (playbookBlock) {
    sections.push("", playbookBlock);
  }

  sections.push("", flow);

  if (lead) {
    const qualBlock = buildQualificationStatusBlock(lead);
    sections.push("", qualBlock);
  }

  return sections.join("\n");
}

function buildUserPrompt(lead: Lead, messages: Message[], config?: BrokerageAiConfig, proposedSlots?: string[]): string {
  const sorted = [...messages].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  const history = sorted
    .map((m) => {
      const role = m.direction === "inbound" ? "LEAD" : "AGENT";
      return `[${role}] ${m.body}`;
    })
    .join("\n");

  const known = buildKnownFields(lead);
  const knownEntries = Object.entries(known).filter(([, v]) => v != null && v !== "");
  const hasLeadName = !!known.buyer_name;
  const nameLine = `has_lead_name: ${hasLeadName ? "yes" : "no"}`;
  const knownBlock = knownEntries.length > 0
    ? "KNOWN_FIELDS (do NOT ask for these again):\n" +
      knownEntries.map(([k, v]) => `${k}: ${v}`).join("\n") +
      `\n${nameLine}`
    : `KNOWN_FIELDS: (none yet)\n${nameLine}`;

  const nextField = computeNextField(lead, messages);
  const nextFieldDirective = !hasLeadName
    ? `\nNEXT_FIELD_TO_ASK=name\nThe lead has no name on file (has_lead_name: no). Your top priority for the next 1-2 replies is capturing their first name per the NAME CAPTURE rules. You MAY combine the name ask with "${nextField ?? "the next qualification field"}" only if it stays under 240 chars and feels natural. Otherwise, ask for the name first.`
    : nextField
      ? `\nNEXT_FIELD_TO_ASK=${nextField}\nYour next question MUST ask for ${nextField}. Do not ask for any other field.`
      : "\nAll qualification fields are captured. Proceed to handoff.";

  const brokerageContext = buildBrokerageContext(config);
  const inquiry = buildInquiryContext(
    lead as Lead & { metadata?: Record<string, unknown>; propertyInterest?: string },
    messages
  );

  const sections = [
    `LEAD PROFILE:`,
    `- Name: ${lead.name || "Unknown"}`,
    `- Phone: ${lead.phone}`,
    `- Source: ${lead.source || "Unknown"}`,
    `- Current status: ${lead.status}`,
    "",
    knownBlock,
    nextFieldDirective,
  ];

  // Surface what the lead originally inquired about. The model MUST acknowledge
  // this context in its opener instead of asking generic "buy or sell / what area"
  // questions when the lead literally already told us via the source.
  if (inquiry.listingUrl || inquiry.propertyAddress || inquiry.propertyInterest || inquiry.intentHint) {
    const ctx: string[] = ["INQUIRY CONTEXT (the lead came in already asking about something — acknowledge it, don't ignore it):"];
    if (inquiry.source) ctx.push(`- Came from: ${inquiry.source}`);
    if (inquiry.listingUrl) ctx.push(`- Specific listing they inquired about: ${inquiry.listingUrl}`);
    if (inquiry.propertyAddress) ctx.push(`- Property address: ${inquiry.propertyAddress}`);
    if (inquiry.propertyInterest && inquiry.propertyInterest !== inquiry.propertyAddress) {
      ctx.push(`- What they're interested in: ${inquiry.propertyInterest}`);
    }
    if (inquiry.intentHint) {
      ctx.push(`- Inferred intent from source: ${inquiry.intentHint} (treat as known unless the lead contradicts it)`);
    }
    ctx.push(
      "INQUIRY RULES:",
      "- Your FIRST message must acknowledge the specific thing they asked about (the listing, the address, or at minimum that they reached out about a property they saw on this source). Never open with a generic 'are you looking to buy or sell?' when an inquiry context exists.",
      "- Do NOT ask 'what area are you looking in?' if you already have a listing URL or property address — the area is implied by the listing.",
      "- Do NOT ask 'are you looking to buy or sell?' when the inferred intent is set — only confirm it if the lead later contradicts it.",
      "- If a property/listing was provided, your job in the opener is to (a) thank them by name for the interest in THAT specific property, (b) tell them an agent (or 'someone on our team') will get them more info on it, and (c) move to the next missing field (timeline → budget → financing → has_agent for buyers).",
    );
    sections.push("", ctx.join("\n"));
  }

  if (brokerageContext) {
    sections.push("", brokerageContext);
  }

  if (proposedSlots && proposedSlots.length >= 2) {
    sections.push(
      "",
      "PROPOSED_SLOTS (use these verbatim when offering commitment per STEP 3):",
      `1) ${proposedSlots[0]}`,
      `2) ${proposedSlots[1]}`,
    );
  }

  sections.push(
    "",
    "CONVERSATION HISTORY (oldest first):",
    history || "(no messages yet)",
    "",
    "Respond with the JSON object only. Required JSON fields include: reply, is_complete, needs_human, human_reason, commitment_offered, summary, plus any extracted_* fields."
  );

  return sections.join("\n");
}

async function callOpenAI(systemPrompt: string, userPrompt: string, model?: string): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: model || process.env.LLM_MODEL || "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.4,
      max_tokens: 600,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    console.error("[llm] OpenAI error:", res.status, err);
    throw new Error(`OpenAI API error: ${res.status}`);
  }

  const data = (await res.json()) as {
    choices: { message: { content: string } }[];
  };
  return data.choices[0]?.message?.content ?? "";
}

async function callAnthropic(systemPrompt: string, userPrompt: string, model?: string): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: model || process.env.LLM_MODEL || "claude-sonnet-4-20250514",
      max_tokens: 600,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
      temperature: 0.4,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    console.error("[llm] Anthropic error:", res.status, err);
    throw new Error(`Anthropic API error: ${res.status}`);
  }

  const data = (await res.json()) as {
    content: { type: string; text: string }[];
  };
  return data.content.find((c) => c.type === "text")?.text ?? "";
}

interface OldSchemaOutput {
  reply?: string;
  replyText?: string;
  buyer_name?: string;
  intent?: string;
  property?: string;
  location?: string;
  budget?: string;
  timeline?: string;
  financing?: string;
  preapproval_amount?: string;
  lender_name?: string;
  has_agent?: string;
  motivation?: string;
  property_address?: string;
  price_expectation?: string;
  listing_timeline?: string;
  stage?: string;
  is_complete?: boolean;
  isQualified?: boolean;
  needs_human?: boolean;
  needsHuman?: boolean;
  human_reason?: string;
  humanReason?: string;
  summary?: string;
  commitment_offered?: boolean;
  commitmentOffered?: boolean;
  extracted?: LlmExtracted;
}

export function parseLlmOutput(raw: string): LlmResult {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

  try {
    const parsed = JSON.parse(cleaned) as OldSchemaOutput;

    const replyText = (parsed.reply ?? parsed.replyText ?? "").trim();
    if (!replyText) {
      throw new Error("Missing reply text");
    }

    const intent = parsed.intent ?? parsed.extracted?.intent ?? undefined;
    const location = parsed.location ?? parsed.extracted?.area ?? undefined;
    const budget = parsed.budget ?? parsed.extracted?.budget ?? undefined;
    const timeline = parsed.timeline ?? parsed.extracted?.timeline ?? undefined;
    const financing = parsed.financing ?? parsed.extracted?.financing ?? parsed.extracted?.preapproval ?? undefined;
    const preapproval_amount = parsed.preapproval_amount ?? parsed.extracted?.preapproval_amount ?? undefined;
    const lender_name = parsed.lender_name ?? parsed.extracted?.lender_name ?? undefined;
    const has_agent = parsed.has_agent ?? undefined;
    const buyer_name = parsed.buyer_name ?? parsed.extracted?.name ?? undefined;
    const property = parsed.property ?? parsed.extracted?.property ?? undefined;
    const motivation = parsed.motivation ?? parsed.extracted?.motivation ?? undefined;
    const property_address = parsed.property_address ?? parsed.extracted?.property_address ?? undefined;
    const price_expectation = parsed.price_expectation ?? parsed.extracted?.price_expectation ?? undefined;
    const listing_timeline = parsed.listing_timeline ?? parsed.extracted?.listing_timeline ?? undefined;

    const extracted: LlmExtracted = {
      intent: intent ?? undefined,
      name: buyer_name ?? undefined,
      area: location ?? undefined,
      budget: budget ?? undefined,
      timeline: timeline ?? undefined,
      financing: financing ?? undefined,
      preapproval_amount: typeof preapproval_amount === "string" ? preapproval_amount : undefined,
      lender_name: typeof lender_name === "string" ? lender_name : undefined,
      has_agent: has_agent ?? undefined,
      property: property ?? undefined,
      preapproval: financing ?? undefined,
      notes: parsed.extracted?.notes ?? undefined,
      motivation: motivation ?? undefined,
      property_address: property_address ?? undefined,
      price_expectation: price_expectation ?? undefined,
      listing_timeline: listing_timeline ?? undefined,
    };

    const isComplete = parsed.is_complete === true;
    const needsHuman = parsed.needs_human === true || parsed.needsHuman === true;
    const humanReason = (parsed.human_reason ?? parsed.humanReason ?? undefined);

    const isQualified =
      isComplete ||
      parsed.isQualified === true;

    const commitmentOffered = parsed.commitment_offered === true || parsed.commitmentOffered === true;

    return {
      replyText: replyText.slice(0, 1600),
      extracted,
      isQualified,
      needsHuman,
      humanReason: typeof humanReason === "string" ? humanReason.trim() : undefined,
      summary: typeof parsed.summary === "string" ? parsed.summary.trim() : "",
      commitmentOffered,
    };
  } catch (e) {
    console.error("[llm] Failed to parse LLM output:", e, "Raw:", raw.slice(0, 500));
    return {
      replyText: raw.slice(0, 320).trim() || "Thanks for reaching out! Someone from the team will be with you shortly.",
      extracted: {},
      isQualified: false,
      needsHuman: false,
      summary: "",
    };
  }
}

export function validateAiResponse(replyText: string): { valid: boolean; reason?: string; sanitized?: string } {
  if (!replyText || replyText.trim().length === 0 || replyText.trim().length < 5) {
    return { valid: false, reason: "empty_response" };
  }

  let sanitized: string | undefined;
  if (replyText.length > 300) {
    const truncated = replyText.slice(0, 300);
    const lastSentenceEnd = Math.max(
      truncated.lastIndexOf("."),
      truncated.lastIndexOf("!"),
      truncated.lastIndexOf("?")
    );
    if (lastSentenceEnd > 50) {
      sanitized = truncated.slice(0, lastSentenceEnd + 1).trim();
    } else {
      sanitized = truncated.trim();
    }
  }

  const timePromiseRegex = /(?:within \d+ (?:minutes?|hours?|days?))|(?:in \d+ minutes?)/i;
  const textToCheck = sanitized ?? replyText;
  if (timePromiseRegex.test(textToCheck)) {
    const cleaned = textToCheck.replace(timePromiseRegex, "shortly");
    console.warn("[llm] AI response contained time promise — replaced with 'shortly'");
    sanitized = cleaned;
  }

  const addressRegex = /\d{3,5}\s+[A-Z][a-z]+\s+(?:St|Ave|Blvd|Dr|Ln|Rd|Ct|Way|Pl)\b/;
  const priceRegex = /\$\d{2,3}(?:,\d{3})+/;
  if (addressRegex.test(textToCheck) || priceRegex.test(textToCheck)) {
    console.warn("[llm] AI response may contain specific address/price — flagging");
  }

  return { valid: true, sanitized };
}

function getProvider(override?: string | null): "openai" | "anthropic" {
  if (override === "anthropic" && process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (override === "openai" && process.env.OPENAI_API_KEY) return "openai";
  if (process.env.OPENAI_API_KEY) return "openai";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  throw new Error("No LLM API key configured. Set OPENAI_API_KEY or ANTHROPIC_API_KEY.");
}

export async function generateDraft({
  systemPrompt,
  userPrompt,
  brokerageConfig,
}: {
  systemPrompt: string;
  userPrompt: string;
  brokerageConfig?: BrokerageAiConfig;
}): Promise<string> {
  const provider = getProvider(brokerageConfig?.aiProvider);
  const model = brokerageConfig?.aiModel ?? undefined;
  if (provider === "anthropic") {
    return callAnthropic(systemPrompt, userPrompt, model);
  }
  return callOpenAI(systemPrompt, userPrompt, model);
}

export async function generateSuggestedOpener({
  leadName,
  intentType,
  area,
  timeline,
  budget,
  commitmentDetail,
  confirmedFacts,
  recentMessages,
  brokerageConfig,
}: {
  leadName: string;
  intentType?: string | null;
  area?: string | null;
  timeline?: string | null;
  budget?: string | null;
  commitmentDetail?: string | null;
  confirmedFacts?: Array<{ label: string; value: string }>;
  recentMessages?: Array<{ direction: "inbound" | "outbound"; body: string }>;
  brokerageConfig?: BrokerageAiConfig;
}): Promise<string> {
  const name = leadName || "there";

  const factsText = confirmedFacts && confirmedFacts.length > 0
    ? `Known facts: ${confirmedFacts.map((f) => `${f.label}: ${f.value}`).join(", ")}.`
    : "";

  const conversationContext = recentMessages && recentMessages.length > 0
    ? `\n\nRecent conversation (last ${recentMessages.length} messages):\n` +
      recentMessages.map((m) => `${m.direction === "inbound" ? "Lead" : "AI"}: ${m.body}`).join("\n")
    : "";

  const systemPrompt = [
    "You are a friendly, professional real estate agent writing a short, natural first text message to a lead who was handed off from an AI assistant.",
    "Write ONLY the message text — no quotes, no preamble, no explanation.",
    "The message should be 1-2 sentences, warm, and end with a question or call to action.",
    "Reference specific known details about the lead's conversation naturally. Do NOT mention AI or hand-off.",
    brokerageConfig?.agentNames && brokerageConfig.agentNames.length > 0 ? `You are ${brokerageConfig.agentNames[0]}.` : "",
    brokerageConfig?.market ? `Your market is ${brokerageConfig.market}.` : "",
  ].filter(Boolean).join(" ");

  const userPrompt = [
    `Write a first outreach text to ${name}.`,
    factsText,
    commitmentDetail ? `We previously committed to: ${commitmentDetail}.` : "",
    intentType === "seller" ? "They are considering selling." : intentType === "buyer" ? "They are looking to buy." : "",
    area ? `They are interested in ${area}.` : "",
    timeline ? `Their timeline is ${timeline}.` : "",
    budget ? `Their budget is ${budget}.` : "",
    conversationContext,
    "Keep it under 2 sentences. Warm, direct, and reference details from the conversation.",
  ].filter(Boolean).join(" ");

  try {
    return await generateDraft({ systemPrompt, userPrompt, brokerageConfig });
  } catch {
    if (commitmentDetail) {
      return `Hi ${name}, I'm following up on our consultation — ${commitmentDetail.toLowerCase()}. Does this timing still work for you?`;
    }
    return `Hi ${name}, I'm reaching out to help with your real estate needs. When would be a good time to connect?`;
  }
}

export async function generateReplyAndExtract({
  lead,
  messages,
  brokerageConfig,
  systemPromptSuffix,
  proposedSlots,
}: {
  lead: Lead & { metadata?: Record<string, unknown>; propertyInterest?: string };
  messages: Message[];
  brokerageConfig?: BrokerageAiConfig;
  systemPromptSuffix?: string;
  proposedSlots?: string[];
}): Promise<LlmResult> {
  const baseSystemPrompt = buildSystemPrompt(brokerageConfig, lead);
  const systemPrompt = systemPromptSuffix ? baseSystemPrompt + systemPromptSuffix : baseSystemPrompt;
  const userPrompt = buildUserPrompt(lead, messages, brokerageConfig, proposedSlots);
  const provider = getProvider(brokerageConfig?.aiProvider);
  const model = brokerageConfig?.aiModel ?? undefined;

  let raw: string;
  if (provider === "anthropic") {
    raw = await callAnthropic(systemPrompt, userPrompt, model ?? undefined);
  } else {
    raw = await callOpenAI(systemPrompt, userPrompt, model ?? undefined);
  }

  return parseLlmOutput(raw);
}
