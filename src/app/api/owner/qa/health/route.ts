import { NextResponse } from "next/server";
import { and, gte, inArray, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { messages, smsQueue } from "@/lib/db/schema";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { getCronStaleness } from "@/lib/cron-heartbeat";
import { getInboundJobBacklog } from "@/lib/inbound/jobs";
import { PRODUCTION_CRON_JOBS } from "@/lib/cron-manifest";

function has(v: string | undefined | null): boolean {
  return !!v && v.trim().length > 0;
}

interface HealthCheck {
  key: string;
  label: string;
  ok: boolean;
  note: string;
  action?: string | null;
}

export async function GET() {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const checks: HealthCheck[] = [
    {
      key: "twilio",
      label: "Twilio (SMS)",
      ok: has(process.env.TWILIO_ACCOUNT_SID) && has(process.env.TWILIO_AUTH_TOKEN),
      note: has(process.env.TWILIO_ACCOUNT_SID)
        ? "Credentials present. Real SMS delivery requires A2P 10DLC approval."
        : "TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN missing.",
    },
    {
      key: "stripe",
      label: "Stripe (billing)",
      ok: has(process.env.STRIPE_SECRET_KEY),
      note: has(process.env.STRIPE_SECRET_KEY) ? "Configured." : "STRIPE_SECRET_KEY missing.",
    },
    {
      key: "retell",
      label: "Retell (voice AI)",
      ok: has(process.env.RETELL_API_KEY) && has(process.env.RETELL_AGENT_ID),
      note:
        has(process.env.RETELL_API_KEY) && has(process.env.RETELL_AGENT_ID)
          ? "Configured."
          : "RETELL_API_KEY / RETELL_AGENT_ID missing.",
    },
    {
      key: "resend",
      label: "Resend (email)",
      ok: has(process.env.RESEND_API_KEY),
      note: has(process.env.RESEND_API_KEY) ? "Configured." : "RESEND_API_KEY missing.",
    },
    {
      key: "google_calendar",
      label: "Google Calendar",
      ok:
        has(process.env.GOOGLE_CLIENT_ID) &&
        has(process.env.GOOGLE_CLIENT_SECRET) &&
        has(process.env.GOOGLE_CALENDAR_REDIRECT_URI),
      note:
        has(process.env.GOOGLE_CLIENT_ID) &&
        has(process.env.GOOGLE_CLIENT_SECRET) &&
        has(process.env.GOOGLE_CALENDAR_REDIRECT_URI)
          ? "OAuth credentials present."
          : "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_CALENDAR_REDIRECT_URI missing.",
    },
    {
      key: "clerk",
      label: "Clerk (auth)",
      ok: has(process.env.CLERK_SECRET_KEY),
      note: has(process.env.CLERK_SECRET_KEY) ? "Configured." : "CLERK_SECRET_KEY missing.",
    },
    {
      key: "openai",
      label: "OpenAI (LLM)",
      ok: has(process.env.OPENAI_API_KEY),
      note: has(process.env.OPENAI_API_KEY) ? "Configured." : "OPENAI_API_KEY missing.",
    },
    {
      key: "database",
      label: "Postgres (database)",
      ok: has(process.env.DATABASE_URL),
      note: has(process.env.DATABASE_URL) ? "Connected." : "DATABASE_URL missing.",
    },
  ];

  // Runtime pipeline signals (zero-miss layer). Env presence says "could run";
  // these say "is actually running". Each degrades gracefully if the tables
  // are missing (pre-migration deploy) so the health page never 500s.
  try {
    const backlog = await getInboundJobBacklog();
    checks.push({
      key: "inbound_jobs",
      label: "Inbound processing queue",
      ok: backlog.dead === 0 && backlog.failed < 3,
      note:
        backlog.dead > 0
          ? `${backlog.dead} inbound message(s) permanently failed — retry from inbound health.`
          : backlog.failed > 0
            ? `${backlog.failed} failed inbound job(s) awaiting automatic retry.`
            : `Healthy — ${backlog.pending} pending, ${backlog.processing} processing.`,
    });
  } catch {
    checks.push({ key: "inbound_jobs", label: "Inbound processing queue", ok: false, note: "inbound_jobs table unavailable — run db:migrate." });
  }

  try {
    const staleness = await getCronStaleness();
    const stale = staleness.filter((j) => j.stale);
    const neverRan = staleness.filter((j) => j.lastRunAt === null);
    const firstStaleRecovery = stale.length > 0
      ? PRODUCTION_CRON_JOBS.find((job) => job.name === stale[0].name)?.recovery
      : null;
    checks.push({
      key: "cron_freshness",
      label: "Background jobs",
      ok: stale.length === 0,
      action: stale.length > 0
        ? firstStaleRecovery ?? "Verify the production scheduler, then rerun the affected job."
        : null,
      note:
        stale.length > 0
          ? `Stale: ${stale.map((j) => j.name).join(", ")} — check the scheduler.`
          : neverRan.length > 0
            ? `No stale jobs. Never ran yet: ${neverRan.map((j) => j.name).join(", ")}.`
            : "All scheduled jobs reporting on time.",
    });
  } catch {
    checks.push({ key: "cron_freshness", label: "Scheduled jobs (cron freshness)", ok: false, note: "cron_runs table unavailable — run db:migrate." });
  }

  try {
    const [queueDepth] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(smsQueue)
      .where(inArray(smsQueue.status, ["pending", "retry"]));
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [failedDeliveries] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(messages)
      .where(
        and(
          eq(messages.direction, "outbound"),
          inArray(messages.deliveryStatus, ["failed", "undelivered"]),
          gte(messages.createdAt, oneDayAgo),
        ),
      );
    const depth = queueDepth?.count ?? 0;
    const failures = failedDeliveries?.count ?? 0;
    checks.push({
      key: "outbound_delivery",
      label: "Outbound delivery (24h)",
      ok: depth < 10 && failures < 5,
      note: `${depth} in retry queue · ${failures} carrier failure(s) in the last 24h.`,
    });
  } catch {
    checks.push({ key: "outbound_delivery", label: "Outbound delivery (24h)", ok: false, note: "Delivery stats unavailable." });
  }

  const summary = {
    total: checks.length,
    healthy: checks.filter((c) => c.ok).length,
  };

  return NextResponse.json({ success: true, data: { checks, summary } });
}
