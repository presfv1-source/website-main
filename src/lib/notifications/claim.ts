import { db } from "@/lib/db";
import { randomBytes } from "node:crypto";
import { leads, users, brokerages, messages, claimTokens, ownershipAuditLog, ownerAuditLog } from "@/lib/db/schema";
import { eq, and, ne, asc, isNull, sql } from "drizzle-orm";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";
import { createInAppNotification } from "./in-app";
import { getUserNotificationPrefs, shouldNotify } from "./preferences";
import { sendNotificationSms } from "./sms-delivery-log";
import { appUrl } from "@/lib/app-url";
import { ensureLeadCalendarForAgent } from "@/lib/calendar/reassign";
import { buildHandoffPacket, handoffPacketToEmailSection } from "@/lib/handoff/packet";
import { computeLeadScore } from "@/lib/pipeline/scoring";
import { buildLeadLink, formatPhone, formatSmsInlineLink } from "@/lib/sms/formatters";
import type { Lead, Message } from "@/lib/types";
import { getClaimTokenLifecycleError, isClaimActorEligible } from "./claim-policy";

const CLAIM_TOKEN_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

function generateClaimToken(length = 16): string {
  const bytes = randomBytes(length);
  let out = "";
  for (const b of bytes) out += CLAIM_TOKEN_ALPHABET[b % CLAIM_TOKEN_ALPHABET.length];
  return out;
}

export async function createClaimToken(leadId: string, agentId: string): Promise<string> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const token = generateClaimToken();
    try {
      const [row] = await db
        .insert(claimTokens)
        .values({ leadId, agentId, token })
        .returning({ token: claimTokens.token });
      if (row?.token) return row.token;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!/unique|duplicate|claim_tokens_token/i.test(message) || attempt === 5) throw err;
    }
  }
  throw new Error("Could not create claim token");
}

export type ClaimLeadAtomicResult =
  | { claimed: true; lead: typeof leads.$inferSelect; alreadyMine?: boolean }
  | { claimed: false; error: "already_claimed" | "not_found" | "unauthorized"; claimerName?: string | null; claimerId?: string | null };

type ClaimTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function claimLeadInTransaction(
  tx: ClaimTransaction,
  opts: { leadId: string; agentId: string },
): Promise<ClaimLeadAtomicResult> {
  // Lock the lead first. Every claim path uses this same ordering, so two
  // different tokens for one lead cannot deadlock while first-clicker-wins is
  // being decided.
  const [lead] = await tx
    .select()
    .from(leads)
    .where(eq(leads.id, opts.leadId))
    .limit(1)
    .for("update");
  if (!lead) return { claimed: false, error: "not_found" };

  // Eligibility is checked at claim time, not only when a notification is
  // sent. A removed, deactivated, or transferred user must not be able to use
  // an old public claim link or a stale authenticated session.
  const [agent] = await tx
    .select({
      id: users.id,
      brokerageId: users.brokerageId,
      isActive: users.isActive,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.id, opts.agentId))
    .limit(1)
    .for("update");
  if (!isClaimActorEligible(agent, lead.brokerageId)) {
    return { claimed: false, error: "unauthorized" };
  }

  if (lead.assignedAgentId === opts.agentId) {
    return { claimed: true, lead, alreadyMine: true };
  }

  const now = new Date();
  const claimPatch = JSON.stringify({ claimedBy: opts.agentId, claimedAt: now.toISOString() });
  const [claimed] = await tx
    .update(leads)
    .set({
      assignedAgentId: opts.agentId,
      assignedAt: now,
      ownershipState: "human_owned",
      ownershipChangedAt: now,
      status: "assigned",
      needsActionReason: null,
      metadata: sql`COALESCE(${leads.metadata}, '{}'::jsonb) || ${claimPatch}::jsonb`,
      updatedAt: now,
    })
    .where(and(eq(leads.id, opts.leadId), eq(leads.ownershipState, "ai_owned"), isNull(leads.assignedAgentId)))
    .returning();

  if (!claimed) {
    const [fresh] = await tx
      .select({ assignedAgentId: leads.assignedAgentId })
      .from(leads)
      .where(eq(leads.id, opts.leadId))
      .limit(1);
    if (fresh?.assignedAgentId === opts.agentId) {
      return { claimed: true, lead, alreadyMine: true };
    }
    const [claimer] = fresh?.assignedAgentId
      ? await tx.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, fresh.assignedAgentId)).limit(1)
      : [];
    return {
      claimed: false,
      error: "already_claimed",
      claimerId: claimer?.id ?? fresh?.assignedAgentId ?? null,
      claimerName: claimer?.name ?? claimer?.email ?? null,
    };
  }

  await tx.insert(ownershipAuditLog).values({
    leadId: opts.leadId,
    changedBy: opts.agentId,
    fromState: lead.ownershipState ?? "ai_owned",
    toState: "human_owned",
    notes: "Lead claimed",
  });

  return { claimed: true, lead: claimed };
}

