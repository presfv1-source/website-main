/**
 * Homepage marketing copy and mock data.
 * Single source for hero, social proof, features, integrations, testimonials, pricing preview, FAQ.
 */

export const HERO = {
  eyebrow: "Lead operating system for real estate brokerages",
  headline: "The operating system for brokerage online leads",
  subheadline:
    "LeadHandler helps brokerages respond faster across voice and SMS, qualify inbound leads, capture the next step, route serious opportunities correctly, and keep follow-up moving with more visibility and less manual chaos.",
  primaryCta: "Book a Demo",
  primaryCtaHref: "/contact",
  secondaryCta: "See the System",
  secondaryCtaHref: "/#how-it-works",
} as const;

export const SOCIAL_PROOF_STRIP = [
  "Built for real estate brokerages",
  "Speed-to-lead coverage",
  "Voice + text intake",
  "Configurable routing",
] as const;

export const INTEGRATIONS = [
  { name: "Zillow", slug: "zillow" },
  { name: "Realtor.com", slug: "realtor" },
  { name: "Your CRM", slug: "crm" },
  { name: "SMS", slug: "sms" },
] as const;

export const SOCIAL_PROOF_HOME = [
  {
    stat: "Sub-60-second response target vs. hours-long industry averages.",
    description: "Industry research suggests most real estate leads wait hours or longer for a first response. LeadHandler targets sub-60-second first contact — including nights and weekends.",
    source: "Industry avg: WAV Group / Zillow research",
  },
  {
    stat: "Far more leads can receive timely first response than in a manual follow-up model.",
    description: "Most brokerages struggle to follow up with a large share of their online leads in a timely way. LeadHandler helps extend coverage so fewer leads slip through without a response.",
    source: "NAR / BoomTown research",
  },
  {
    stat: "21x higher qualification rate with a 5-minute response.",
    description: "MIT/HBR research shows leads contacted within 5 minutes are 21x more likely to qualify. LeadHandler targets response in seconds, not hours.",
    source: "MIT / Harvard Business Review, 2011",
  },
] as const;

export const FAQ_HOME = [
  {
    q: "Does this replace my agents?",
    a: "No. Your agents handle the relationships — LeadHandler handles the first reply, qualification, and handoff so they can focus on leads that are ready to move.",
  },
  {
    q: "Can we use it per listing?",
    a: "Yes. You can connect lead sources per listing — all inbound leads route through your shared brokerage number.",
  },
  {
    q: "How fast is setup?",
    a: "Onboarding typically takes a short setup call and configuration walkthrough. The timeline depends on your brokerage's lead sources and routing needs.",
  },
  {
    q: "Where is this available?",
    a: "LeadHandler works with brokerages nationwide. Book a demo and we can walk through your specific setup.",
  },
  {
    q: "What does it cost?",
    a: "LeadHandler Pro is $2,000/mo with 5 agent seats included, plus $397/mo for each additional agent. Enterprise pricing is custom. Book a demo for details.",
  },
] as const;

export const FINAL_CTA = {
  headline: "See how LeadHandler would run your brokerage's online lead flow",
  subline: "We'll walk through your current lead sources, your agent structure, and show you how the system handles leads from first contact to agent handoff.",
  buttonLabel: "Book a Demo",
  buttonHref: "/contact",
} as const;
