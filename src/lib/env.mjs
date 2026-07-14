import { z } from "zod";

const serverSchema = z.object({
  /** Clerk secret — required in production at runtime; optional here so build never throws */
  CLERK_SECRET_KEY: z.string().default(""),
  STRIPE_SECRET_KEY: z.string().default(""),
  STRIPE_WEBHOOK_SECRET: z.string().default(""),
  STRIPE_PRICE_ID_ESSENTIALS: z.string().default(""),
  STRIPE_PRICE_ID_PRO: z.string().default(""),
  STRIPE_PRICE_ID_ADDITIONAL_AGENT: z.string().default(""),
  TWILIO_ACCOUNT_SID: z.string().default(""),
  TWILIO_AUTH_TOKEN: z.string().default(""),
  TWILIO_FROM_NUMBER: z.string().default(""),
  TWILIO_MESSAGING_SERVICE_SID: z.string().default(""),
  DEMO_FROM_NUMBER: z.string().default(""),
  DEMO_DAILY_CAP: z.string().default("200"),
  /** Company-owned voice/demo line (e.g. the 409 number). Plays the branded
   * greeting at /api/voice/demo and is never treated as a brokerage number. */
  DEMO_VOICE_NUMBER: z.string().default(""),
  /** Optional comma-separated list of extra company-owned numbers that must
   * never create/attach leads under a real brokerage. */
  COMPANY_NUMBERS: z.string().default(""),
  /** OpenAI API key for AI qualification. Takes priority over Anthropic. */
  OPENAI_API_KEY: z.string().default(""),
  /** Anthropic API key for AI qualification. Used if OPENAI_API_KEY is empty. */
  ANTHROPIC_API_KEY: z.string().default(""),
  /** LLM model override. Defaults to gpt-4o-mini (OpenAI) or claude-sonnet-4-20250514 (Anthropic). */
  LLM_MODEL: z.string().default(""),
  /** Optional secret for POST /api/llm/reply. If set, require X-API-Key or Authorization: Bearer. */
  LLM_API_KEY: z.string().default(""),
  DEMO_MODE_DEFAULT: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  /** Required: HMAC/session signing secret. Must be a real, high-entropy value (>=32 chars). No default. */
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 chars"),
  /** Required: Postgres connection string. */
  DATABASE_URL: z.string().url(),
  /** Required: Bearer secret for /api/cron/* endpoints. */
  CRON_SECRET: z.string().min(16, "CRON_SECRET must be at least 16 chars"),
  /** Required: 32-byte hex (64 chars) AES key for integration credential encryption. */
  INTEGRATION_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "INTEGRATION_ENCRYPTION_KEY must be 64 hex chars (32 bytes)"),
  /** Broker email allowed for dev/direct login (no real auth yet) */
  DEV_ADMIN_EMAIL: z.string().default(""),
  /** Comma-separated emails that must NEVER be platform super_admin, even if
   *  they match DEV_ADMIN_EMAIL or carry stale platform_role metadata.
   *  Durable kill-switch for accidentally-elevated accounts. */
  PLATFORM_ADMIN_DENYLIST: z.string().default(""),
  /** Set to "true" when Twilio A2P 10DLC campaign is approved. Default false. */
  A2P_READY: z.string().default("false"),
  /** Set to "true" in dev to skip actual Twilio number purchases */
  TWILIO_SKIP_PURCHASE: z.string().default("false"),
  /** Retell AI API key for natural voice AI calls */
  RETELL_API_KEY: z.string().default(""),
  /** Retell Agent ID (agent_xxxxxxxxxxxx) */
  RETELL_AGENT_ID: z.string().default(""),
  /** Retell Custom LLM Agent ID — use this agent for custom-LLM mode (points WS to /api/retell-llm) */
  RETELL_CUSTOM_LLM_AGENT_ID: z.string().default(""),
  /** Follow Up Boss OAuth client ID (separate from embedded app secret). */
  FUB_CLIENT_ID: z.string().default(""),
  /** Follow Up Boss OAuth client secret. */
  FUB_CLIENT_SECRET: z.string().default(""),
  /** Follow Up Boss OAuth redirect URI. */
  FUB_REDIRECT_URI: z.string().default(""),
  /**
   * Follow Up Boss embedded app secret key. Issued per embedded app
   * (FUB → My Apps → Edit → Secret Key) and used to verify the HS256
   * JWT context FUB signs and sends when loading the embedded iframe.
   */
  FUB_EMBEDDED_APP_SECRET: z.string().default(""),
  /** Resend inbound webhook signing secret (Svix/Standard Webhooks whsec_ value). */
  RESEND_INBOUND_SIGNING_SECRET: z.string().default(""),
});

const clientSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.preprocess(
    (v) => {
      if (v && v !== "") return v;
      const domains = process.env.REPLIT_DOMAINS || process.env.REPLIT_DEV_DOMAIN;
      if (domains) {
        const primary = domains.split(",")[0].trim();
        if (primary) return `https://${primary}`;
      }
      return "http://localhost:5000";
    },
    z.string().url().default("http://localhost:5000")
  ),
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.string().default(""),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z.string().default(""),
});

function parseEnv() {
  const server = serverSchema.safeParse({
    CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    STRIPE_PRICE_ID_ESSENTIALS: process.env.STRIPE_PRICE_ID_ESSENTIALS,
    STRIPE_PRICE_ID_PRO: process.env.STRIPE_PRICE_ID_PRO,
    STRIPE_PRICE_ID_ADDITIONAL_AGENT: process.env.STRIPE_PRICE_ID_ADDITIONAL_AGENT,
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_FROM_NUMBER: process.env.TWILIO_FROM_NUMBER,
    TWILIO_MESSAGING_SERVICE_SID: process.env.TWILIO_MESSAGING_SERVICE_SID,
    DEMO_FROM_NUMBER: process.env.DEMO_FROM_NUMBER ?? "",
    DEMO_DAILY_CAP: process.env.DEMO_DAILY_CAP ?? "200",
    DEMO_VOICE_NUMBER: process.env.DEMO_VOICE_NUMBER ?? "",
    COMPANY_NUMBERS: process.env.COMPANY_NUMBERS ?? "",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    LLM_MODEL: process.env.LLM_MODEL,
    LLM_API_KEY: process.env.LLM_API_KEY ?? "",
    DEMO_MODE_DEFAULT: process.env.DEMO_MODE_DEFAULT ?? "false",
    SESSION_SECRET: process.env.SESSION_SECRET,
    DATABASE_URL: process.env.DATABASE_URL,
    CRON_SECRET: process.env.CRON_SECRET,
    INTEGRATION_ENCRYPTION_KEY: process.env.INTEGRATION_ENCRYPTION_KEY,
    DEV_ADMIN_EMAIL: process.env.DEV_ADMIN_EMAIL,
    PLATFORM_ADMIN_DENYLIST: process.env.PLATFORM_ADMIN_DENYLIST ?? "",
    A2P_READY: process.env.A2P_READY ?? "false",
    TWILIO_SKIP_PURCHASE: process.env.TWILIO_SKIP_PURCHASE ?? "false",
    RETELL_API_KEY: process.env.RETELL_API_KEY ?? "",
    RETELL_AGENT_ID: process.env.RETELL_AGENT_ID ?? "",
    RETELL_CUSTOM_LLM_AGENT_ID: process.env.RETELL_CUSTOM_LLM_AGENT_ID ?? "",
    FUB_CLIENT_ID: process.env.FUB_CLIENT_ID ?? "",
    FUB_CLIENT_SECRET: process.env.FUB_CLIENT_SECRET ?? "",
    FUB_REDIRECT_URI: process.env.FUB_REDIRECT_URI ?? "",
    FUB_EMBEDDED_APP_SECRET: process.env.FUB_EMBEDDED_APP_SECRET ?? "",
    RESEND_INBOUND_SIGNING_SECRET: process.env.RESEND_INBOUND_SIGNING_SECRET ?? "",
  });

  const client = clientSchema.safeParse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
  });

  if (!server.success) {
    throw new Error(`Server env validation failed: ${server.error.message}`);
  }
  if (!client.success) {
    throw new Error(`Client env validation failed: ${client.error.message}`);
  }

  return { server: server.data, client: client.data };
}

export const env = parseEnv();