export async function claimLeadAtomic(opts: {
  leadId: string;
  agentId: string;
  evidenceChannel?: "authenticated" | "sms_reply";
}): Promise<ClaimLeadAtomicResult> {
  const result = await db.transaction((tx) => claimLeadInTransaction(tx, opts));

  // Durable, tenant-scoped launch evidence for the real two-agent race. This
  // records outcomes only; it never changes who won and never blocks a claim
  // if the evidence write is temporarily unavailable.
  try {
    const brokerageId = result.claimed
      ? result.lead.brokerageId
      : (await db
          .select({ brokerageId: leads.brokerageId })
          .from(leads)
          .where(eq(leads.id, opts.leadId))
          .limit(1))[0]?.brokerageId;
    if (brokerageId) {
      await db.insert(ownerAuditLog).values({
        actorUserId: opts.agentId,
        brokerageId,
        action: "pilot.claim_attempt",
        metadata: {
          leadId: opts.leadId,
          agentId: opts.agentId,
          channel: opts.evidenceChannel ?? "authenticated",
          outcome: result.claimed
            ? result.alreadyMine
              ? "already_mine"
              : "won"
            : result.error,
        },
      });
    }
  } catch (err) {
    console.warn("[claim] Could not persist pilot claim evidence:", err instanceof Error ? err.message : err);
  }

  if (result.claimed && !result.alreadyMine) {
    await ensureLeadCalendarForAgent({ leadId: opts.leadId, agentId: opts.agentId }).catch((err) =>
      console.warn("[claim] calendar projection failed:", err instanceof Error ? err.message : err),
    );
  }

  return result;
}

export type ClaimLeadFromTokenResult =
  | { claimed: true; lead: typeof leads.$inferSelect; agent: typeof users.$inferSelect; alreadyMine?: boolean }
  | { claimed: false; error: "not_found" | "expired" | "already_claimed" | "unauthorized"; claimerName?: string | null };

/**
 * Consume a public claim token and assign its lead as one serialized database
 * operation. The preliminary token read discovers the lead ID; the transaction
 * always locks the lead before any token row, which gives every token for that
 * lead a consistent lock order and exactly one winner.
 */
