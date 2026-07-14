import Retell from "retell-sdk";
import { createHmac, timingSafeEqual } from "crypto";
import { env } from "./env.mjs";

let _client: Retell | null = null;

export function getRetellClient(): Retell {
  if (!_client) {
    _client = new Retell({ apiKey: env.server.RETELL_API_KEY });
  }
  return _client;
}

export function getRetellAgentId(): string {
  return env.server.RETELL_AGENT_ID;
}

export function verifyRetellWebhookSignature(
  rawBody: string,
  apiKey: string,
  signature: string,
): boolean {
  const match = signature.match(/^v=(\d+),d=([a-f0-9]+)$/i);
  if (!match) return false;

  const timestamp = Number(match[1]);
  if (!Number.isFinite(timestamp)) return false;

  const fiveMinutesMs = 5 * 60 * 1000;
  if (Math.abs(Date.now() - timestamp) > fiveMinutesMs) return false;

  const expectedDigest = createHmac("sha256", apiKey)
    .update(`${rawBody}${timestamp}`)
    .digest("hex");

  const expected = Buffer.from(expectedDigest, "hex");
  const provided = Buffer.from(match[2], "hex");
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

export interface RetellCallResult {
  callId: string;
  agentId: string;
  callStatus: string;
  startTimestamp?: number;
  endTimestamp?: number;
  transcript?: string;
  disconnectionReason?: string;
  callAnalysis?: {
    call_summary?: string;
    user_sentiment?: string;
    custom_analysis_data?: Record<string, unknown>;
  };
  metadata?: Record<string, unknown>;
}

interface LeadRecord {
  id: string;
  name?: string | null;
  phone?: string | null;
  source?: string | null;
  sourceDetail?: string | null;
  status?: string | null;
  aiScore?: number | null;
  aiSummary?: string | null;
  budget?: string | null;
  timeline?: string | null;
  propertyInterest?: string | null;
  assignedAgentId?: string | null;
  firstContactAt?: Date | null;
  metadata?: Record<string, unknown> | null;
}

interface BrokerageRecord {
  id: string;
  name?: string | null;
  marketArea?: string | null;
  specialties?: string | null;
}

interface AgentRecord {
  name?: string | null;
}

export function buildRetellDynamicVariables(
  lead: LeadRecord,
  brokerage: BrokerageRecord,
  agent: AgentRecord | null,
  isReturningLead: boolean,
): Record<string, string> {
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;

  const hasName = !!lead.name && lead.name.trim().length > 0;

  const vars: Record<string, string> = {
    assistant_name: "an assistant",
    brokerage_name: brokerage.name || "our brokerage",
    agent_name: "one of our agents",
    lead_name: hasName ? lead.name! : "unknown",
    has_lead_name: hasName ? "yes" : "no",
    lead_source: lead.source || "phone call",
    inquiry_type: isReturningLead
      ? (meta.voiceIntent as string) || mapIntent(lead.propertyInterest) || ""
      : "",
    property_address: (meta.propertyAddress as string) || "none",
    property_context: buildPropertyContext(brokerage, lead, isReturningLead) || "none",
    preferred_area: lead.propertyInterest || brokerage.marketArea || "unknown",
    price_range: lead.budget || "unknown",
    timeline_hint: lead.timeline || "unknown",
    crm_notes: buildCrmNotes(lead, isReturningLead) || "none",
  };

  return vars;
}

function mapIntent(propertyInterest: string | null | undefined): string {
  if (!propertyInterest) return "";
  const lower = propertyInterest.toLowerCase();
  if (lower.includes("buy") || lower.includes("purchase")) return "buyer";
  if (lower.includes("sell") || lower.includes("list")) return "seller";
  return "";
}

function buildPropertyContext(
  brokerage: BrokerageRecord,
  lead: LeadRecord,
  isReturning: boolean,
): string {
  const parts: string[] = [];
  if (isReturning && lead.propertyInterest) {
    parts.push(`Previously interested in: ${lead.propertyInterest}`);
  }
  if (brokerage.specialties) parts.push(`Brokerage specialties: ${brokerage.specialties}`);
  if (brokerage.marketArea) parts.push(`Market area: ${brokerage.marketArea}`);
  return parts.join(". ");
}

function buildCrmNotes(lead: LeadRecord, isReturning: boolean): string {
  if (!isReturning) return "";
  const parts: string[] = [];
  if (lead.aiSummary) parts.push(lead.aiSummary);
  const meta = (lead.metadata ?? {}) as Record<string, unknown>;
  if (meta.commitmentDetail) parts.push(`Commitment: ${meta.commitmentDetail}`);
  if (lead.budget) parts.push(`Budget: ${lead.budget}`);
  if (lead.timeline) parts.push(`Timeline: ${lead.timeline}`);
  if (lead.aiScore) parts.push(`AI Score: ${lead.aiScore}/100`);
  return parts.join(" | ").slice(0, 500);
}

export interface ExtractedLeadData {
  area: string | null;
  budget: string | null;
  timeline: string | null;
  intent: "buyer" | "seller" | "both" | "other";
  commitmentDetail: string | null;
  propertyAddress?: string;
}

export function extractLeadDataFromTranscript(transcript: string): ExtractedLeadData {
  const lower = transcript.toLowerCase();

  let intent: "buyer" | "seller" | "both" | "other" = "other";
  const buySignals = ["buy", "buying", "purchase", "looking for a home", "house", "condo", "move in", "relocating"];
  const sellSignals = ["sell", "selling", "list", "listing", "market"];
  const hasBuy = buySignals.some((s) => lower.includes(s));
  const hasSell = sellSignals.some((s) => lower.includes(s));
  if (hasBuy && hasSell) intent = "both";
  else if (hasSell) intent = "seller";
  else if (hasBuy) intent = "buyer";

  let area: string | null = null;
  const areaMatch = transcript.match(/(?:in|around|near|looking at)\s+([A-Za-z\s]+?)(?:\s*,|\s+area|\s+and|\s+around|\.|$)/i);
  if (areaMatch) area = areaMatch[1].trim();

  let budget: string | null = null;
  const budgetRange = transcript.match(/\$?\s*(\d[\d,]*)\s*(?:k|thousand|to|-)\s*\$?\s*(\d[\d,]*)\s*(?:k|thousand)?/i);
  if (budgetRange) {
    const low = budgetRange[1].replace(/,/g, "");
    const high = budgetRange[2].replace(/,/g, "");
    const lowNum = low.length <= 3 ? parseInt(low) * 1000 : parseInt(low);
    const highNum = high.length <= 3 ? parseInt(high) * 1000 : parseInt(high);
    budget = `$${lowNum.toLocaleString()}-$${highNum.toLocaleString()}`;
  } else {
    const single = transcript.match(/\$\s*(\d[\d,]*)\s*(?:k|thousand)?/i);
    if (single) {
      const val = single[1].replace(/,/g, "");
      const num = val.length <= 3 ? parseInt(val) * 1000 : parseInt(val);
      budget = `~$${num.toLocaleString()}`;
    }
  }

  let timeline: string | null = null;
  const timeMatch = transcript.match(/(\d+)\s*(?:days?|weeks?|months?|years?)/i);
  if (timeMatch) {
    timeline = timeMatch[0];
  } else if (lower.includes("soon") || lower.includes("asap") || lower.includes("right away")) {
    timeline = "ASAP";
  } else if (lower.includes("next year") || lower.includes("just looking")) {
    timeline = "6+ months";
  }

  let commitmentDetail: string | null = null;
  const hasScheduleContext = /(?:book|schedule|set\s*up|appointment|consult|call\s*(?:you|back|me|at|on|tomorrow)|have\s+(?:someone|them|an agent)\s+call)/i.test(transcript);

  if (hasScheduleContext) {
    const specificTime = transcript.match(/(?:at|for)\s+(\d{1,2})\s*(?::\d{2})?\s*(?:am|pm|a\.m|p\.m)/i);
    const specificDay = transcript.match(/(?:on|this|next|tomorrow)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow)/i);

    if (specificTime) {
      const dayPart = specificDay ? ` ${specificDay[1]}` : " tomorrow";
      commitmentDetail = `Consult booked:${dayPart} at ${specificTime[0].replace(/^(?:at|for)\s+/i, "")}`;
    } else if (specificDay) {
      commitmentDetail = `Consult requested: ${specificDay[1]}`;
    } else if (/(?:call me back|have (?:someone|them|an agent) call|give me a call|reach out to me)/i.test(transcript)) {
      commitmentDetail = "Requested agent callback";
    } else if (/(?:yes|sure|sounds good|that works|let'?s do it|perfect)\s*[.!,]?\s*$/i.test(lower) && hasScheduleContext) {
      commitmentDetail = "Agreed to agent callback";
    }
  }

  return { area, budget, timeline, intent, commitmentDetail };
}
