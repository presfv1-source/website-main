import type { LlmExtracted } from "@/lib/llm";

/**
 * Extract only facts that the lead stated explicitly in the latest message.
 * These are a backstop for model extraction, not a general NLP system. Every
 * pattern is intentionally high-confidence so a price, date, or city is never
 * invented from weak context.
 */
export function extractDeterministicLeadFacts(text: string): LlmExtracted {
  const input = text.trim();
  const facts: LlmExtracted = {};

  if (/\b(?:buy|purchase)\b.*\b(?:sell|list)\b|\b(?:sell|list)\b.*\b(?:buy|purchase)\b/i.test(input)) {
    facts.intent = "both";
  } else if (/\b(?:want|looking|hoping|planning|need)\s+to\s+(?:buy|purchase)\b/i.test(input)) {
    facts.intent = "buying";
  } else if (/\b(?:want|looking|hoping|planning|need)\s+to\s+(?:sell|list)\b/i.test(input)) {
    facts.intent = "selling";
  }

  const nameMatch = input.match(
    /\b(?:my name is|this is)\s+([a-z][a-z' -]{1,60}?)(?=\s+(?:and|but|can|i\b|we\b|looking\b|want\b)|[,.!?]|$)/i,
  );
  if (nameMatch?.[1]) facts.name = titleCase(nameMatch[1]);

  const areaPatterns = [
    /\b(?:want|looking|hoping|planning)\s+to\s+(?:buy|purchase|move|relocate|sell|list)\s+in\s+([a-z][a-z .'-]{1,60}?)(?=\s+(?:for|around|under|over|within|with|and|by|this|next)\b|[,.!?]|$)/i,
    /\b(?:looking|searching|interested)\s+in\s+([a-z][a-z .'-]{1,60}?)(?=\s+(?:for|around|under|over|within|with|and|by|this|next)\b|[,.!?]|$)/i,
    /\b(?:area|location|neighborhood)\s+(?:is|would be|around)\s+([a-z][a-z .'-]{1,60}?)(?=\s+(?:for|around|under|over|within|with|and|by|this|next)\b|[,.!?]|$)/i,
  ];
  for (const pattern of areaPatterns) {
    const match = input.match(pattern);
    if (match?.[1]) {
      facts.area = titleCase(match[1]);
      break;
    }
  }

  const moneyMatch = input.match(/\$\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m|million)?\b/i);
  if (moneyMatch) {
    const base = Number(moneyMatch[1].replace(/,/g, ""));
    const unit = moneyMatch[2]?.toLowerCase();
    const multiplier = unit === "k" ? 1_000 : unit === "m" || unit === "million" ? 1_000_000 : 1;
    if (Number.isFinite(base) && base > 0) facts.budget = String(Math.round(base * multiplier));
  }

  const timelineMatch = input.match(
    /\b(?:within|in|over the next)\s+(?:about\s+)?\d+\s+(?:days?|weeks?|months?|years?)\b|\b(?:this|next)\s+(?:week|month|spring|summer|fall|winter|year)\b/i,
  );
  if (timelineMatch?.[0]) facts.timeline = timelineMatch[0];

  if (/\bpre[ -]?approved\b/i.test(input)) {
    facts.financing = "pre-approved";
    facts.preapproval = "pre-approved";
  } else if (/\b(?:paying\s+)?cash\b/i.test(input)) {
    facts.financing = "cash";
    facts.preapproval = "cash";
  } else if (/\b(?:talked|speaking|working)\s+(?:to|with)\s+(?:a\s+)?lender\b/i.test(input)) {
    facts.financing = "lender contacted";
  }

  const explicitlyUnrepresented =
    /\b(?:not|isn't|aren't)\s+(?:currently\s+)?working\s+with\s+(?:an?\s+)?(?:agent|broker|realtor)\b/i.test(input) ||
    /\b(?:do not|don't|dont)\s+have\s+(?:an?\s+)?(?:agent|broker|realtor)\b/i.test(input) ||
    /\bno\s+(?:agent|broker|realtor)\b(?!\s+calls?\b)/i.test(input) ||
    /\bnot\s+represented\b/i.test(input);
  const explicitlyRepresented =
    /\b(?:already|currently)\s+(?:am\s+|are\s+|is\s+)?(?:working\s+with|represented\s+by)\s+(?:an?\s+)?(?:agent|broker|realtor)\b/i.test(input) ||
    /\b(?:hired|signed\s+with)\s+(?:an?\s+)?(?:agent|broker|realtor)\b/i.test(input) ||
    /\bhave\s+(?:an?\s+)?(?:agent|broker|realtor)\b(?!\s+(?:call|text|contact|reach|give)\b)/i.test(input) ||
    /\bexclusive\s+(?:buyer\s+)?(?:representation\s+)?agreement\b/i.test(input);
  if (explicitlyUnrepresented) facts.has_agent = "no";
  else if (explicitlyRepresented) facts.has_agent = "yes";

  return facts;
}

function titleCase(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}
