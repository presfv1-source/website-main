import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole, requireUserInBrokerage } from "@/lib/guards";
import { getUserById, reassignAgentOpenLeads } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { sendEmail } from "@/lib/email";
import { renderEmailShell, calloutBox, escapeHtml } from "@/lib/email/shell";
import { getAppUrl } from "@/lib/app-url";
import { sendNotificationSms } from "@/lib/notifications/sms-delivery-log";
import { createInAppNotification } from "@/lib/notifications/in-app";
import { getBrokerageById } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

const APP_URL = getAppUrl();

function reassignEmailHtml(opts: {
  recipientName: string;
  fromAgentName: string;
  count: number;
  isQueueRelease: boolean;
  brokerageName?: string | null;
}): string {
  const { recipientName, fromAgentName, count, isQueueRelease, brokerageName } = opts;
  const plural = count === 1 ? "" : "s";
  const hasVerb = count === 1 ? "has" : "have";
  const title = isQueueRelease
    ? `${count} lead${plural} returned to queue`
    : `${count} lead${plural} assigned to you`;
  const text = isQueueRelease
    ? `${count} open lead${plural} previously assigned to ${fromAgentName} ${hasVerb} been moved back to the team queue and will be re-routed.`
    : `${count} open lead${plural} previously assigned to ${fromAgentName} ${hasVerb} been reassigned to you.`;

  const body = `
    <p style="margin: 0 0 16px; color: #475569; font-size: 14px; line-height: 1.6;">Hi ${escapeHtml(recipientName)},</p>
    ${calloutBox({ accent: "default", label: title, text })}
  `;

  return renderEmailShell({
    preheader: title,
    headerLabel: "Lead Reassignment",
    eyebrow: "Lead reassignment",
    title,
    body,
    cta: { label: isQueueRelease ? "View Team Queue" : "View Leads", href: `${APP_URL}/app/leads` },
    footer: brokerageName ? { kind: "brokerage", brokerageName } : { kind: "internal" },
  });
}

export async function POST(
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
      return NextResponse.json(
        { success: false, error: { message: "Agent not found" } },
        { status: 404 }
      );
    }
    const brokerageDeny = requireUserInBrokerage(agent, session!);
    if (brokerageDeny) return brokerageDeny;
    if (!agent.brokerageId) {
      return NextResponse.json(
        { success: false, error: { message: "Agent has no brokerage" } },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as { toAgentId?: string | null };
    const rawTo = typeof body.toAgentId === "string" ? body.toAgentId.trim() : "";
    const toAgentId = rawTo.length > 0 ? rawTo : null;

    const result = await reassignAgentOpenLeads(agent.brokerageId, agent.id, { toAgentId });

    if (result.reassigned > 0) {
      const brokerageRow = await getBrokerageById(agent.brokerageId).catch(() => null);
      const brokerageName = brokerageRow?.name ?? null;
      try {
        const recipients: Array<{ email: string; name: string; isQueueRelease: boolean }> = [];
        if (result.toAgentId) {
          const recipient = await getUserById(result.toAgentId);
          if (recipient?.email) {
            recipients.push({
              email: recipient.email,
              name: recipient.name ?? "there",
              isQueueRelease: false,
            });
          }
        } else {
          const owners = await db
            .select({ email: users.email, name: users.name })
            .from(users)
            .where(
              and(
                eq(users.brokerageId, agent.brokerageId),
                inArray(users.role, ["owner", "broker"]),
                eq(users.isActive, true),
              )
            );
          for (const o of owners) {
            if (o.email) {
              recipients.push({
                email: o.email,
                name: o.name ?? "there",
                isQueueRelease: true,
              });
            }
          }
        }

        const fromAgentName = agent.name ?? "an agent";
        await Promise.all(
          recipients.map((r) =>
            sendEmail({
              to: r.email,
              subject: r.isQueueRelease
                ? `${result.reassigned} lead${result.reassigned === 1 ? "" : "s"} returned to team queue`
                : `${result.reassigned} lead${result.reassigned === 1 ? "" : "s"} reassigned to you`,
              html: reassignEmailHtml({
                recipientName: r.name,
                fromAgentName,
                count: result.reassigned,
                isQueueRelease: r.isQueueRelease,
                brokerageName,
              }),
              text:
                (r.isQueueRelease
                  ? `${result.reassigned} open lead${result.reassigned === 1 ? "" : "s"} from ${fromAgentName} returned to the team queue.`
                  : `${result.reassigned} open lead${result.reassigned === 1 ? "" : "s"} from ${fromAgentName} reassigned to you.`) +
                `\n\n${APP_URL}/app/leads`,
            })
          )
        );
      } catch (emailErr) {
        console.error("[reassign-open] email failed", emailErr);
      }

      if (result.toAgentId) {
        try {
          const recipient = await getUserById(result.toAgentId);
          const brokerage = await getBrokerageById(agent.brokerageId);
          if (recipient && brokerage) {
            const link = `${APP_URL}/app/leads`;
            const fromAgentName = agent.name ?? "an agent";
            const summary = `You were assigned ${result.reassigned} lead${result.reassigned === 1 ? "" : "s"} previously held by ${fromAgentName}. Open queue: ${link}`;

            if (
              recipient.phone &&
              (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)
            ) {
              await sendNotificationSms({
                purpose: "agent_qualified_lead",
                to: recipient.phone,
                body: summary,
                from: brokerage.twilioFromNumber ?? undefined,
                messagingServiceSid: brokerage.twilioMessagingServiceSid ?? null,
                brokerageId: brokerage.id,
                recipientUserId: recipient.id,
              }).catch((err) =>
                console.warn("[reassign-open] SMS failed:", err instanceof Error ? err.message : err),
              );
            }

            await createInAppNotification({
              userId: recipient.id,
              brokerageId: brokerage.id,
              type: "lead_assigned",
              title: `${result.reassigned} lead${result.reassigned === 1 ? "" : "s"} assigned to you`,
              body: `Previously held by ${fromAgentName}. Open your queue to start.`,
            }).catch(() => {});
          }
        } catch (notifErr) {
          console.warn("[reassign-open] notify failed", notifErr);
        }
      }
    }

    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    console.error("[agents/:id/reassign-open POST]", err);
    return NextResponse.json(
      { success: false, error: { message: "Internal error" } },
      { status: 500 }
    );
  }
}
