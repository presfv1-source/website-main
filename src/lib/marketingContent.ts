export const MARKETING_POSITIONING = {
  headline: "The lead operating system for real estate brokerages",
  subheadline:
    "LeadHandler helps brokerages handle online leads faster across voice and SMS, structure qualification, route serious opportunities, support follow-up, and improve visibility into what is actually happening after a lead comes in.",
  valueProps: [
    "Fast first response across voice and SMS",
    "Structured qualification and next-step capture",
    "Configurable routing and escalation workflows",
    "Better brokerage visibility into lead flow and responsiveness",
  ],
} as const;

export const HOW_IT_WORKS_STEPS = [
  {
    title: "Lead comes in",
    body: "From Zillow, a yard sign, a listing ad, your website, or most major lead sources — the moment a prospect reaches out through a connected workflow, LeadHandler begins the first-response and qualification process.",
  },
  {
    title: "AI answers",
    body: "Voice or text — the lead gets a fast first response through a conversational workflow instead of waiting on manual follow-up.",
  },
  {
    title: "Qualifies and scores",
    body: "LeadHandler collects name, intent, timeline, budget, and pre-approval status. Lead readiness is structured based on the information collected — no agent time required for intake.",
  },
  {
    title: "Captures the next step",
    body: "LeadHandler helps move qualified leads toward a concrete next step — a consultation, callback, or scheduled conversation with one of your agents depending on the brokerage workflow.",
  },
  {
    title: "Routes to the right agent",
    body: "Qualified leads are routed based on configured rules — by area, round-robin, or broker-only pond. The agent gets a summary, transcript, and clear next action.",
  },
  {
    title: "Follows up automatically",
    body: "If an agent doesn't respond, LeadHandler can escalate. If a lead goes quiet, re-engagement workflows can help reduce dropped handoffs.",
  },
  {
    title: "Broker sees the pipeline",
    body: "Broker dashboard showing lead flow, conversation activity, agent responsiveness, and operational bottlenecks. ROI by source helps identify what's working.",
  },
] as const;

export interface FeatureCard {
  id: string;
  title: string;
  bullets: [string, string];
}

export const FEATURES: FeatureCard[] = [
  {
    id: "instant-voice",
    title: "Instant voice answer",
    bullets: [
      "Configured voice workflows help respond to inbound calls immediately",
      "Natural conversation that collects intent, timeline, and contact info",
    ],
  },
  {
    id: "instant-sms",
    title: "Instant SMS engagement",
    bullets: [
      "Text leads get a fast, conversational first response",
      "Two-way conversation designed to feel natural, not scripted",
    ],
  },
  {
    id: "ai-qualification",
    title: "AI qualification",
    bullets: [
      "Structures intake around intent, timeline, budget, financing, and readiness",
      "Readiness profiling so agents get cleaner handoffs",
    ],
  },
  {
    id: "next-step-capture",
    title: "Next-step capture",
    bullets: [
      "Helps secure a concrete next step — consultation, callback, or scheduled agent conversation",
      "Can support scheduling workflows when calendar integration is configured",
    ],
  },
  {
    id: "smart-routing",
    title: "Smart routing and escalation",
    bullets: [
      "Route by rules, round-robin, or broker-only pond mode",
      "Configurable escalation when an agent doesn't respond in time",
    ],
  },
  {
    id: "owner-visibility",
    title: "Owner visibility and accountability",
    bullets: [
      "Broker dashboard showing lead flow, handoffs, and team responsiveness",
      "ROI by source helps identify where opportunities are coming from",
    ],
  },
];

export const COMING_SOON_FEATURES = [
  {
    id: "ai-intake",
    title: "AI intake",
    body: "Automated qualification questions in the conversation flow.",
  },
] as const;

export const SEAT_PRICING = {
  baseFee: 2000,
  includedSeats: 5,
  perAdditionalSeatFee: 397,
  annualDiscountMonths: 2,
} as const;

export function calculateMonthlyPrice(agentCount: number): number {
  const additionalSeats = Math.max(0, agentCount - SEAT_PRICING.includedSeats);
  return SEAT_PRICING.baseFee + additionalSeats * SEAT_PRICING.perAdditionalSeatFee;
}

export function calculateAnnualPrice(agentCount: number): number {
  const monthly = calculateMonthlyPrice(agentCount);
  return monthly * (12 - SEAT_PRICING.annualDiscountMonths);
}

