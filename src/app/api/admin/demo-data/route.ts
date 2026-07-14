/**
 * POST   /api/admin/demo-data — seed 6 demo leads (Task #147).
 * DELETE /api/admin/demo-data — clear demo leads (phones in `+15550001…`).
 *
 * Owner-only (super_admin bypass). Operates strictly on the caller's
 * current brokerage. No Twilio / AI calls are made — see
 * `src/lib/demo/seed-demo-leads.ts`.
 */

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db";
import { ownerAuditLog } from "@/lib/db/schema";
import { seedDemoLeads, clearDemoLeads } from "@/lib/demo/seed-demo-leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function forbid() {
  return NextResponse.json(
    {
      success: false,
      error: { code: "FORBIDDEN", message: "Owner role required." },
    },
    { status: 403 },
  );
}

async function requireOwner() {
  const session = await getSession();
  if (!session?.userId || !session?.brokerageId) {
    return {
      response: NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
        { status: 401 },
      ),
    };
  }
  // Demo data is an admin tool — platform super_admin only.
  if (!isSuperAdmin(session)) {
    return { response: forbid() };
  }
  return { session };
}

export async function POST() {
  const auth = await requireOwner();
  if ("response" in auth) return auth.response;
  const { session } = auth;
  const brokerageId = session.brokerageId!;

  try {
    const result = await seedDemoLeads(brokerageId);
    await db.insert(ownerAuditLog).values({
      actorUserId: session.userId,
      action: "demo_data.seed",
      brokerageId,
      metadata: {
        inserted: result.inserted,
        skipped: result.skipped,
        actorEmail: session.email ?? null,
      },
    });
    return NextResponse.json({
      success: true,
      data: {
        inserted: result.inserted,
        skipped: result.skipped,
        total: result.leadIds.length,
      },
    });
  } catch (err) {
    console.error("[demo-data] seed failed:", err);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SEED_FAILED",
          message: err instanceof Error ? err.message : "Seed failed",
        },
      },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  const auth = await requireOwner();
  if ("response" in auth) return auth.response;
  const { session } = auth;
  const brokerageId = session.brokerageId!;

  try {
    const result = await clearDemoLeads(brokerageId);
    await db.insert(ownerAuditLog).values({
      actorUserId: session.userId,
      action: "demo_data.clear",
      brokerageId,
      metadata: {
        removed: result.removed,
        actorEmail: session.email ?? null,
      },
    });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    console.error("[demo-data] clear failed:", err);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "CLEAR_FAILED",
          message: err instanceof Error ? err.message : "Clear failed",
        },
      },
      { status: 500 },
    );
  }
}