export async function claimLeadFromToken(
  token: string,
  now = new Date(),
): Promise<ClaimLeadFromTokenResult> {
  const [candidate] = await db
    .select({ leadId: claimTokens.leadId, agentId: claimTokens.agentId })
    .from(claimTokens)
    .where(eq(claimTokens.token, token))
    .limit(1);
  if (!candidate) return { claimed: false, error: "not_found" };

  const result = await db.transaction(async (tx) => {
    const [lead] = await tx
      .select()
      .from(leads)
      .where(eq(leads.id, candidate.leadId))
      .limit(1)
      .for("update");
    if (!lead) return { claimed: false as const, error: "not_found" as const };

    const [tokenRow] = await tx
      .select()
      .from(claimTokens)
      .where(eq(claimTokens.token, token))
      .limit(1)
      .for("update");
    if (!tokenRow || tokenRow.leadId !== lead.id) {
      return { claimed: false as const, error: "not_found" as const };
    }
    const lifecycleError = getClaimTokenLifecycleError(tokenRow, now);
    if (lifecycleError === "already_claimed") {
      const [claimer] = lead.assignedAgentId
        ? await tx.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, lead.assignedAgentId)).limit(1)
        : [];
      return {
        claimed: false as const,
        error: "already_claimed" as const,
        claimerName: claimer?.name ?? claimer?.email ?? null,
      };
    }
    if (lifecycleError === "expired") {
      return { claimed: false as const, error: "expired" as const };
    }

    const claim = await claimLeadInTransaction(tx, {
      leadId: tokenRow.leadId,
      agentId: tokenRow.agentId,
    });

    if (!claim.claimed) {
      if (claim.error === "already_claimed") {
        await tx
          .update(claimTokens)
          .set({ usedAt: now })
          .where(eq(claimTokens.leadId, lead.id));
      }
      return claim;
    }

    const [agent] = await tx
      .select()
      .from(users)
      .where(eq(users.id, tokenRow.agentId))
      .limit(1);
    if (!agent) return { claimed: false as const, error: "unauthorized" as const };

    await tx
      .update(claimTokens)
      .set({ usedAt: now })
      .where(eq(claimTokens.leadId, lead.id));

    return { ...claim, agent };
  });

  try {
    const brokerageId = result.claimed
      ? result.lead.brokerageId
      : (await db
          .select({ brokerageId: leads.brokerageId })
          .from(leads)
          .where(eq(leads.id, candidate.leadId))
          .limit(1))[0]?.brokerageId;
    if (brokerageId) {
      await db.insert(ownerAuditLog).values({
        actorUserId: candidate.agentId,
        brokerageId,
        action: "pilot.claim_attempt",
        metadata: {
          leadId: candidate.leadId,
          agentId: candidate.agentId,
          channel: "claim_link",
          outcome: result.claimed
            ? result.alreadyMine
              ? "already_mine"
              : "won"
            : result.error,
        },
      });
    }
  } catch (err) {
    console.warn("[claim-token] Could not persist pilot claim evidence:", err instanceof Error ? err.message : err);
  }

  if (result.claimed && !result.alreadyMine) {
    await ensureLeadCalendarForAgent({ leadId: result.lead.id, agentId: result.agent.id }).catch((err) =>
      console.warn("[claim-token] calendar projection failed:", err instanceof Error ? err.message : err),
    );
  }

  return result;
}

async function generateBulletsSafe(leadId: string): Promise<string[]> {
  try {
    const leadMessages = await db
      .select()
      .from(messages)
      .where(eq(messages.leadId, leadId))
      .orderBy(asc(messages.createdAt))
      .limit(30);

    if (leadMessages.length === 0) return ["Lead details available in conversation"];

    const transcript = leadMessages
      .map((m) => `${m.direction === "inbound" ? "Lead" : "Agent"}: ${m.body}`)
      .join("\n");

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return ["Lead details available in conversation"];

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content: "Extract exactly 3 bullet points from this real estate lead conversation highlighting the most important qualification signals. Each bullet under 12 words. Return only the 3 bullets as plain lines.",
          },
          { role: "user", content: transcript },
        ],
        max_tokens: 150,
        temperature: 0.3,
      }),
    });

    if (!res.ok) return ["Lead details available in conversation"];

    const data = await res.json();
    const raw = data.choices?.[0]?.message?.content ?? "";
    const bullets = raw
      .split("\n")
      .map((l: string) => l.replace(/^[-•*]\s*/, "").trim())
      .filter(Boolean)
      .slice(0, 3);
    return bullets.length > 0 ? bullets : ["Lead details available in conversation"];
  } catch {
    return ["Lead details available in conversation"];
  }
}

