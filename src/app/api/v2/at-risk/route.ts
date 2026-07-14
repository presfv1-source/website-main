import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireAuth, requireRole } from "@/lib/guards";
import { db } from "@/lib/db";
import { leads, users } from "@/lib/db/schema";
import { eq, and, or, sql, asc, inArray } from "drizzle-orm";
import { resolveBrokerage } from "@/lib/db/queries";

function timeAgo(iso: string | Date | null): string {
  if (!iso) return "\u2014";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function deriveAction(nbaAction: string | null, ownershipState: string | null): string {
  if (nbaAction === "route_now") return "assign";
  if (nbaAction === "escalate") return "escalate";
  if (nbaAction === "re_engage") return "re_engage";
  if (nbaAction === "flag_review") return "review";
  if (ownershipState === "human_owned") return "re_engage";
  return "review";
}

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireAuth(session);
    if (deny) return deny;

    const roleDeny = requireRole(session, "broker");
    if (roleDeny) return roleDeny;

    let brokerageId = session!.brokerageId;
    if (!brokerageId) {
      const brokerage = await resolveBrokerage(session!.userId);
      brokerageId = brokerage.id;
    }

    const rows = await db
      .select({
        id: leads.id,
        name: leads.name,
        status: leads.status,
        nbaAction: leads.nbaAction,
        nbaReason: leads.nbaReason,
        riskLevel: leads.riskLevel,
        lastContactAt: leads.lastContactAt,
        ownershipState: leads.ownershipState,
        assignedAgentId: leads.assignedAgentId,
        agentName: users.name,
      })
      .from(leads)
      .leftJoin(users, eq(leads.assignedAgentId, users.id))
      .where(
        and(
          eq(leads.brokerageId, brokerageId),
          // Surface anything the broker should personally decide on:
          // either explicit risk score, or the AI raised its hand (needs_action).
          or(
            inArray(leads.riskLevel as Parameters<typeof inArray>[0], ["critical", "high"]),
            eq(leads.status, "needs_action"),
          ),
          sql`${leads.status} not in ('dead', 'closed', 'lost', 'do_not_contact', 'converted')`,
        )
      )
      .orderBy(
        sql`case when ${leads.riskLevel} = 'critical' then 0 when ${leads.riskLevel} = 'high' or ${leads.status} = 'needs_action' then 1 else 2 end`,
        asc(leads.lastContactAt)
      )
      .limit(20);

    const items = rows.map((row) => {
      // Synthesize a clear reason for needs_action leads that don't yet have an
      // up-to-date NBA reason cached (e.g., status set before next NBA recompute).
      let reason = row.nbaReason;
      if (!reason && row.status === "needs_action") {
        reason = "AI needs help — please review and decide next step";
      }
      // Make sure these leads visually carry a high-risk badge even if their
      // cached riskLevel hasn't been recomputed yet.
      const effectiveRisk =
        row.riskLevel ?? (row.status === "needs_action" ? "high" : null);
      return {
        id: row.id,
        name: row.name ?? "Unknown",
        riskLevel: effectiveRisk,
        nbaReason: reason,
        nbaAction: row.nbaAction,
        ownershipState: row.ownershipState,
        assignedAgentName: row.agentName,
        timeSinceActivity: timeAgo(row.lastContactAt),
        action: deriveAction(row.nbaAction, row.ownershipState),
      };
    });

    return NextResponse.json({ success: true, data: items });
  } catch (err) {
    console.error("[at-risk GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
