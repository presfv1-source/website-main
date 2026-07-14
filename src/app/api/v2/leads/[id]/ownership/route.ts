import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getLeadById, transitionOwnership, getOwnershipHistory, getLeadMessages } from "@/lib/db/queries";
import type { OwnershipState } from "@/lib/db/queries";
import { requireAgentLeadAccess } from "@/lib/guards";
import { db } from "@/lib/db";
import { leads } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { computeLeadScore } from "@/lib/pipeline/scoring";
import { buildHandoffPacketWithAiOpener } from "@/lib/handoff/packet";
import type { Lead } from "@/lib/types";
import { createInAppNotification } from "@/lib/notifications/in-app";
import { sendSms } from "@/lib/twilio";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { brokerages as brokeragesTable, users as usersTable } from "@/lib/db/schema";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    if (!session.dbUserId) {
      return NextResponse.json(
        { success: false, error: "User identity could not be resolved" },
        { status: 403 }
      );
    }

    const { id } = await params;
    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session);
    if (accessDeny) return accessDeny;

    const body = await request.json().catch(() => ({}));
    const { action, notes } = body as { action?: string; notes?: string };

    if (!action || !["take_over", "return_to_ai"].includes(action)) {
      return NextResponse.json(
        { success: false, error: "Invalid action. Use 'take_over' or 'return_to_ai'" },
        { status: 400 }
      );
    }

    const currentOwnership: OwnershipState = lead.ownershipState ?? "ai_owned";
    const actorName = session.name ?? session.email ?? "unknown";

    if (action === "take_over") {
      if (currentOwnership === "human_owned" && lead.ownershipChangedBy === session.dbUserId) {
        return NextResponse.json(
          { success: false, error: "You already own this lead" },
          { status: 409 }
        );
      }

      if (currentOwnership === "human_owned" && lead.ownershipChangedBy && lead.ownershipChangedBy !== session.dbUserId) {
        const effectiveRole = session.effectiveRole ?? session.role;
        if (effectiveRole === "agent") {
          return NextResponse.json(
            { success: false, error: "This lead is currently owned by another agent. Ask your broker to reassign." },
            { status: 409 }
          );
        }
      }

      if (lead.status === "converted" || lead.status === "dead") {
        return NextResponse.json(
          { success: false, error: "Cannot take over a closed or converted lead" },
          { status: 400 }
        );
      }

      if (currentOwnership === "closed") {
        return NextResponse.json(
          { success: false, error: "Cannot take over a closed lead" },
          { status: 400 }
        );
      }

      const updated = await transitionOwnership(
        id,
        currentOwnership,
        "human_owned",
        { userId: session.dbUserId, name: actorName },
        {
          conversationState: "handed_off",
          conversationStateReason: `manual_takeover by ${actorName}`,
          assignedAgentId: session.dbUserId,
          notes: notes ?? `Taken over by ${actorName}`,
        }
      );

      try {
        const freshLead = await getLeadById(id);
        const recentMessages = await getLeadMessages(id, 6);
        if (freshLead) {
          const leadForPacket = {
            ...freshLead,
            name: freshLead.name ?? "Unknown",
            metadata: (freshLead.metadata ?? {}) as Record<string, unknown>,
            propertyInterest: freshLead.propertyInterest ?? undefined,
            ownershipChangedAt: freshLead.ownershipChangedAt?.toISOString() ?? null,
          } as unknown as Lead & { metadata: Record<string, unknown>; propertyInterest?: string; ownershipChangedAt?: string | null };
          const score = computeLeadScore(leadForPacket as unknown as Parameters<typeof computeLeadScore>[0]);
          const typedMessages = recentMessages.map((m) => ({
            ...m,
            sentByUserId: m.sentByUserId ?? null,
            createdAt: m.createdAt.toISOString(),
          })) as Parameters<typeof buildHandoffPacketWithAiOpener>[2];
          const snapshot = await buildHandoffPacketWithAiOpener(
            leadForPacket as unknown as Parameters<typeof buildHandoffPacketWithAiOpener>[0],
            score,
            typedMessages
          );
          const snapshotEnvelope = { ...snapshot as unknown as Record<string, unknown>, snapshotAt: new Date().toISOString() };
          await db.update(leads).set({ handoffPacketSnapshot: snapshotEnvelope, updatedAt: new Date() }).where(eq(leads.id, id));
        }
      } catch (e) {
        console.error("[ownership/take_over] snapshot error:", e);
      }

      // Fire-and-forget: in-app confirmation + transition SMS to lead via compliance gate.
      (async () => {
        try {
          await createInAppNotification({
            userId: session.dbUserId!,
            brokerageId: lead.brokerageId,
            type: "ownership_change",
            title: `You took over ${lead.name ?? lead.phone}`,
            body: "You're now the human owner. The AI has stepped back.",
            leadId: lead.id,
          });
        } catch (e) {
          console.warn("[ownership/take_over] in-app notify failed:", e instanceof Error ? e.message : e);
        }

        try {
          const [actor] = await db
            .select({ name: usersTable.name })
            .from(usersTable)
            .where(eq(usersTable.id, session.dbUserId!))
            .limit(1);
          const [brokerage] = await db
            .select({
              id: brokeragesTable.id,
              twilioFromNumber: brokeragesTable.twilioFromNumber,
              twilioMessagingServiceSid: brokeragesTable.twilioMessagingServiceSid,
            })
            .from(brokeragesTable)
            .where(eq(brokeragesTable.id, lead.brokerageId))
            .limit(1);

          if (!brokerage?.twilioFromNumber && !brokerage?.twilioMessagingServiceSid) return;
          if (!lead.phone) return;

          const firstName = (actor?.name ?? "your agent").split(" ")[0];
          const gate = await canSendOutbound({
            leadId: lead.id,
            brokerageId: lead.brokerageId,
            sendingNumber: brokerage.twilioFromNumber ?? null,
            channel: "sms",
          });
          if (!gate.allowed) {
            console.info(`[ownership/take_over] transition SMS blocked: ${gate.reason}`);
            return;
          }
          await sendSms({
            to: lead.phone,
            body: `Hi ${lead.name?.split(" ")[0] ?? "there"}, this is ${firstName}. I'm taking over from here personally — happy to answer any questions.`,
            from: brokerage.twilioFromNumber ?? undefined,
            messagingServiceSid: brokerage.twilioMessagingServiceSid ?? null,
            leadId: lead.id,
          });
        } catch (e) {
          console.warn("[ownership/take_over] transition SMS failed (non-blocking):", e instanceof Error ? e.message : e);
        }
      })().catch(() => {});

      return NextResponse.json({ success: true, data: updated });
    }

    if (action === "return_to_ai") {
      if (currentOwnership === "ai_owned") {
        return NextResponse.json(
          { success: false, error: "Lead is already AI-owned" },
          { status: 409 }
        );
      }

      if (currentOwnership === "closed" || lead.status === "converted" || lead.status === "dead") {
        return NextResponse.json(
          { success: false, error: "Cannot return a closed or terminal lead to AI" },
          { status: 400 }
        );
      }

      const updated = await transitionOwnership(
        id,
        currentOwnership,
        "ai_owned",
        { userId: session.dbUserId, name: actorName },
        {
          conversationState: "ai_conversing",
          conversationStateReason: `return_to_ai by ${actorName}`,
          notes: notes ?? `Returned to AI by ${actorName}`,
        }
      );

      return NextResponse.json({ success: true, data: updated });
    }

    return NextResponse.json({ success: false, error: "Invalid action" }, { status: 400 });
  } catch (err) {
    console.error("[leads/:id/ownership POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const lead = await getLeadById(id);
    if (!lead) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(lead, session);
    if (accessDeny) return accessDeny;

    const history = await getOwnershipHistory(id);

    return NextResponse.json({
      success: true,
      data: {
        currentState: lead.ownershipState ?? "ai_owned",
        assignedAgentId: lead.assignedAgentId,
        assignedAgentName: lead.agent?.name ?? null,
        history: history.map((h) => ({
          id: h.id,
          fromState: h.fromState,
          toState: h.toState,
          changedByName: h.changedByName,
          notes: h.notes,
          createdAt: h.createdAt?.toISOString(),
        })),
      },
    });
  } catch (err) {
    console.error("[leads/:id/ownership GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