export async function sendClaimNotifications(opts: {
  leadId: string;
  brokerageId: string;
  leadName: string;
  leadPhone: string;
  score: number;
  source?: string;
  excludeAgentId?: string | null;
}) {
  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, opts.brokerageId))
    .limit(1);

  if (!brokerage?.twilioFromNumber && !brokerage?.twilioMessagingServiceSid) {
    console.info("[claim] No Twilio number or Messaging Service SID for brokerage, skipping claim notifications");
    return;
  }

  const agents = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.brokerageId, opts.brokerageId),
        eq(users.isActive, true),
        isNull(users.deletedAt),
        ne(users.role, "owner")
      )
    );

  const eligibleAgents = opts.excludeAgentId
    ? agents.filter((a) => a.id !== opts.excludeAgentId)
    : agents;

  if (eligibleAgents.length === 0) {
    console.info("[claim] No eligible agents for claim notification");
    return;
  }

  const bullets = await generateBulletsSafe(opts.leadId);
  const claimCode = opts.leadId.slice(-6).toUpperCase();
  const [leadRow] = await db
    .select({ shortId: leads.shortId, metadata: leads.metadata })
    .from(leads)
    .where(eq(leads.id, opts.leadId))
    .limit(1);
  const leadLink = buildLeadLink({
    id: opts.leadId,
    shortId: leadRow?.shortId ?? null,
    metadata: (leadRow?.metadata as Record<string, unknown> | null) ?? null,
  });

  for (const agent of eligibleAgents) {
    const prefs = await getUserNotificationPrefs(agent.id);

    if (shouldNotify(prefs, "claim", "sms") && agent.phone) {
      try {
        const token = await createClaimToken(opts.leadId, agent.id);
        const claimUrl = appUrl(`/c/${token}`);
        const claimLink = formatSmsInlineLink(claimUrl);
        const convoLink = formatSmsInlineLink(leadLink);
        const facts = bullets.slice(0, 3).join("; ");
        const smsBody = `New lead: ${opts.leadName} (${opts.score}/100)${facts ? ` - ${facts}` : ""}. Tap to claim: ${claimLink} (or reply CLAIM ${claimCode}). Full convo: ${convoLink}`;
        await sendNotificationSms({
          purpose: "claim_offer",
          to: agent.phone,
          body: smsBody,
          from: brokerage.twilioFromNumber ?? undefined,
          messagingServiceSid: brokerage.twilioMessagingServiceSid,
          brokerageId: opts.brokerageId,
          leadId: opts.leadId,
          recipientUserId: agent.id,
        });
        console.info(`[claim] Claim SMS sent to agent ${agent.id} for lead ${opts.leadId}`);
      } catch (err) {
        console.error(`[claim] Failed to send claim SMS to agent ${agent.id}:`, err);
      }
    }

    if (shouldNotify(prefs, "claim", "in_app")) {
      createInAppNotification({
        userId: agent.id,
        brokerageId: opts.brokerageId,
        type: "lead_assigned",
        title: `New lead: ${opts.leadName} (Score: ${opts.score}/100)`,
        body: `${bullets.join(". ")} — Reply CLAIM via SMS to claim this lead.`,
        leadId: opts.leadId,
      }).catch(() => {});
    }
  }

  const leadMeta = await db
    .select({ metadata: leads.metadata })
    .from(leads)
    .where(eq(leads.id, opts.leadId))
    .limit(1);
  const existing = (leadMeta[0]?.metadata as Record<string, unknown>) ?? {};

  await db
    .update(leads)
    .set({
      metadata: {
        ...existing,
        claimSentAt: new Date().toISOString(),
        claimSentToAgents: eligibleAgents.map((a) => a.id),
        claimCode: claimCode,
      },
      updatedAt: new Date(),
    })
    .where(eq(leads.id, opts.leadId));
}

