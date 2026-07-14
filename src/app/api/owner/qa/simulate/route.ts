import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import {
  generateReplyAndExtract,
  type BrokerageAiConfig,
  type LlmResult,
} from "@/lib/llm";
import { computeLeadScore, shouldTriggerHumanReview } from "@/lib/pipeline/scoring";
import { deriveProductionDecision } from "@/lib/pipeline/decision";
import type { Lead, Message } from "@/lib/types";

interface QaMessage {
  role: "lead" | "agent";
  text: string;
}

interface QaRequestBody {
  leadType: "buyer" | "seller";
  messages: QaMessage[];
  brokerageConfig?: {
    name?: string;
    market?: string;
    timezone?: string;
    specialties?: string;
    conversationStyle?: string;
  };
  knownFields?: Record<string, string | null>;
}

function buildSimulatedLead(
  leadType: string,
  known?: Record<string, string | null>
): Lead & { metadata: Record<string, unknown>; propertyInterest?: string } {
  return {
    id: "qa-simulated",
    name: known?.buyer_name || "Unknown",
    phone: "+10000000000",
    email: "",
    status: "new",
    source: "qa-test",
    intent: known?.intent ?? (leadType === "seller" ? "selling" : undefined),
    area: known?.location ?? null,
    budget: known?.budget ?? null,
    timeline: known?.timeline ?? null,
    propertyInterest: known?.property ?? known?.property_address ?? undefined,
    metadata: {
      financing: known?.financing ?? undefined,
      has_agent: known?.has_agent ?? undefined,
      motivation: known?.motivation ?? undefined,
      property_address: known?.property_address ?? undefined,
      price_expectation: known?.price_expectation ?? undefined,
      listing_timeline: known?.listing_timeline ?? undefined,
    },
  };
}

function mergeExtractedIntoKnown(
  existing: Record<string, string | null>,
  extracted: LlmResult["extracted"]
): Record<string, string | null> {
  const merged = { ...existing };
  if (extracted.intent && extracted.intent !== "unknown") merged.intent = extracted.intent;
  if (extracted.name) merged.buyer_name = extracted.name;
  if (extracted.area) merged.location = extracted.area;
  if (extracted.budget) merged.budget = extracted.budget;
  if (extracted.timeline) merged.timeline = extracted.timeline;
  if (extracted.financing) merged.financing = extracted.financing;
  if (extracted.has_agent) merged.has_agent = extracted.has_agent;
  if (extracted.property) merged.property = extracted.property;
  if (extracted.motivation) merged.motivation = extracted.motivation;
  if (extracted.property_address) merged.property_address = extracted.property_address;
  if (extracted.price_expectation) merged.price_expectation = extracted.price_expectation;
  if (extracted.listing_timeline) merged.listing_timeline = extracted.listing_timeline;
  return merged;
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  let body: QaRequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { leadType, messages, brokerageConfig, knownFields } = body;

  if (!leadType || !messages || !Array.isArray(messages) || messages.length === 0) {
    return NextResponse.json(
      { success: false, error: "leadType and at least one message required" },
      { status: 400 }
    );
  }

  const aiConfig: BrokerageAiConfig = {
    name: brokerageConfig?.name || "Test Brokerage",
    market: brokerageConfig?.market || null,
    timezone: brokerageConfig?.timezone || null,
    specialties: brokerageConfig?.specialties || null,
    conversationStyle: brokerageConfig?.conversationStyle || "conversational",
  };

  const simulatedLead = buildSimulatedLead(leadType, knownFields ?? {});

  const typedMessages: Message[] = messages.map((m, i) => ({
    id: `qa-msg-${i}`,
    direction: m.role === "lead" ? ("inbound" as const) : ("outbound" as const),
    body: m.text,
    createdAt: new Date(Date.now() - (messages.length - i) * 60000).toISOString(),
    leadId: "qa-simulated",
  }));

  try {
    const llmResult = await generateReplyAndExtract({
      lead: simulatedLead,
      messages: typedMessages,
      brokerageConfig: aiConfig,
    });

    const updatedKnown = mergeExtractedIntoKnown(knownFields ?? {}, llmResult.extracted);
    const scoreLead = buildSimulatedLead(leadType, updatedKnown);
    const score = computeLeadScore(scoreLead);

    const inboundCount = messages.filter((m) => m.role === "lead").length;
    const humanReviewCheck = shouldTriggerHumanReview(scoreLead, score, inboundCount);

    const decision = deriveProductionDecision(llmResult, score, humanReviewCheck);

    return NextResponse.json({
      success: true,
      data: {
        replyText: llmResult.replyText,
        extracted: llmResult.extracted,
        isQualified: llmResult.isQualified,
        needsHuman: llmResult.needsHuman,
        humanReason: llmResult.humanReason,
        summary: llmResult.summary,
        qualificationState: decision.qualificationState,
        pipelineAction: decision.pipelineAction,
        score: {
          total: score.total,
          confidence: score.confidence,
          intentType: score.intentType,
          components: score.components,
          hardGatesPassed: score.hardGatesPassed,
          hardGates: score.hardGates,
          reasonCodes: score.reasonCodes,
          missingFields: score.missingFields,
        },
        humanReview: {
          trigger: humanReviewCheck.trigger,
          reason: humanReviewCheck.reason,
        },
        routeResult: decision.routeResult,
        knownFields: updatedKnown,
      },
    });
  } catch (err) {
    console.error("[qa] Simulation error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
