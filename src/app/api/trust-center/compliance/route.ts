/**
 * GET  /api/trust-center/compliance  — compliance metrics for the Texting Permission card
 * GET  /api/trust-center/compliance?csv=1  — CSV download of opted-out leads
 */

import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { leads, messages, optOuts, smsQueue } from "@/lib/db/schema";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function GET(request: Request) {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  if (!session?.brokerageId) {
    return Response.json(
      { success: false, error: { code: "NO_BROKERAGE", message: "User has no brokerage" } },
      { status: 400 },
    );
  }

  const { searchParams } = new URL(request.url);
  const wantCsv = searchParams.get("csv") === "1";
  const brokerageId = session.brokerageId;
  const now = Date.now();

  try {
    const since30 = new Date(now - 30 * DAY_MS);
    const since90 = new Date(now - 90 * DAY_MS);

    const [
      optedOut30Row,
      optedOut90Row,
      gateBlocked30Row,
      stopKeywords30Row,
    ] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(optOuts)
        .where(
          and(eq(optOuts.brokerageId, brokerageId), gte(optOuts.createdAt, since30)),
        ),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(optOuts)
        .where(
          and(eq(optOuts.brokerageId, brokerageId), gte(optOuts.createdAt, since90)),
        ),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(smsQueue)
        .where(
          and(
            eq(smsQueue.brokerageId, brokerageId),
            gte(smsQueue.createdAt, since30),
            sql`${smsQueue.errorMessage} like 'gate_blocked:%'`,
          ),
        ),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(messages)
        .where(
          and(
            eq(messages.brokerageId, brokerageId),
            eq(messages.direction, "inbound"),
            gte(messages.createdAt, since30),
            sql`upper(trim(${messages.body})) = any(array['STOP','STOPALL','UNSUBSCRIBE','CANCEL','END','QUIT'])`,
          ),
        ),
    ]);

    if (wantCsv) {
      const optedOutLeads = await db
        .select({
          phone: optOuts.leadPhone,
          source: optOuts.source,
          channel: optOuts.channel,
          createdAt: optOuts.createdAt,
        })
        .from(optOuts)
        .where(
          and(eq(optOuts.brokerageId, brokerageId), gte(optOuts.createdAt, since90)),
        )
        .orderBy(optOuts.createdAt);

      const rows = [
        ["Phone", "Source", "Channel", "Opted Out At"],
        ...optedOutLeads.map((r) => [
          r.phone,
          r.source,
          r.channel,
          r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
        ]),
      ];
      const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");

      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="opted-out-leads-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    return Response.json({
      success: true,
      data: {
        optedOut30Days: optedOut30Row[0]?.count ?? 0,
        optedOut90Days: optedOut90Row[0]?.count ?? 0,
        gateBlocked30Days: gateBlocked30Row[0]?.count ?? 0,
        stopKeywords30Days: stopKeywords30Row[0]?.count ?? 0,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error("[trust-center/compliance] error:", err);
    return Response.json(
      {
        success: false,
        error: {
          code: "INTERNAL",
          message: err instanceof Error ? err.message : "Failed to load compliance data",
        },
      },
      { status: 500 },
    );
  }
}