export function formatPriceBreakdown(agentCount: number): string {
  const additional = Math.max(0, agentCount - SEAT_PRICING.includedSeats);
  const total = calculateMonthlyPrice(agentCount);
  if (additional === 0) {
    return `$${total.toLocaleString()}/mo (${SEAT_PRICING.includedSeats} agents included)`;
  }
  return `$${SEAT_PRICING.baseFee.toLocaleString()} base for ${SEAT_PRICING.includedSeats} agents + $${SEAT_PRICING.perAdditionalSeatFee} × ${additional} additional = $${total.toLocaleString()}/mo`;
}

export interface PricingPlan {
  id: string;
  name: string;
  price: number | null;
  period: string;
  description: string;
  features: string[];
  cta: string;
  href: string;
  primary?: boolean;
  badge?: string;
  footnote?: string;
  priceIdEnvKey?: string;
}

export const PRICING_PLANS: PricingPlan[] = [
  {
    id: "pro",
    name: "LeadHandler Pro",
    badge: "Base includes 5 agents",
    price: 2000,
    period: "/mo",
    description:
      "Full AI qualification, voice + SMS, next-step capture and scheduling workflows when configured, smart routing, dashboard, and priority support. Includes 5 agent seats.",
    features: [
      "Fast AI lead response (voice + text) with after-hours coverage",
      "Structured qualification: intent, timeline, budget, readiness",
      "Next-step capture — helps secure a committed next step",
      "Smart routing: round-robin, rules-based, or broker-only pond mode",
      "Broker dashboard with lead flow and team responsiveness metrics",
      "Follow-up sequences, escalation rules, and re-engagement workflows",
      "AI lead readiness profiling + source performance tracking",
      "5 agent seats included · $397/mo per additional agent",
      "Priority support · Pay annually and get 2 months free",
    ],
    cta: "Book a Demo",
    href: "/contact",
    primary: true,
    priceIdEnvKey: "NEXT_PUBLIC_STRIPE_PRICE_ID_PRO",
  },
  {
    id: "enterprise",
    name: "Enterprise",
    price: null,
    period: "Custom",
    description: "For large brokerages that need unlimited scale, custom routing logic, and dedicated support.",
    features: [
      "Everything in Pro",
      "Unlimited agents",
      "Multiple phone numbers",
      "Custom routing rules",
      "Dedicated account manager",
      "Custom integrations",
    ],
    cta: "Contact Sales",
    href: "/contact",
    primary: false,
  },
];

export const PRICING_COMPARISON = [
  { feature: "AI lead response (< 60s target)", pro: "✓", enterprise: "✓" },
  { feature: "Full qualification + next-step capture", pro: "✓", enterprise: "✓" },
  { feature: "Voice AI calls", pro: "✓", enterprise: "✓" },
  { feature: "SMS qualification", pro: "✓", enterprise: "✓" },
  { feature: "Next-step capture and scheduling", pro: "✓", enterprise: "✓" },
  { feature: "Smart routing (all modes)", pro: "✓", enterprise: "Custom rules" },
  { feature: "Follow-up sequences", pro: "✓", enterprise: "✓" },
  { feature: "Re-engagement workflows", pro: "✓", enterprise: "✓" },
  { feature: "AI lead readiness profiling", pro: "✓", enterprise: "✓" },
  { feature: "Source performance tracking", pro: "By source", enterprise: "Full + export" },
  { feature: "Owner dashboard", pro: "✓", enterprise: "✓" },
  { feature: "Agent seats", pro: "5 included + $397/ea", enterprise: "Unlimited" },
  { feature: "Phone numbers", pro: "1 included", enterprise: "Multiple" },
  { feature: "Support", pro: "Priority", enterprise: "Dedicated" },
] as const;

export const BILLING_PLANS: PricingPlan[] = [...PRICING_PLANS];

export interface ProofCard {
  stat: string;
  description: string;
  source: string;
  accent: "blue" | "green" | "purple";
}

export const SOCIAL_PROOF: ProofCard[] = [
  {
    stat: "Sub-60-second response target vs. hours-long industry averages.",
    description: "Industry research suggests most real estate leads wait hours or longer for a first response. LeadHandler targets sub-60-second first contact — including nights and weekends.",
    source: "Industry avg: WAV Group / Zillow research",
    accent: "blue",
  },
  {
    stat: "Far more leads can receive timely first response than in a manual follow-up model.",
    description: "Most brokerages struggle to follow up with a large share of their online leads in a timely way. LeadHandler helps extend coverage so fewer leads slip through without a response.",
    source: "NAR / BoomTown research",
    accent: "green",
  },
  {
    stat: "21x higher qualification rate with a 5-minute response.",
    description: "MIT/HBR research shows leads contacted within 5 minutes are 21x more likely to qualify. LeadHandler targets response in seconds, not hours.",
    source: "MIT / Harvard Business Review, 2011",
    accent: "purple",
  },
];
