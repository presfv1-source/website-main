import { env } from "./env.mjs";

const has = (key: string) => Boolean(key && key.trim() !== "");

export const hasStripe = has(env.server.STRIPE_SECRET_KEY);
export const hasTwilio =
  has(env.server.TWILIO_ACCOUNT_SID) &&
  has(env.server.TWILIO_AUTH_TOKEN) &&
  (has(env.server.TWILIO_FROM_NUMBER) ||
    has(env.server.TWILIO_MESSAGING_SERVICE_SID));
export const hasLlm =
  has(env.server.OPENAI_API_KEY) || has(env.server.ANTHROPIC_API_KEY);
export const hasRetell =
  has(env.server.RETELL_API_KEY) && has(env.server.RETELL_AGENT_ID);

export const demoDefault = env.server.DEMO_MODE_DEFAULT;

/** True when Twilio A2P 10DLC campaign is approved and outbound sending is safe. */
export const isA2PReady = env.server.A2P_READY === "true";

export function getEnvSummary(): {
  hasStripe: boolean;
  hasTwilio: boolean;
  hasLlm: boolean;
  isA2PReady: boolean;
} {
  return {
    hasStripe,
    hasTwilio,
    hasLlm,
    isA2PReady,
  };
}
