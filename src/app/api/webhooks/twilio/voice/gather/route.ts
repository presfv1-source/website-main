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

const WEBHOOK_PATH = "/api/webhooks/twilio/voice/gather";

function classifySpeechIntent(speech: string): {
  type: "buyer" | "seller" | "both" | "other";
  keywords: string[];
} {
  const lower = speech.toLowerCase();
  const buyKeywords = ["buy", "buying", "purchase", "looking for", "home", "house", "condo", "property", "move in", "relocating"];
  const sellKeywords = ["sell", "selling", "list", "listing", "market", "putting on the market"];

  const foundBuy = buyKeywords.filter((k) => lower.includes(k));
  const foundSell = sellKeywords.filter((k) => lower.includes(k));

  if (foundBuy.length > 0 && foundSell.length > 0) return { type: "both", keywords: [...foundBuy, ...foundSell] };
  if (foundSell.length > 0) return { type: "seller", keywords: foundSell };
  if (foundBuy.length > 0) return { type: "buyer", keywords: foundBuy };
  return { type: "other", keywords: [] };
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

    console.log(`[voice-gather] from=${from} speech="${speechResult}" confidence=${confidence}`);

    const isValid = await verifyTwilioWebhook(req, WEBHOOK_PATH, params);
    if (!isValid) {
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>Call cannot be verified.</Say><Hangup/></Response>`);
    }

    const claimed = await claimCallEvent(callSid, "gather");
    if (!claimed) {
      console.warn(`[voice-gather] Duplicate gather event sid=${callSid}`);
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>Your response has already been recorded.</Say><Hangup/></Response>`);
    }

    const event = await logWebhookEvent({
      source: "twilio",
      eventType: "voice.gather",
      payload: params as unknown as Record<string, unknown>,
    });

    const route = await resolveBrokerageForTwilioInbound({
      to,
      from,
      requireConfiguredNumber: true,
      allowLeadPhoneFallback: false,
    });
    if (!route.ok || !route.brokerage) {
      console.error(`[voice-gather] route_failed:${route.reason ?? "no_match"} for number ${to} — ${summarizeTwilioRouteFailure(route)}`);
      await markWebhookProcessed(event.id, `route_failed:${route.reason ?? "no_match"}`);
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>This number is not active.</Say><Hangup/></Response>`);
    }
    const brokerage = route.brokerage;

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
      },
    });

    const intent = classifySpeechIntent(speechResult);

    const qualificationQuestions: Record<string, string> = {
      buyer: "Great — I can help with that. What area are you looking in, and do you have a budget range in mind?",
      seller: "Got it — I can help connect you with a listing specialist. What's the address of the property you're looking to sell?",
      both: "Got it — sounds like you're buying and selling. Let's start with the purchase. What area are you looking in?",
      other: "I'd love to help. Are you looking to buy a home, sell a property, or something else?",
    };

    const followUp = qualificationQuestions[intent.type];

    await updateLead(lead.id, {
      status: "qualifying",
      metadata: {
        ...(lead.metadata as Record<string, unknown> || {}),
        voiceIntent: intent.type,
        voiceKeywords: intent.keywords,
        lastSpeechResult: speechResult,
        lastSpeechConfidence: confidence,
      },
    });

    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" timeout="5" speechTimeout="auto" action="/api/webhooks/twilio/voice/qualify" method="POST">
    ${twimlSay(followUp)}
  </Gather>
  ${twimlSay("I didn't catch that. Let me connect you with an agent who can help.")}
  <Hangup/>
</Response>`;

    await markWebhookProcessed(event.id);

    console.log(`[voice-gather] Classified intent=${intent.type} lead=${lead.id}`);
    return twimlResponse(twiml);
  } catch (err) {
    console.error("[voice-gather] Error:", err);
    return twimlResponse(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Say>We're experiencing a technical issue. Please try again later.</Say><Hangup/></Response>`
    );
  }
}
