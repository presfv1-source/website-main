import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAgentsForBrokerage, createUser, resolveBrokerage, getUserByEmail, reactivateUser } from "@/lib/db/queries";
import { requireRole, isSuperAdmin } from "@/lib/guards";
import { normalizeRole, ROLE_HIERARCHY } from "@/lib/roles";
import { sendAgentWelcome } from "@/lib/notifications/comms";
import { reserveAgentSeat, seatLimitMessage } from "@/lib/seats";
import { users as usersTable } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    const agents = await getAgentsForBrokerage(brokerage.id);

    return NextResponse.json({ success: true, data: agents });
  } catch (err) {
    console.error("[agents GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const body = await request.json().catch(() => null);
    if (!body || !body.email) {
      return NextResponse.json({ success: false, error: "email is required" }, { status: 400 });
    }

    const brokerage = await resolveBrokerage(session!.userId);

    // Role-transition guard: a caller may never create a user with a role
    // higher than their own (prevents a broker from minting an `owner` and
    // reaching owner-only destructive endpoints). normalizeRole also clamps
    // unknown/elevated strings (e.g. "super_admin") down to "agent".
    const requestedRole = normalizeRole(body.role ?? "agent");
    const callerRole = session!.effectiveRole ?? session!.role;
    if (!isSuperAdmin(session) && ROLE_HIERARCHY[requestedRole] > ROLE_HIERARCHY[callerRole]) {
      return NextResponse.json(
        { success: false, error: { code: "FORBIDDEN", message: "You can't assign a role higher than your own." } },
        { status: 403 },
      );
    }
    const role = requestedRole;
    let user;

    // A user with this email may already exist. If it's a previously-removed
    // teammate in THIS brokerage (soft-deleted via removeAgent), revive that
    // record instead of failing with EMAIL_TAKEN — so remove → re-invite
    // works. An active email, or one owned by another brokerage, is a real
    // conflict.
    const existing = await getUserByEmail(body.email);
    if (existing) {
      if (existing.brokerageId !== brokerage.id || !existing.deletedAt) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: "EMAIL_TAKEN",
              message:
                "A user with this email already exists. Try a different email or check the agents list.",
            },
          },
          { status: 409 },
        );
      }
      if (role === "agent") {
        // Reactivating an agent re-consumes a seat, so gate it through the
        // atomic seat reservation just like a fresh agent.
        const reservation = await reserveAgentSeat(brokerage, async (tx) => {
          const [revived] = await tx
            .update(usersTable)
            .set({
              deletedAt: null,
              isActive: true,
              role: "agent",
              name: body.name ?? existing.name,
              phone: body.phone ?? existing.phone,
              updatedAt: new Date(),
            })
            .where(eq(usersTable.id, existing.id))
            .returning();
          return revived;
        });
        if (!reservation.ok) {
          return NextResponse.json(
            {
              success: false,
              error: {
                code: "SEAT_LIMIT_REACHED",
                message: seatLimitMessage(reservation.usage),
                seatUsage: reservation.usage,
              },
            },
            { status: 402 },
          );
        }
        user = reservation.result;
      } else {
        user = await reactivateUser(existing.id, {
          role: role as "owner" | "broker",
          name: body.name,
          phone: body.phone,
        });
      }
    } else if (role === "agent") {
      // Owners/brokers are managers and don't consume an agent seat — only
      // route agent-creates through the atomic seat reservation.
      const reservation = await reserveAgentSeat(brokerage, async (tx) => {
        const [created] = await tx
          .insert(usersTable)
          .values({
            email: body.email,
            name: body.name,
            phone: body.phone,
            role: "agent",
            brokerageId: brokerage.id,
          })
          .returning();
        return created;
      });
      if (!reservation.ok) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: "SEAT_LIMIT_REACHED",
              message: seatLimitMessage(reservation.usage),
              seatUsage: reservation.usage,
            },
          },
          { status: 402 },
        );
      }
      user = reservation.result;
    } else {
      user = await createUser({
        email: body.email,
        name: body.name,
        phone: body.phone,
        // normalizeRole() collapses legacy broker tiers to "broker", so the
        // runtime value here is always "owner" | "broker".
        role: role as "owner" | "broker",
        brokerageId: brokerage.id,
      });
    }

    sendAgentWelcome({
      agentId: user.id,
      agentName: body.name ?? body.email,
      agentEmail: body.email,
      agentPhone: body.phone ?? null,
      brokerageId: brokerage.id,
      brokerageName: brokerage.name,
    }).catch((err) => {
      console.error("[agents POST] Welcome message failed:", err);
    });

    return NextResponse.json({ success: true, data: user }, { status: 201 });
  } catch (err) {
    console.error("[agents POST]", err);
    type PgErr = { code?: string; constraint?: string; constraint_name?: string; detail?: string; message?: string; cause?: unknown };
    const candidates: PgErr[] = [];
    let cur: unknown = err;
    for (let i = 0; i < 5 && cur && typeof cur === "object"; i++) {
      candidates.push(cur as PgErr);
      cur = (cur as PgErr).cause;
    }
    const code = candidates.map((c) => c.code).find(Boolean);
    const constraint = candidates.map((c) => c.constraint ?? c.constraint_name).find(Boolean) ?? "";
    const detail = candidates.map((c) => c.detail).find(Boolean) ?? "";
    const message = candidates.map((c) => c.message).find(Boolean) ?? "";
    const haystack = `${constraint} ${detail} ${message}`.toLowerCase();
    const looksDuplicate = code === "23505" || /duplicate key|unique constraint/.test(haystack);
    if (looksDuplicate) {
      const isEmail = /email/.test(haystack);
      return NextResponse.json(
        {
          success: false,
          error: {
            code: isEmail ? "EMAIL_TAKEN" : "DUPLICATE",
            message: isEmail
              ? "A user with this email already exists. Try a different email or check the agents list."
              : detail || "That value is already in use.",
          },
        },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL", message: "Could not invite agent. Please try again." } },
      { status: 500 },
    );
  }
}
