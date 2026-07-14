import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import {
  getLeadById,
  logWebhookEvent,
  markWebhookProcessed,
  updateLead,
} from "@/lib/db/queries";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import {
  verifyTwilioWebhook,
  claimCallEvent,
  twimlResponse,
  twimlSay,
} from "@/lib/twilio-webhook-helpers";
import { resolveBrokerageForTwilioInbound, summarizeTwilioRouteFailure } from "@/lib/twilio-inbound-routing";

const WEBHOOK_PATH = "/api/webhooks/twilio/voice/qualify";

function extractQualificationData(speech: string): Record<string, string | null> {
  let area: string | null = null;
  const areaPatterns = [
    /(?:in|around|near|looking at)\s+([a-z\s]+?)(?:\s*,|\s+area|\s+and|\s+around|\.|$)/i,
  ];
  for (const p of areaPatterns) {
    const m = speech.match(p);
    if (m) { area = m[1].trim(); break; }
  }

  let budget: string | null = null;
  const budgetMatch = speech.match(/\$?\s*(\d[\d,]*)\s*(?:k|thousand|to|\-)\s*\$?\s*(\d[\d,]*)\s*(?:k|thousand)?/i);
  if (budgetMatch) {
    const low = budgetMatch[1].replace(/,/g, "");
    const high = budgetMatch[2].replace(/,/g, "");
    const lowNum = low.length <= 3 ? parseInt(low) * 1000 : parseInt(low);
    const highNum = high.length <= 3 ? parseInt(high) * 1000 : parseInt(high);
    budget = `$${lowNum.toLocaleString()}-$${highNum.toLocaleString()}`;
  } else {
    const singleBudget = speech.match(/\$?\s*(\d[\d,]*)\s*(?:k|thousand)?/i);
    if (singleBudget) {
      const val = singleBudget[1].replace(/,/g, "");
      const num = val.length <= 3 ? parseInt(val) * 1000 : parseInt(val);
      budget = `~$${num.toLocaleString()}`;
    }
  }

  let timeline: string | null = null;
  const timelineMatch = speech.match(/(\d+)\s*(?:days?|weeks?|months?|years?)/i);
  if (timelineMatch) {
    timeline = timelineMatch[0];
  } else {
    const lower = speech.toLowerCase();
    if (lower.includes("soon") || lower.includes("asap") || lower.includes("right away") || lower.includes("immediately")) {
      timeline = "ASAP";
    } else if (lower.includes("next year") || lower.includes("not in a rush") || lower.includes("just looking")) {
      timeline = "6+ months";
    }
  }

  return { area, budget, timeline };
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const params: Record<string, string> = {};
    formData.forEach((value, key) => {
      params[key] = value.toString();
    });

    const callSid = params.CallSid ?? "";
    const from = params.From ?? "";
    const to = params.To ?? "";
    const speechResult = params.SpeechResult ?? "";
    const confidence = params.Confidence ?? "";

    console.log(`[voice-qualify] from=${from} speech="${speechResult}" confidence=${confidence}`);

    const isValid = await verifyTwilioWebhook(req, WEBHOOK_PATH, params);
    if (!isValid) {
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>Call cannot be verified.</Say><Hangup/></Response>`);
    }

    const claimed = await claimCallEvent(callSid, "qualify");
    if (!claimed) {
      console.warn(`[voice-qualify] Duplicate qualify event sid=${callSid}`);
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>Your response has already been recorded.</Say><Hangup/></Response>`);
    }

    const event = await logWebhookEvent({
      source: "twilio",
      eventType: "voice.qualify",
      payload: params as unknown as Record<string, unknown>,
    });

    const route = await resolveBrokerageForTwilioInbound({
      to,
      from,
      requireConfiguredNumber: true,
      allowLeadPhoneFallback: false,
    });
    if (!route.ok || !route.brokerage) {
      console.error(`[voice-qualify] route_failed:${route.reason ?? "no_match"} for number ${to} — ${summarizeTwilioRouteFailure(route)}`);
      await markWebhookProcessed(event.id, `route_failed:${route.reason ?? "no_match"}`);
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>This number is not active.</Say><Hangup/></Response>`);
    }
    const brokerage = route.brokerage;

    if (brokerage.messagingPaused) {
      console.warn(`[voice-qualify] Brokerage ${brokerage.id} messaging paused — skipping qualification`);
      return twimlResponse(
        `<?xml version="1.0" encoding="UTF-8"?><Response>${twimlSay("Thank you for your interest. An agent will reach out to you shortly. Goodbye!")}<Hangup/></Response>`
      );
    }

    const { leadId: voiceLeadId } = await ingestLeadFromImport({
      brokerageId: brokerage.id,
      phone: from,
      source: "voice",
      consentStatus: "implied",
      consentSource: "voice_inbound",
      phoneDedupScope: "global",
      triggerAi: false,
    });
    const lead = await getLeadById(voiceLeadId);
    if (!lead) {
      await markWebhookProcessed(event.id, "lead_not_found_after_ingest");
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`);
    }

    await db.insert(messages).values({
      leadId: lead.id,
      brokerageId: brokerage.id,
      direction: "inbound",
      body: `[Voice Transcript] ${speechResult}`,
      fromNumber: from,
      toNumber: to,
      twilioSid: callSid,
      isAiGenerated: false,
      metadata: {
        type: "voice_transcript",
        callSid,
        confidence,
        speechResult,
        stage: "qualification",
      },
    });

    const extracted = extractQualificationData(speechResult);
    const existingMeta = (lead.metadata as Record<string, unknown>) || {};
    const voiceIntent = (existingMeta.voiceIntent as string) || "buyer";

    const summaryParts: string[] = [];
    if (voiceIntent === "buyer" || voiceIntent === "both") summaryParts.push("Buyer");
    if (voiceIntent === "seller" || voiceIntent === "both") summaryParts.push("Seller");
    if (extracted.area) summaryParts.push(`Area: ${extracted.area}`);
    if (extracted.budget) summaryParts.push(`Budget: ${extracted.budget}`);
    if (extracted.timeline) summaryParts.push(`Timeline: ${extracted.timeline}`);

    const summary = summaryParts.length > 0
      ? summaryParts.join(" | ")
      : `Voice inquiry — ${speechResult.slice(0, 120)}`;

    await updateLead(lead.id, {
      status: "qualified",
      aiSummary: summary,
      budget: extracted.budget ?? undefined,
      timeline: extracted.timeline ?? undefined,
      propertyInterest: extracted.area ?? undefined,
      metadata: {
        ...existingMeta,
        voiceQualificationSpeech: speechResult,
        voiceQualificationConfidence: confidence,
        extractedArea: extracted.area,
        extractedBudget: extracted.budget,
        extractedTimeline: extracted.timeline,
      },
    });

    const areaPart = extracted.area ? ` in ${extracted.area}` : "";
    const budgetPart = extracted.budget ? `, around ${extracted.budget}` : "";
    const timelinePart = extracted.timeline ? `, with a ${extracted.timeline} timeline` : "";

    const commitmentScript = `Got it — so you're looking${areaPart}${budgetPart}${timelinePart}. The best next step is a quick 15-minute consult with the agent who handles that area. I can help set that up right now. Would tomorrow at 11 AM or 2 PM work better for you?`;

    await db.insert(messages).values({
      leadId: lead.id,
      brokerageId: brokerage.id,
      direction: "outbound",
      body: `[Voice AI Response] ${commitmentScript}`,
      fromNumber: to,
      toNumber: from,
      twilioSid: callSid,
      isAiGenerated: true,
      metadata: {
        type: "voice_ai_response",
        callSid,
        stage: "post_qualification_commitment",
      },
    });

    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Pause length="1"/>
  ${twimlSay(commitmentScript)}
  <Gather input="speech" timeout="5" speechTimeout="auto" action="/api/webhooks/twilio/voice/commit" method="POST">
    ${twimlSay("Just let me know what works best for you.")}
  </Gather>
  ${twimlSay("No worries — your information has been saved and an agent will reach out shortly. Thank you for calling!")}
  <Hangup/>
</Response>`;

    await markWebhookProcessed(event.id);

    console.log(`[voice-qualify] Qualified lead=${lead.id} summary="${summary}"`);
    return twimlResponse(twiml);
  } catch (err) {
    console.error("[voice-qualify] Error:", err);
    return twimlResponse(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Say>We're experiencing a technical issue. An agent will follow up with you shortly. Thank you for calling.</Say><Hangup/></Response>`
    );
  }
}
