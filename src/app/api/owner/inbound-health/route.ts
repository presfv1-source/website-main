import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { inboundJobs } from "@/lib/db/schema";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { getInboundJobBacklog, INBOUND_JOB_CHANNELS, runInboundJob } from "@/lib/inbound/jobs";

export const dynamic = "force-dynamic";

/**
 * Owner-internal inbound-health surface (zero-miss layer).
 * GET  — backlog counts + the last 50 failed/dead jobs with payload preview.
 * POST — { jobId } resets a failed/dead job to pending and runs it now.
 * Super-admin only; raw provider fields are fine here (never broker-facing).
 */
export async function GET() {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const backlog = await getInboundJobBacklog();
  const rows = await db
    .select()
    .from(inboundJobs)
    .where(
      and(
        inArray(inboundJobs.channel, INBOUND_JOB_CHANNELS),
        inArray(inboundJobs.status, ["failed", "dead", "processing"]),
      ),
    )
    .orderBy(desc(inboundJobs.createdAt))
    .limit(50);

  const jobs = rows.map((j) => {
    const p = (j.payload ?? {}) as Record<string, unknown>;
    return {
      id: j.id,
      channel: j.channel,
      status: j.status,
      attempts: j.attempts,
      lastError: j.lastError,
      nextAttemptAt: j.nextAttemptAt,
      createdAt: j.createdAt,
      brokerageId: j.brokerageId,
      leadId: j.leadId,
      preview: {
        from: typeof p.From === "string" ? p.From : null,
        to: typeof p.To === "string" ? p.To : null,
        body: typeof p.Body === "string" ? p.Body.slice(0, 120) : null,
      },
    };
  });

  return NextResponse.json({ success: true, data: { backlog, jobs } });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const body = (await req.json().catch(() => ({}))) as { jobId?: string };
  if (!body.jobId) {
    return NextResponse.json({ success: false, error: "jobId required" }, { status: 400 });
  }

  const reset = await db
    .update(inboundJobs)
    .set({ status: "pending", attempts: 0, nextAttemptAt: null, lastError: null })
    .where(
      and(
        inArray(inboundJobs.channel, INBOUND_JOB_CHANNELS),
        inArray(inboundJobs.status, ["failed", "dead"]),
        eq(inboundJobs.id, body.jobId),
      ),
    )
    .returning({ id: inboundJobs.id });
  if (reset.length === 0) {
    return NextResponse.json({ success: false, error: "Job not found or not retryable" }, { status: 404 });
  }

  const outcome = await runInboundJob(body.jobId);
  return NextResponse.json({ success: true, data: { outcome } });
}
