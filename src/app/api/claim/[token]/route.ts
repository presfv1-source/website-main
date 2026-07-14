import { NextRequest, NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { brokerages, claimTokens, users } from "@/lib/db/schema";
import { claimLeadFromToken } from "@/lib/notifications/claim";
import { createInAppNotification } from "@/lib/notifications/in-app";
import { sendNotificationSms } from "@/lib/notifications/sms-delivery-log";
import { buildLeadLink, formatPhone, formatSmsInlineLink } from "@/lib/sms/formatters";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const claim = await claimLeadFromToken(token);
  if (!claim.claimed) {
    const status =
      claim.error === "not_found" ? 404 :
      claim.error === "expired" ? 410 :
      claim.error === "unauthorized" ? 403 :
      409;
    return NextResponse.json(
      {
        success: false,
        state: claim.error,
        ...(claim.claimerName ? { claimerName: claim.claimerName } : {}),
      },
      { status },
    );
  }

  const { lead, agent } = claim;

  const [brokerage] = await db.select().from(brokerages).where(eq(brokerages.id, lead.brokerageId)).limit(1);
  if (!brokerage) {
    return NextResponse.json({ success: false, state: "not_found" }, { status: 404 });
  }

  const leadLink = formatSmsInlineLink(buildLeadLink(claim.lead));
  if (agent.phone && (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)) {
    await sendNotificationSms({
      purpose: "claim_confirmed_agent",
      to: agent.phone,
      body: `You've got ${claim.lead.name ?? formatPhone(claim.lead.phone)} (${formatPhone(claim.lead.phone)}) - details: ${leadLink}`,
      from: brokerage.twilioFromNumber ?? undefined,
      messagingServiceSid: brokerage.twilioMessagingServiceSid,
      brokerageId: brokerage.id,
      leadId: lead.id,
      recipientUserId: agent.id,
    }).catch((err) => console.error("[claim-token] winner SMS failed:", err));
  }

  const siblingTokens = await db
    .select({ agentId: claimTokens.agentId })
    .from(claimTokens)
    .where(and(eq(claimTokens.leadId, lead.id), ne(claimTokens.agentId, agent.id)));
  const siblingIds = new Set(siblingTokens.map((row) => row.agentId));
  const members = (await db.select().from(users).where(eq(users.brokerageId, brokerage.id)))
    .filter((member) => member.isActive && !member.deletedAt);

  for (const other of members) {
    if (!siblingIds.has(other.id) || !other.phone || !(brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)) continue;
    sendNotificationSms({
      purpose: "claim_lost",
      to: other.phone,
      body: `Lead ${claim.lead.name ?? formatPhone(claim.lead.phone)} was claimed by ${agent.name ?? "another agent"}. No action needed.`,
      from: brokerage.twilioFromNumber ?? undefined,
      messagingServiceSid: brokerage.twilioMessagingServiceSid,
      brokerageId: brokerage.id,
      leadId: lead.id,
      recipientUserId: other.id,
    }).catch(() => {});
  }

  const owner = members.find((member) => member.role === "owner");
  if (owner) {
    createInAppNotification({
      userId: owner.id,
      brokerageId: brokerage.id,
      type: "lead_claimed",
      title: `${agent.name ?? agent.email} claimed ${claim.lead.name ?? formatPhone(claim.lead.phone)}`,
      body: `Lead score: ${claim.lead.aiScore ?? 0}/100`,
      leadId: lead.id,
    }).catch(() => {});
  }

  const { writeStatusTransition, writeTranscript } = await import("@/lib/integrations/crm-writeback");
  void Promise.all([
    writeStatusTransition(lead.id, "claimed"),
    writeTranscript(lead.id, "claim"),
  ]).catch(() => {});

  return NextResponse.json({
    success: true,
    state: claim.alreadyMine ? "already_mine" : "won",
    leadName: claim.lead.name ?? formatPhone(claim.lead.phone),
  });
}
