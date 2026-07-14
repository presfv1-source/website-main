import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth";
import { requireAuth, requireAgentLeadAccess } from "@/lib/guards";
import { db } from "@/lib/db";
import { leads } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getLeadById } from "@/lib/db/queries";
import { recordLeadEvent } from "@/lib/events/lead-events";

export const dynamic = "force-dynamic";

/**
 * Manual "Mark Followed Up" action.
 *
 * Records a `outcome.recorded` lead event with subtype "manual_follow_up"
 * so the timeline shows who followed up and when, and clears the
 * `needsActionReason` flag so the lead drops off the needs-action queue.
 * Does NOT change `lead.status` — the agent may still be qualifying, the
 * lead may already be committed, etc. The follow-up is an annotation, not
 * a state transition.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const session = await getSessionToken(req);
  const authDeny = requireAuth(session);
  if (authDeny) return authDeny;
  // Intentionally not gating on requireActiveSubscription: a delinquent
  // brokerage must still be able to clear needs-action items on existing
  // leads (matches behavior of the previous PATCH-status workaround).

  const lead = await getLeadById(id);
  if (!lead) {
    return NextResponse.json(
      { success: false, error: { code: "NOT_FOUND", message: "Lead not found" } },
      { status: 404 },
    );
  }

  const accessDeny = requireAgentLeadAccess(lead, session!);
  if (accessDeny) return accessDeny;

  let note: string | undefined;
  try {
    const body = await req.json().catch(() => null);
    if (body && typeof body === "object" && typeof (body as { note?: unknown }).note === "string") {
      const trimmed = (body as { note: string }).note.trim();
      if (trimmed.length > 0) note = trimmed.slice(0, 500);
    }
  } catch {
    // ignore — body is optional
  }

  const now = new Date();

  await db
    .update(leads)
    .set({
      needsActionReason: null,
      lastContactAt: now,
      updatedAt: now,
    })
    .where(eq(leads.id, lead.id));

  await recordLeadEvent({
    leadId: lead.id,
    brokerageId: lead.brokerageId,
    type: "outcome.recorded",
    actor: "agent",
    metadata: {
      subtype: "manual_follow_up",
      userId: session!.dbUserId ?? null,
      userEmail: session!.email ?? null,
      note: note ?? null,
    },
  });

  return NextResponse.json({ success: true });
}
