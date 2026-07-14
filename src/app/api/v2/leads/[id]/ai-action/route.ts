import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireAuth, requireRole, requireAgentLeadAccess } from "@/lib/guards";
import { getLeadWithMessages, getBrokerageById } from "@/lib/db/queries";
import { buildPersonality, generateDraft } from "@/lib/llm";
import type { BrokerageAiConfig } from "@/lib/llm";
import { db } from "@/lib/db";
import { overrideLogs } from "@/lib/db/schema";

type ActionType = "auto" | "re_engage" | "ask_missing" | "draft_opener";
type ResolvedAction = "re_engage" | "ask_missing" | "commit" | "draft_opener";

interface LeadShape {
  name?: string | null;
  status?: string | null;
  budget?: string | null;
  timeline?: string | null;
  area?: string | null;
  intent?: string | null;
  aiSummary?: string | null;
  missingFields?: string[] | null;
  nbaAction?: string | null;
  nbaReason?: string | null;
}

interface MessageShape {
  direction: string;
  body: string;
  createdAt?: Date | string | null;
}

function decideAuto(lead: LeadShape, messages: MessageShape[]): ResolvedAction {
  const last = messages[messages.length - 1];
  const lastFromLead = last?.direction === "inbound";
  const lastTs = last?.createdAt ? new Date(last.createdAt).getTime() : 0;
  const hoursSinceLast = lastTs ? (Date.now() - lastTs) / (1000 * 60 * 60) : Infinity;

  const missing = (lead.missingFields ?? []).filter(Boolean);
  const status = (lead.status ?? "").toLowerCase();
  const isQualified = status === "qualified" || status === "handed_off" || status === "committed";

  if (!lastFromLead && hoursSinceLast >= 4) return "re_engage";
  if (isQualified) return "commit";
  if (missing.length > 0) return "ask_missing";
  if (lastFromLead) return "ask_missing";
  return "re_engage";
}

function buildPrompt(action: ResolvedAction, lead: LeadShape, history: string): string {
  const name = lead.name ?? "the lead";
  const known = [
    lead.intent ? `intent: ${lead.intent}` : null,
    lead.area ? `area: ${lead.area}` : null,
    lead.budget ? `budget: ${lead.budget}` : null,
    lead.timeline ? `timeline: ${lead.timeline}` : null,
  ]
    .filter(Boolean)
    .join(", ") || "nothing confirmed yet";
  const missingList = (lead.missingFields ?? []).filter(Boolean).join(", ") || "(none flagged)";

  const sharedContext = `Lead first name: ${name}
What we know: ${known}
Missing fields: ${missingList}
AI summary: ${lead.aiSummary ?? "none"}

Recent conversation (oldest first):
${history || "(no messages yet)"}`;

  if (action === "re_engage") {
    return `${sharedContext}

TASK: This lead has gone quiet. Draft ONE short re-engagement SMS that gently restarts the conversation. Reference something specific they shared (area, timeline, etc.) so it doesn't feel templated. End with a single easy question. Under 160 chars.

Output the message text ONLY. No JSON, no quotes, no labels, no preamble. Just the text of the SMS.`;
  }

  if (action === "ask_missing") {
    const target = (lead.missingFields ?? []).filter(Boolean)[0] ?? "the most useful next field";
    return `${sharedContext}

TASK: Draft ONE short SMS that naturally asks the lead about "${target}". Acknowledge what they already shared if relevant, then ask one question. Under 160 chars.

Output the message text ONLY. No JSON, no quotes, no labels, no preamble. Just the text of the SMS.`;
  }

  if (action === "commit") {
    return `${sharedContext}

TASK: This lead is qualified. Draft ONE short SMS that secures a concrete next step: a specific time today/tomorrow for a call, or asks the best window in the next 24 hours. Sound calm and confident, not pushy. Under 160 chars.

Output the message text ONLY. No JSON, no quotes, no labels, no preamble. Just the text of the SMS.`;
  }

  // draft_opener
  return `${sharedContext}

TASK: Write a suggested first-contact opener the AGENT (a real human) will send to this lead. Personal, warm, references something specific, ends with an easy question. Under 200 chars.

Output the message text ONLY. No JSON, no quotes, no labels, no preamble. Just the text of the message.`;
}

