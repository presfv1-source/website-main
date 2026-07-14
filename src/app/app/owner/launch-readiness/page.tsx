import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { requireAppRouteAccess } from "@/lib/guards";
import { env } from "@/lib/env.mjs";
import { hasStripe, hasTwilio, hasLlm, hasRetell, isA2PReady } from "@/lib/config";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";
import { getPlatformSetting, PLATFORM_SETTING_KEYS } from "@/lib/platform-settings";
import { getCronStaleness } from "@/lib/cron-heartbeat";
import { EXPECTED_PILOT_RELEASE_ID } from "@/lib/pilot-readiness";

export const dynamic = "force-dynamic";

type CheckStatus = "pass" | "warn" | "fail";

interface ReadinessCheck {
  label: string;
  status: CheckStatus;
  detail: string;
}

function present(value: string | undefined | null): boolean {
  return !!value && value.trim().length > 0;
}

function startsWithAny(value: string | undefined | null, prefixes: string[]): boolean {
  if (!value) return false;
  return prefixes.some((prefix) => value.startsWith(prefix));
}

function e164(value: string | undefined | null): boolean {
  return !!value && /^\+[1-9]\d{7,14}$/.test(value);
}

function stripePrice(value: string | undefined | null): boolean {
  return !!value && /^price_[A-Za-z0-9]+$/.test(value);
}

function retellAgent(value: string | undefined | null): boolean {
  return !!value && /^agent_[A-Za-z0-9_-]+$/.test(value);
}

async function readPlatformSetting(key: string): Promise<string | null> {
  try {
    return await getPlatformSetting(key);
  } catch {
    return null;
  }
}