export async function processClaimReply(opts: {
  agentPhone: string;
  brokerageFromNumber: string;
  claimCode?: string;
}): Promise<{ claimed: boolean; leadId?: string; leadName?: string; error?: string }> {
  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.twilioFromNumber, opts.brokerageFromNumber))
    .limit(1);

  if (!brokerage) {
    return { claimed: false, error: "Brokerage not found" };
  }

  const [agent] = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.phone, opts.agentPhone),
        eq(users.brokerageId, brokerage.id),
        eq(users.isActive, true),
        isNull(users.deletedAt),
      ),
    )
    .limit(1);

  if (!agent) {
    return { claimed: false, error: "No active agent is eligible to claim from this phone number" };
  }

  const pendingLeads = await db
    .select()
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerage.id),
        eq(leads.ownershipState, "ai_owned")
      )
    );

  const claimableLeads = pendingLeads.filter((l) => {
    const meta = (l.metadata as Record<string, unknown>) ?? {};
    const sentTo = meta.claimSentToAgents as string[] | undefined;
    return sentTo?.includes(agent.id) && !meta.claimedBy;
  });

  if (claimableLeads.length === 0) {
    return { claimed: false, error: "No leads available to claim" };
  }

  let lead;
  if (opts.claimCode) {
    lead = claimableLeads.find((l) => {
      const meta = (l.metadata as Record<string, unknown>) ?? {};
      return meta.claimCode === opts.claimCode;
    });
    if (!lead) {
      return { claimed: false, error: "Invalid claim code. Check the code from your notification and try again." };
    }
  } else {
    lead = claimableLeads.sort(
      (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)
    )[0];
  }

  const existingMeta = (lead.metadata as Record<string, unknown>) ?? {};
  if (existingMeta.claimedBy) {
    return { claimed: false, error: "This lead has already been claimed" };
  }

  const atomic = await claimLeadAtomic({
    leadId: lead.id,
    agentId: agent.id,
    evidenceChannel: "sms_reply",
  });
  if (!atomic.claimed) {
    if (atomic.error === "unauthorized") {
      return { claimed: false, error: "This agent is no longer eligible to claim leads" };
    }
    return { claimed: false, error: "This lead has already been claimed" };
  }

  const members = await db
    .select()
    .from(users)
    .where(eq(users.brokerageId, brokerage.id));
  const owner = members.find((m) => m.role === "owner");
  const leadDetailsLink = formatSmsInlineLink(buildLeadLink(lead));

  if (agent.phone && (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)) {
    sendNotificationSms({
      purpose: "claim_confirmed_agent",
      to: agent.phone,
      body: `You've got ${lead.name ?? formatPhone(lead.phone)} (${formatPhone(lead.phone)}) - details: ${leadDetailsLink}`,
      from: brokerage.twilioFromNumber ?? undefined,
      messagingServiceSid: brokerage.twilioMessagingServiceSid,
      brokerageId: brokerage.id,
      leadId: lead.id,
      recipientUserId: agent.id,
    }).catch((err) => console.error("[claim] Failed to send winner SMS:", err));
  }

  {
    const { writeStatusTransition, writeTranscript } = await import("@/lib/integrations/crm-writeback");
    void Promise.all([
      writeStatusTransition(lead.id, "claimed"),
      writeTranscript(lead.id, "claim"),
    ]).catch((err) => console.warn("[claim] CRM writeback failed:", err instanceof Error ? err.message : err));
  }

  if (owner?.phone && (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)) {
    try {
      await sendNotificationSms({
        purpose: "claim_confirmed_owner",
        to: owner.phone,
        body: `✅ ${agent.name ?? agent.email} claimed lead: ${lead.name ?? lead.phone}\nScore: ${lead.aiScore ?? 0}/100`,
        from: brokerage.twilioFromNumber ?? undefined,
        messagingServiceSid: brokerage.twilioMessagingServiceSid,
        brokerageId: brokerage.id,
        leadId: lead.id,
        recipientUserId: owner.id,
      });
    } catch (err) {
      console.error("[claim] Failed to notify broker of claim:", err);
    }

    createInAppNotification({
      userId: owner.id,
      brokerageId: brokerage.id,
      type: "lead_claimed",
      title: `${agent.name ?? agent.email} claimed ${lead.name ?? lead.phone}`,
      body: `Lead score: ${lead.aiScore ?? 0}/100`,
      leadId: lead.id,
    }).catch(() => {});
  }

  const otherAgents = members.filter(
    (m) => m.id !== agent.id && m.role !== "owner" && m.isActive && !m.deletedAt
  );
  const sentTo = existingMeta.claimSentToAgents as string[] | undefined;
  for (const other of otherAgents) {
    if (sentTo?.includes(other.id) && other.phone && (brokerage.twilioFromNumber || brokerage.twilioMessagingServiceSid)) {
      sendNotificationSms({
        purpose: "claim_lost",
        to: other.phone,
        body: `Lead ${lead.name ?? lead.phone} was claimed by ${agent.name ?? "another agent"}. No action needed.`,
        from: brokerage.twilioFromNumber ?? undefined,
        messagingServiceSid: brokerage.twilioMessagingServiceSid,
        brokerageId: brokerage.id,
        leadId: lead.id,
        recipientUserId: other.id,
      }).catch(() => {});
    }
  }

  // Send claiming agent the full handoff packet email (fire-and-forget).
  (async () => {
    if (!agent.email) return;
    try {
      const allMsgs = await db
        .select()
        .from(messages)
        .where(eq(messages.leadId, lead.id))
        .orderBy(asc(messages.createdAt));
      const packetLead = {
        id: lead.id,
        name: lead.name ?? "",
        phone: lead.phone,
        email: lead.email ?? "",
        status: lead.status,
        source: lead.source ?? "",
        assignedAgentId: agent.id,
        assignedToName: agent.name ?? undefined,
        brokerageId: lead.brokerageId,
        aiSummary: lead.aiSummary ?? null,
        intent: (lead.metadata as Record<string, unknown>)?.intent as string | null ?? null,
        area: lead.propertyInterest ?? null,
        timeline: lead.timeline ?? null,
        budget: lead.budget ?? null,
        ownershipState: "human_owned",
        metadata: (lead.metadata as Record<string, unknown>) ?? {},
        nbaAction: lead.nbaAction ?? null,
        nbaReason: lead.nbaReason ?? null,
        missingFields: (lead.missingFields as string[] | null) ?? [],
        riskLevel: lead.riskLevel ?? null,
        qualificationPct: lead.qualificationPct ?? null,
        qualificationSummary: (lead.qualificationSummary as string[] | null) ?? null,
        createdAt: lead.createdAt.toISOString(),
        updatedAt: lead.updatedAt.toISOString(),
      } as unknown as Lead;
      const packetMessages = allMsgs.map((m) => ({
        id: m.id,
        leadId: m.leadId,
        direction: m.direction,
        body: m.body,
        isAiGenerated: m.isAiGenerated ?? false,
        sentByUserId: m.sentByUserId ?? null,
        createdAt: m.createdAt.toISOString(),
      })) as Message[];
      const score = computeLeadScore(packetLead as Parameters<typeof computeLeadScore>[0]);
      const packet = buildHandoffPacket(packetLead, score, packetMessages, null);
      const handoffHtml = handoffPacketToEmailSection(packet);
      const link = appUrl(`/app/lead-link?id=${encodeURIComponent(lead.id)}`);
      const { renderEmailShell } = await import("@/lib/email/shell");
      const { formatPhone } = await import("@/lib/sms/formatters");
      const leadDisplayName = lead.name ?? formatPhone(lead.phone);
      const html = renderEmailShell({
        variant: "success",
        preheader: `You claimed ${leadDisplayName} — full handoff inside.`,
        headerLabel: "Lead Claimed",
        eyebrow: "You got it",
        title: leadDisplayName,
        subtitle: formatPhone(lead.phone),
        body: `
          <p style="margin: 0 0 16px; color: #475569; font-size: 14px;">You successfully claimed this lead. Here's everything you need to take it from here.</p>
          ${handoffHtml}
        `,
        cta: { label: "Open Lead", href: link },
        footer: { kind: "note", text: "LeadHandler.ai" },
      });
      const subject = `You claimed ${leadDisplayName}`;
      await sendEmail({
        to: agent.email,
        subject: subject.length > 60 ? subject.slice(0, 57) + "..." : subject,
        html,
        text: `You claimed ${leadDisplayName}. Open: ${link}`,
        replyTo: EMAIL_SUPPORT,
      });
    } catch (err) {
      console.warn("[claim] handoff email failed:", err instanceof Error ? err.message : err);
    }
  })().catch(() => {});

  return { claimed: true, leadId: lead.id, leadName: lead.name ?? lead.phone };
}