function stripJsonWrapper(raw: string): string {
  let text = (raw ?? "").trim();
  // Strip ``` fences
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  // If it parses as JSON with a known text field, extract it
  if (text.startsWith("{") && text.endsWith("}")) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      const candidate =
        (typeof obj.reply === "string" && obj.reply) ||
        (typeof obj.message === "string" && obj.message) ||
        (typeof obj.text === "string" && obj.text) ||
        (typeof obj.body === "string" && obj.body) ||
        "";
      if (candidate) return candidate.trim();
    } catch {
      // fall through
    }
  }
  // Strip surrounding straight or smart quotes
  text = text.replace(/^["'\u201C\u2018]+|["'\u201D\u2019]+$/g, "").trim();
  return text;
}

function labelFor(action: ResolvedAction): string {
  if (action === "re_engage") return "Re-engagement";
  if (action === "ask_missing") return "Qualification follow-up";
  if (action === "commit") return "Commit to next step";
  return "Agent opener";
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getSession();
    const deny = requireAuth(session);
    if (deny) return deny;

    const roleDeny = requireRole(session, "broker");
    if (roleDeny) return roleDeny;

    const { id } = await params;
    const leadWithMessages = await getLeadWithMessages(id);
    if (!leadWithMessages) {
      return NextResponse.json({ success: false, error: "Lead not found" }, { status: 404 });
    }

    const accessDeny = requireAgentLeadAccess(leadWithMessages, session!);
    if (accessDeny) return accessDeny;

    const body = (await req.json().catch(() => ({}))) as { actionType?: ActionType };
    const requested: ActionType = body?.actionType ?? "auto";
    if (!["auto", "re_engage", "ask_missing", "draft_opener"].includes(requested)) {
      return NextResponse.json(
        { success: false, error: "Invalid actionType" },
        { status: 400 },
      );
    }

    const messages = (leadWithMessages.messages ?? []) as MessageShape[];
    const recent = messages.slice(-10);
    const conversationHistory = recent
      .map((m) => `[${m.direction === "inbound" ? "LEAD" : "AGENT"}] ${m.body}`)
      .join("\n");

    const resolved: ResolvedAction =
      requested === "auto"
        ? decideAuto(leadWithMessages as LeadShape, recent)
        : (requested as ResolvedAction);

    const brokerage = await getBrokerageById(leadWithMessages.brokerageId);
    const brokerageConfig: BrokerageAiConfig = {
      name: brokerage?.name,
      aiProvider: brokerage?.aiProvider,
      aiModel: brokerage?.aiModel,
      aiSystemPrompt: brokerage?.aiSystemPrompt,
      conversationStyle: brokerage?.conversationStyle,
    };

    // Voice-only system prompt (NO JSON output rule)
    const personality = buildPersonality(brokerageConfig);
    const systemPrompt = `${personality}

OUTPUT FORMAT FOR THIS TASK:
Return only the SMS text. Do not return JSON. Do not include "reply:" or any label. Do not wrap in quotes or code fences. Plain text only.`;

    const userPrompt = buildPrompt(resolved, leadWithMessages as LeadShape, conversationHistory);

    const raw = await generateDraft({ systemPrompt, userPrompt, brokerageConfig });
    const previewText = stripJsonWrapper(raw);

    const nbaActionCurrent = leadWithMessages.nbaAction;
    const blockedByNba = nbaActionCurrent === "hold" || nbaActionCurrent === "await_agent_response";
    if (blockedByNba) {
      db.insert(overrideLogs)
        .values({
          leadId: id,
          brokerageId: leadWithMessages.brokerageId,
          userId: session!.dbUserId ?? null,
          overriddenNbaAction: nbaActionCurrent ?? null,
          overriddenNbaReason: leadWithMessages.nbaReason ?? null,
          humanAction: "ai_action_vs_nba",
          humanActionDetail: `Broker triggered AI action "${resolved}" while NBA=${nbaActionCurrent}`,
          playbookId: leadWithMessages.playbookId ?? null,
          leadSource: leadWithMessages.source ?? null,
        })
        .catch(() => {});
    }

    return NextResponse.json({
      success: true,
      data: {
        previewText,
        resolvedAction: resolved,
        resolvedLabel: labelFor(resolved),
      },
    });
  } catch (err) {
    console.error("[ai-action POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
