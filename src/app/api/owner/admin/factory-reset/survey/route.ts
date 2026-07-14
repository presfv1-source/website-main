import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getSessionToken } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/owner/admin/factory-reset/survey
 *
 * Read-only super-admin view of every brokerage with row counts, used by
 * the factory-reset page to confirm what will be kept vs deleted.
 */
export async function GET(request: NextRequest) {
  const session = await getSessionToken(request);
  if (!session || !isSuperAdmin(session)) {
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Super-admin only" } },
      { status: 403 }
    );
  }

  try {
    const rows = await db.execute(sql`
      SELECT
        b.id,
        b.name,
        b.slug,
        b.twilio_from_number,
        b.twilio_messaging_service_sid,
        b.created_at,
        (SELECT COUNT(*) FROM users u WHERE u.brokerage_id = b.id)::int AS user_count,
        (SELECT COUNT(*) FROM leads l WHERE l.brokerage_id = b.id)::int AS lead_count,
        (SELECT COUNT(*) FROM messages m WHERE m.brokerage_id = b.id)::int AS message_count
      FROM brokerages b
      ORDER BY b.created_at ASC
    `);
    return NextResponse.json({
      success: true,
      data: { brokerages: rows.rows ?? [] },
    });
  } catch (err) {
    console.error("[factory-reset/survey] failed:", err);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SURVEY_FAILED",
          message: err instanceof Error ? err.message : "Survey failed",
        },
      },
      { status: 500 }
    );
  }
}
