import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { brokerages, ownerAuditLog } from "@/lib/db/schema";
import { requireBrokerOwner } from "@/lib/guards";
import { loadPilotReadinessReport } from "@/lib/pilot-readiness";
import { loadTrustCenterReport } from "@/lib/trust-center/signals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function reportFor(brokerageId: string) {
  const trust = await loadTrustCenterReport(brokerageId);
  return loadPilotReadinessReport(brokerageId, trust);
}

export async function GET() {
  const session = await getSession();
  const deny = requireBrokerOwner(session);
  if (deny) return deny;
  if (!session?.brokerageId) {
    return NextResponse.json({ success: false, error: "Brokerage access required" }, { status: 400 });
  }

  const report = await reportFor(session.brokerageId);
  return NextResponse.json({ success: true, data: report });
}

export async function POST(request: Request) {
  const session = await getSession();
  const deny = requireBrokerOwner(session);
  if (deny) return deny;
  if (!session?.brokerageId || !session.userId) {
    return NextResponse.json({ success: false, error: "Brokerage access required" }, { status: 400 });
  }

  const body = await request.json().catch(() => null) as {
    action?: "pause" | "resume";
    confirm?: string;
  } | null;
  if (body?.action !== "pause" && body?.action !== "resume") {
    return NextResponse.json({ success: false, error: "Unsupported pilot action" }, { status: 400 });
  }
  const requiredConfirm = body.action === "pause" ? "PAUSE_MONITORED_PILOT" : "RESUME_MONITORED_PILOT";
  if (body.confirm !== requiredConfirm) {
    return NextResponse.json({ success: false, error: "Confirmation is required" }, { status: 400 });
  }

  if (body.action === "resume") {
    const current = await reportFor(session.brokerageId);
    if (!current.resumeAllowed) {
      return NextResponse.json(
        {
          success: false,
          error: "The pilot cannot resume until every required evidence gate is complete.",
          data: current,
        },
        { status: 409 },
      );
    }
  }

  const paused = body.action === "pause";
  await db.transaction(async (tx) => {
    await tx
      .update(brokerages)
      .set({
        messagingPaused: paused,
        routingPaused: paused,
        ...(paused ? {} : { launchedAt: new Date() }),
        updatedAt: new Date(),
      })
      .where(eq(brokerages.id, session.brokerageId!));
    await tx.insert(ownerAuditLog).values({
      actorUserId: session.userId,
      brokerageId: session.brokerageId,
      action: paused ? "pilot.paused" : "pilot.resumed",
      metadata: {
        recordsPreserved: true,
        optOutsPreserved: true,
        controlledByRole: session.effectiveRole ?? session.role,
      },
    });
  });

  const report = await reportFor(session.brokerageId);
  return NextResponse.json({ success: true, data: report });
}
