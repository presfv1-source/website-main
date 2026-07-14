/**
 * Rescue playbooks — templated re-engagement strategies a broker can pick
 * when launching a bulk campaign.
 *
 * Each playbook adds a contextual instruction to the LLM system prompt so
 * the AI knows the angle (soft check-in vs price drop vs market update).
 */

export type PlaybookId = "checkin_30" | "price_drop_60" | "market_update_90";

export interface Playbook {
  id: PlaybookId;
  label: string;
  description: string;
  bestFor: string;
  promptHint: string;
  fallback: (firstName: string) => string;
}

export const PLAYBOOKS: Record<PlaybookId, Playbook> = {
  checkin_30: {
    id: "checkin_30",
    label: "30-day soft check-in",
    description: "Friendly, low-pressure nudge to leads who went quiet ~30 days ago.",
    bestFor: "7–30 day stale leads",
    promptHint:
      "Strategy: 30-day soft check-in. Keep it warm, casual, one short sentence + one open question. Do NOT mention 'reaching out again' or anything that sounds automated. Reference any context you have about their search.",
    fallback: (firstName: string) =>
      firstName
        ? `Hey ${firstName} — quick check-in. Are you still keeping an eye on the market?`
        : "Hey — quick check-in. Are you still keeping an eye on the market?",
  },
  price_drop_60: {
    id: "price_drop_60",
    label: "60-day price-drop angle",
    description: "Surfaces price-drop / new-inventory hook for medium-stale leads.",
    bestFor: "30–60 day stale leads",
    promptHint:
      "Strategy: 60-day price-drop angle. Lead with a piece of value about pricing or inventory in their area. Reference their budget if known. End with a low-friction question (yes/no or short answer). Avoid sounding like a mass blast.",
    fallback: (firstName: string) =>
      firstName
        ? `Hi ${firstName} — a few new listings just hit your range. Want me to send a couple over?`
        : "Hi — a few new listings just hit the range you were looking at. Want me to send a couple over?",
  },
  market_update_90: {
    id: "market_update_90",
    label: "90-day market update",
    description: "Re-opens conversation with a market shift / data hook for long-stale leads.",
    bestFor: "60+ day stale leads",
    promptHint:
      "Strategy: 90-day market update. Lead with a one-line market shift insight (rates, inventory, days-on-market). Then ask if they're still thinking about moving — give them an easy out so it doesn't feel pushy. Reference their area if known.",
    fallback: (firstName: string) =>
      firstName
        ? `Hi ${firstName} — the market's shifted a bit since we last talked. Are your plans still on the table, or is timing different now?`
        : "Hi — the market's shifted a bit since we last talked. Are your plans still on the table, or is timing different now?",
  },
};

export const PLAYBOOK_LIST: Playbook[] = [
  PLAYBOOKS.checkin_30,
  PLAYBOOKS.price_drop_60,
  PLAYBOOKS.market_update_90,
];

export function getPlaybook(id: string | null | undefined): Playbook | null {
  if (!id) return null;
  return (PLAYBOOKS as Record<string, Playbook>)[id] ?? null;
}

/**
 * Suggest a playbook based on how stale the lead is.
 */
export function suggestPlaybook(daysStale: number): PlaybookId {
  if (daysStale >= 60) return "market_update_90";
  if (daysStale >= 30) return "price_drop_60";
  return "checkin_30";
}
