export const LAUNCH_MODE = process.env.NEXT_PUBLIC_LAUNCH_MODE === "true";

export const FORBIDDEN_BROKER_TERMS = [
  "Twilio",
  "OpenAI",
  "Anthropic",
  "Firebase",
  "Neon",
  "Drizzle",
  "GPT-4",
  "Claude",
  "gpt-4o",
] as const;

export function isLaunchMode(): boolean {
  return LAUNCH_MODE;
}