function statusBadge(status: CheckStatus) {
  const map: Record<CheckStatus, string> = {
    pass: "bg-green-100 text-green-800 border-green-200",
    warn: "bg-amber-100 text-amber-800 border-amber-200",
    fail: "bg-red-100 text-red-800 border-red-200",
  };
  const label = status === "pass" ? "Ready" : status === "warn" ? "Review" : "Blocker";
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${map[status]}`}>
      {label}
    </span>
  );
}

export default async function LaunchReadinessPage() {
  const session = await getSession();
  const target = requireAppRouteAccess("/app/owner/launch-readiness", session);
  if (target) redirect(target);

  const checks: ReadinessCheck[] = [];
  const appUrl = env.client.NEXT_PUBLIC_APP_URL ?? "";
  const isProductionUrl = appUrl.startsWith("https://") && !appUrl.includes("localhost") && !appUrl.includes("127.0.0.1");

  let dbReachable = false;
  try {
    await db.execute(sql`SELECT 1`);
    dbReachable = true;
  } catch {
    dbReachable = false;
  }
  checks.push({
    label: "Database",
    status: dbReachable ? "pass" : "fail",
    detail: dbReachable ? "Reachable" : "Unreachable. Production cannot launch without DB access.",
  });

  const clerkSecret = env.server.CLERK_SECRET_KEY;
  const clerkPublishable = env.client.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  const clerkConfigured = present(clerkSecret) && present(clerkPublishable);
  const clerkLooksTest = startsWithAny(clerkSecret, ["sk_test_"]) || startsWithAny(clerkPublishable, ["pk_test_"]);
  checks.push({
    label: "Authentication",
    status: !clerkConfigured ? "fail" : isProductionUrl && clerkLooksTest ? "warn" : "pass",
    detail: !clerkConfigured
      ? "Missing Clerk secret or publishable key."
      : isProductionUrl && clerkLooksTest
        ? "Clerk keys look like test keys on a production URL. Confirm this is intentional before ads."
        : "Clerk keys are present.",
  });

  const stripeSecret = env.server.STRIPE_SECRET_KEY;
  const stripePublic = env.client.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  const stripeWebhookSet = present(env.server.STRIPE_WEBHOOK_SECRET);
  const proPriceSet = stripePrice(env.server.STRIPE_PRICE_ID_PRO);
  const addOnPriceSet = stripePrice(env.server.STRIPE_PRICE_ID_ADDITIONAL_AGENT);
  const stripeLooksTest = startsWithAny(stripeSecret, ["sk_test_"]) || startsWithAny(stripePublic, ["pk_test_"]);
  checks.push({
    label: "Billing",
    status:
      hasStripe && stripeWebhookSet && proPriceSet && addOnPriceSet && present(stripePublic)
        ? isProductionUrl && stripeLooksTest
          ? "warn"
          : "pass"
        : "fail",
    detail:
      hasStripe && stripeWebhookSet && proPriceSet && addOnPriceSet && present(stripePublic)
        ? isProductionUrl && stripeLooksTest
          ? "Stripe is configured but keys look like test mode on production."
          : "Stripe secret, publishable key, webhook secret, base price, and add-on seat price are present."
        : "Missing Stripe secret, publishable key, webhook secret, Pro price, or additional-agent price.",
  });

  const senderDetail = present(env.server.TWILIO_MESSAGING_SERVICE_SID)
    ? "Messaging Service sender configured."
    : e164(env.server.TWILIO_FROM_NUMBER)
      ? "Direct sender number configured."
      : "No valid sender configured.";
  checks.push({
    label: "Messaging Sender",
    status: hasTwilio ? "pass" : "fail",
    detail: hasTwilio
      ? `Twilio credentials present. ${senderDetail}`
      : "Missing Twilio SID/auth token or a valid sender.",
  });

  checks.push({
    label: "Messaging Approval",
    status: isA2PReady ? "pass" : "fail",
    detail: isA2PReady
      ? "A2P_READY=true. Code will allow production outbound SMS after lead-level gates pass."
      : "A2P_READY is not true. Production outbound SMS should remain blocked.",
  });

  const retellAgentConfigured = retellAgent(env.server.RETELL_AGENT_ID);
  checks.push({
    label: "Voice",
    status: hasRetell && retellAgentConfigured ? "pass" : "warn",
    detail: hasRetell && retellAgentConfigured
      ? "Retell API key and agent ID are configured."
      : "Retell is not fully configured. Do not sell or advertise voice until live-smoked.",
  });

  checks.push({
    label: "AI Provider",
    status: hasLlm ? "pass" : "fail",
    detail: hasLlm ? "At least one LLM provider key is present." : "No OpenAI or Anthropic key configured.",
  });

  checks.push({
    label: "Internal LLM API",
    status: present(env.server.LLM_API_KEY) ? "pass" : "warn",
    detail: present(env.server.LLM_API_KEY)
      ? "LLM_API_KEY is set for /api/llm/reply."
      : "LLM_API_KEY is missing. The internal LLM API fails closed in production, but external callers cannot use it.",
  });

  const googleClientId =
    process.env.GOOGLE_CLIENT_ID ?? await readPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_CLIENT_ID);
  const googleClientSecret =
    process.env.GOOGLE_CLIENT_SECRET ?? await readPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_CLIENT_SECRET);
  const googleRedirect =
    process.env.GOOGLE_CALENDAR_REDIRECT_URI ?? await readPlatformSetting(PLATFORM_SETTING_KEYS.GOOGLE_REDIRECT_URI);
  const googleConfigured = present(googleClientId) && present(googleClientSecret) && present(googleRedirect);
  checks.push({
    label: "Google Calendar",
    status: googleConfigured ? "pass" : "warn",
    detail: googleConfigured
      ? "Calendar OAuth credentials are present."
      : "Calendar OAuth is not fully configured. Commitment scheduling may need manual follow-up.",
  });

  const fubOAuth = present(env.server.FUB_CLIENT_ID) && present(env.server.FUB_CLIENT_SECRET) && present(env.server.FUB_REDIRECT_URI);
  checks.push({
    label: "Follow Up Boss",
    status: fubOAuth ? "pass" : "warn",
    detail: fubOAuth
      ? "FUB OAuth credentials are present."
      : "FUB OAuth is incomplete. Native CRM onboarding is not ready for scale.",
  });

  const cronSet = present(env.server.CRON_SECRET);
  checks.push({
    label: "Scheduler authentication",
    status: cronSet && env.server.CRON_SECRET.length >= 32 ? "pass" : "fail",
    detail: cronSet && env.server.CRON_SECRET.length >= 32
      ? "CRON_SECRET is configured with at least 32 characters."
      : "CRON_SECRET is missing or too short for production.",
  });

  try {
    const jobHealth = await getCronStaleness();
    const unhealthy = jobHealth.filter((job) => job.stale || job.lastOk !== true);
    checks.push({
      label: "Production job heartbeats",
      status: unhealthy.length === 0 ? "pass" : "fail",
      detail: unhealthy.length === 0
        ? `${jobHealth.length} required jobs are reporting successfully.`
        : `Missing or stale: ${unhealthy.map((job) => job.name).join(", ")}.`,
    });
  } catch {
    checks.push({
      label: "Production job heartbeats",
      status: "fail",
      detail: "Runtime evidence is unavailable. Verify the production database and scheduler.",
    });
  }

  const runningRelease = process.env.LEADHANDLER_RELEASE_ID ?? null;
  checks.push({
    label: "Published pilot release",
    status: runningRelease === EXPECTED_PILOT_RELEASE_ID ? "pass" : "fail",
    detail: runningRelease === EXPECTED_PILOT_RELEASE_ID
      ? `Running verified marker ${EXPECTED_PILOT_RELEASE_ID}.`
      : `Expected ${EXPECTED_PILOT_RELEASE_ID}; running marker is ${runningRelease ?? "missing"}. Resolve hosting billing and republish the verified commit.`,
  });

  const encKeyValid = /^[0-9a-fA-F]{64}$/.test(env.server.INTEGRATION_ENCRYPTION_KEY ?? "");
  checks.push({
    label: "Credential Encryption",
    status: encKeyValid ? "pass" : "fail",
    detail: encKeyValid ? "Integration encryption key is a valid 32-byte hex key." : "Missing or invalid integration encryption key.",
  });

  const sessionSecretValid = present(env.server.SESSION_SECRET) && env.server.SESSION_SECRET.length >= 32;
  checks.push({
    label: "Session Secret",
    status: sessionSecretValid ? "pass" : "fail",
    detail: sessionSecretValid ? "SESSION_SECRET is configured." : "SESSION_SECRET is missing or too short.",
  });

  checks.push({
    label: "Public URL",
    status: isProductionUrl ? "pass" : "fail",
    detail: isProductionUrl
      ? `Production URL configured: ${appUrl}`
      : `NEXT_PUBLIC_APP_URL is not a production HTTPS URL: ${appUrl || "missing"}`,
  });

  checks.push({
    label: "Demo/Test Controls",
    status:
      env.server.DEMO_MODE_DEFAULT || env.server.TWILIO_SKIP_PURCHASE === "true"
        ? "fail"
        : present(env.server.DEV_ADMIN_EMAIL)
          ? "warn"
          : "pass",
    detail:
      env.server.DEMO_MODE_DEFAULT
        ? "DEMO_MODE_DEFAULT is true. Disable before production traffic."
        : env.server.TWILIO_SKIP_PURCHASE === "true"
          ? "TWILIO_SKIP_PURCHASE is true. Disable before production traffic."
          : present(env.server.DEV_ADMIN_EMAIL)
            ? "DEV_ADMIN_EMAIL is set. Keep only if owner bootstrap is still intentionally needed."
            : "Demo defaults and Twilio purchase bypass are disabled.",
  });

  let failedSends = -1;
  try {
    const res = await db.execute(
      sql`SELECT COUNT(*)::int AS c FROM notification_logs WHERE status = 'failed' AND sent_at > NOW() - INTERVAL '24 hours'`,
    );
    const row = (res as unknown as { rows: { c: number }[] }).rows?.[0];
    failedSends = row?.c ?? 0;
  } catch {
    failedSends = -1;
  }
  checks.push({
    label: "Notification Deliveries",
    status: failedSends < 0 ? "warn" : failedSends === 0 ? "pass" : failedSends < 5 ? "warn" : "fail",
    detail:
      failedSends < 0
        ? "Could not query notification logs."
        : `${failedSends} failed send${failedSends === 1 ? "" : "s"} in the last 24 hours.`,
  });

  checks.push({
    label: "Live Smoke Status",
    status: "warn",
    detail: "This page verifies code/config shape only. Real Retell, Twilio, Stripe, Clerk, FUB, and cron smoke tests are still required before paid ads.",
  });

  const failCount = checks.filter((c) => c.status === "fail").length;
  const warnCount = checks.filter((c) => c.status === "warn").length;
  const overall: CheckStatus = failCount > 0 ? "fail" : warnCount > 0 ? "warn" : "pass";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Platform release diagnostics</h1>
        <p className="mt-1 text-sm text-slate-600">
          Super-admin only. Checks the running platform and release evidence without exposing secret values. Brokerage pilot decisions live in each brokerage Trust Center.
        </p>
      </div>

      <div
        className={`rounded-lg border px-4 py-3 text-sm font-medium ${
          overall === "pass"
            ? "border-green-200 bg-green-50 text-green-900"
            : overall === "warn"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-red-200 bg-red-50 text-red-900"
        }`}
      >
        {overall === "pass"
          ? "Platform diagnostics pass. Brokerage-specific live evidence is still required."
          : overall === "warn"
            ? `${warnCount} item${warnCount === 1 ? "" : "s"} need review before scale.`
            : `${failCount} blocker${failCount === 1 ? "" : "s"} must be fixed before launch traffic.`}
      </div>

      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {checks.map((check) => (
          <div key={check.label} className="flex items-start justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900">{check.label}</div>
              <div className="mt-0.5 text-xs text-slate-600">{check.detail}</div>
            </div>
            <div className="shrink-0">{statusBadge(check.status)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
