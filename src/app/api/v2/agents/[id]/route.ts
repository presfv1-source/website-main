import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getUserById, updateUser, removeAgent, getBrokerageById } from "@/lib/db/queries";
import { requireRole, requireUserInBrokerage, isSuperAdmin } from "@/lib/guards";
import { normalizeRole, ROLE_HIERARCHY, isOwner } from "@/lib/roles";
import { reserveAgentSeat, seatLimitMessage } from "@/lib/seats";
import { users as usersTable } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { sendAgentWelcome } from "@/lib/notifications/comms";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const { id } = await params;
    const agent = await getUserById(id);
    if (!agent) {
      return NextResponse.json({ success: false, error: "Agent not found" }, { status: 404 });
    }

    const brokerageDeny = requireUserInBrokerage(agent, session!);
    if (brokerageDeny) return brokerageDeny;

    return NextResponse.json({ success: true, data: agent });
  } catch (err) {
    console.error("[agents/:id GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const { id } = await params;

    const agent = await getUserById(id);
    if (!agent) {
      return NextResponse.json({ success: false, error: "Agent not found" }, { status: 404 });
    }

    const brokerageDeny = requireUserInBrokerage(agent, session!);
    if (brokerageDeny) return brokerageDeny;

    const callerRole = session!.effectiveRole ?? session!.role;
    const callerIsOwnerPlus = isSuperAdmin(session) || isOwner(callerRole);

    // Protect owner accounts: only an owner (or super_admin) may edit an owner.
    if (isOwner(agent.role) && !callerIsOwnerPlus) {
      return NextResponse.json(
        { success: false, error: { code: "FORBIDDEN", message: "Only an owner can edit an owner account." } },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => ({}));

    const allowedFields = ["name", "email", "phone", "role", "isActive"] as const;
    const updateData: Record<string, unknown> = {};
    for (const field of allowedFields) {
      if (body[field] !== undefined) {
        updateData[field] = body[field];
      }
    }

    // Role-transition guard: a caller may never assign a role higher than
    // their own (prevents broker -> owner privilege escalation).
    if (updateData.role !== undefined) {
      const requestedRole = normalizeRole(updateData.role);
      if (!isSuperAdmin(session) && ROLE_HIERARCHY[requestedRole] > ROLE_HIERARCHY[callerRole]) {
        return NextResponse.json(
          { success: false, error: { code: "FORBIDDEN", message: "You can't assign a role higher than your own." } },
          { status: 403 },
        );
      }
      updateData.role = requestedRole;
    }

    if (body.capacityPerDay !== undefined) {
      const n = Number(body.capacityPerDay);
      if (!Number.isInteger(n) || n < 1 || n > 100) {
        return NextResponse.json(
          { success: false, error: { message: "capacityPerDay must be an integer between 1 and 100" } },
          { status: 400 }
        );
      }
      updateData.capacityPerDay = n;
    }

    if (body.routingWeight !== undefined) {
      const n = Number(body.routingWeight);
      if (!Number.isInteger(n) || n < 1 || n > 10) {
        return NextResponse.json(
          { success: false, error: { message: "routingWeight must be an integer between 1 and 10" } },
          { status: 400 }
        );
      }
      updateData.routingWeight = n;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ success: false, error: "No valid fields to update" }, { status: 400 });
    }

    // Any change that produces a net-new ACTIVE agent must reserve a
    // seat atomically. Without this, an owner could create a user as
    // `broker` (no seat check) then PATCH the role to `agent`, or
    // reactivate a previously-deactivated agent, and bypass the paid
    // seat cap — and concurrent PATCHes could race past the limit even
    // with a non-atomic check.
    const promotingToAgent =
      updateData.role === "agent" && agent.role !== "agent";
    const reactivatingAgent =
      updateData.isActive === true &&
      agent.isActive === false &&
      ((updateData.role ?? agent.role) === "agent");
    const consumesSeat = promotingToAgent || reactivatingAgent;

    let updated;
    if (consumesSeat) {
      const brokerage = agent.brokerageId
        ? await getBrokerageById(agent.brokerageId)
        : null;
      if (!brokerage) {
        return NextResponse.json(
          { success: false, error: "Agent's brokerage not found" },
          { status: 404 },
        );
      }
      const reservation = await reserveAgentSeat(brokerage, async (tx) => {
        const [u] = await tx
          .update(usersTable)
          .set({ ...(updateData as Record<string, unknown>), updatedAt: new Date() })
          .where(eq(usersTable.id, id))
          .returning();
        return u ?? null;
      });
      if (!reservation.ok) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: "SEAT_LIMIT_REACHED",
              message: seatLimitMessage(reservation.usage),
            },
            data: { seatUsage: reservation.usage },
          },
          { status: 402 },
        );
      }
      updated = reservation.result;
    } else {
      updated = await updateUser(id, updateData as Parameters<typeof updateUser>[1]);
    }

    if (!updated) {
      return NextResponse.json({ success: false, error: "Agent not found" }, { status: 404 });
    }

    if ((promotingToAgent || reactivatingAgent) && updated.brokerageId) {
      const brokerage = await getBrokerageById(updated.brokerageId);
      if (brokerage) {
        sendAgentWelcome({
          agentId: updated.id,
          agentName: updated.name ?? "Agent",
          agentEmail: updated.email,
          agentPhone: updated.phone,
          brokerageId: updated.brokerageId,
          brokerageName: brokerage.name,
        }).catch((err) =>
          console.error("[agents/:id PATCH] sendAgentWelcome failed:", err),
        );
      }
    }

    return NextResponse.json({
      success: true,
      data: updated,
      warnings: !updated.phone ? ["Agent has no phone number — they will not receive SMS notifications until you add one."] : undefined,
    });
  } catch (err) {
    console.error("[agents/:id PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const { id } = await params;
    const agent = await getUserById(id);
    if (!agent) {
      return NextResponse.json({ success: false, error: "Agent not found" }, { status: 404 });
    }

    const brokerageDeny = requireUserInBrokerage(agent, session!);
    if (brokerageDeny) return brokerageDeny;

    await removeAgent(id);

    return NextResponse.json({ success: true, data: { removed: true } });
  } catch (err) {
    console.error("[agents/:id DELETE]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
