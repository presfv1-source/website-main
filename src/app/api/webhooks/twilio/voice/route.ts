import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { rateLimitByIp } from "@/lib/rate-limit";
import {
  getLeadById,
  getUserById,
  logWebhookEvent,
  markWebhookProcessed,
} from "@/lib/db/queries";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import {
  verifyTwilioWebhook,
  claimCallEvent,
  twimlResponse,
  twimlSay,
} from "@/lib/twilio-webhook-helpers";
import { hasRetell } from "@/lib/config";
import { getRetellClient, getRetellAgentId, buildRetellDynamicVariables } from "@/lib/retell";
import { env } from "@/lib/env.mjs";
import { resolveBrokerageForTwilioInbound, summarizeTwilioRouteFailure } from "@/lib/twilio-inbound-routing";

const WEBHOOK_PATH = "/api/webhooks/twilio/voice";

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimitByIp(req, 120, 60_000);
    if (!rl.allowed) {
      console.warn("[twilio-voice] Rate limited");
      return new NextResponse(
        '<?xml version="1.0" encoding="UTF-8"?><Response><Say>We are experiencing high volume. Please try again later.</Say></Response>',
        { status: 200, headers: { "Content-Type": "text/xml" } }
      );
    }

    const formData = await req.formData();
    const params: Record<string, string> = {};
    formData.forEach((value, key) => {
      params[key] = value.toString();
    });

    const callSid = params.CallSid ?? "";
    const from = params.From ?? "";
    const to = params.To ?? "";
    const callStatus = params.CallStatus ?? "";

    console.log(`[voice-webhook] Inbound call from=${from} to=${to} status=${callStatus} sid=${callSid}`);

    const isValid = await verifyTwilioWebhook(req, WEBHOOK_PATH, params);
    if (!isValid) {
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>We're sorry, this call cannot be completed.</Say><Hangup/></Response>`);
    }

    const claimed = await claimCallEvent(callSid, "inbound");
    if (!claimed) {
      console.warn(`[voice-webhook] Duplicate call event sid=${callSid}`);
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>This call is already being processed.</Say><Hangup/></Response>`);
    }

    const event = await logWebhookEvent({
      source: "twilio",
      eventType: "voice.inbound",
      payload: params as unknown as Record<string, unknown>,
    });

    const route = await resolveBrokerageForTwilioInbound({
      to,
      from,
      requireConfiguredNumber: true,
      allowLeadPhoneFallback: false,
    });
    if (!route.ok || !route.brokerage) {
      console.error(`[voice-webhook] route_failed:${route.reason ?? "no_match"} for number ${to} — ${summarizeTwilioRouteFailure(route)}`);
      await markWebhookProcessed(event.id, `route_failed:${route.reason ?? "no_match"}`);
      return twimlResponse(
        `<?xml version="1.0" encoding="UTF-8"?><Response>${twimlSay("We're sorry, this number is not currently active. Please try again later.")}<Hangup/></Response>`
      );
    }
    const brokerage = route.brokerage;

    const { leadId: voiceLeadId } = await ingestLeadFromImport({
      brokerageId: brokerage.id,
      phone: from,
      source: "voice",
      sourceDetail: `inbound_call:${callSid}`,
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

    const isOptedOut = !!lead.optedOut;

    await db.insert(messages).values({
      leadId: lead.id,
      brokerageId: brokerage.id,
      direction: "inbound",
      body: isOptedOut
        ? `Inbound voice call (lead previously opted out of SMS)`
        : `Inbound voice call`,
      fromNumber: from,
      toNumber: to,
      twilioSid: callSid,
      isAiGenerated: false,
      metadata: {
        type: "voice.inbound",
        callId: callSid,
        callSid,
        callStatus,
        optedOut: isOptedOut,
      },
    });

    if (hasRetell) {
      try {
        const retell = getRetellClient();
        const customLlmAgentId = env.server.RETELL_CUSTOM_LLM_AGENT_ID;
        const agentId = customLlmAgentId || getRetellAgentId();
        const brokerageName = brokerage.name || "our brokerage";

        const isReturningLead = "_isReturning" in lead && lead._isReturning === true;

        let assignedAgent: { name?: string | null } | null = null;
        if (lead.assignedAgentId) {
          try {
            assignedAgent = await getUserById(lead.assignedAgentId);
          } catch (agentErr) {
            console.warn(`[voice-webhook] Could not fetch assigned agent:`, agentErr);
          }
        }

        const dynamicVars = buildRetellDynamicVariables(lead, brokerage, assignedAgent, isReturningLead);

        console.log(`[voice-webhook] Retell vars: returning=${isReturningLead} agent=${assignedAgent?.name ?? "none"} vars=${Object.keys(dynamicVars).length}`);

        const registerCallResponse = await retell.call.registerPhoneCall({
          agent_id: agentId,
          from_number: from,
          to_number: to,
          direction: "inbound",
          metadata: {
            leadId: lead.id,
            brokerageId: brokerage.id,
            brokerageName,
            callSid,
            isReturningLead,
            // The caller dialed US. Tag the call so the custom-LLM brain greets
            // like a receptionist ("thanks for calling") instead of using the
            // outbound follow-up opener. Outbound calls set direction:"outbound"
            // in placeOutboundVoiceCall.
            direction: "inbound",
            voiceSource: customLlmAgentId ? "retell_custom_llm" : "retell",
          },
          retell_llm_dynamic_variables: dynamicVars,
        });

        const retellCallId = registerCallResponse.call_id;

        console.log(`[voice-webhook] Retell call registered: retellCallId=${retellCallId} lead=${lead.id}`);

        await db.insert(messages).values({
          leadId: lead.id,
          brokerageId: brokerage.id,
          direction: "outbound",
          body: `AI voice agent answered the call`,
          fromNumber: to,
          toNumber: from,
          twilioSid: callSid,
          isAiGenerated: true,
          metadata: {
            type: "voice.outbound",
            callId: callSid,
            retellCallId,
            callSid,
          },
        });

        const sipUri = `sip:${retellCallId}@5t4n6j0wnrl.sip.livekit.cloud`;

        const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial>
    <Sip>${sipUri}</Sip>
  </Dial>
</Response>`;

        await markWebhookProcessed(event.id);
        console.log(`[voice-webhook] Transferring call to Retell SIP: ${sipUri}`);
        return twimlResponse(twiml);
      } catch (retellErr) {
        console.error(`[voice-webhook] Retell registration failed, falling back to TwiML:`, retellErr);
      }
    }

    const brokerageName = brokerage.name || "our brokerage";
    const greeting = `Thank you for calling ${brokerageName}. This is the AI assistant. I help match you with the right agent. How can I help you today?`;

    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${twimlSay(greeting)}
  <Gather input="speech" timeout="5" speechTimeout="auto" action="/api/webhooks/twilio/voice/gather" method="POST">
    ${twimlSay("Please tell me a bit about what you're looking for — are you buying, selling, or just exploring?")}
  </Gather>
  ${twimlSay("We didn't hear a response. Let me connect you with an agent.")}
  <Hangup/>
</Response>`;

    await markWebhookProcessed(event.id);

    console.log(`[voice-webhook] Responded to call from=${from} lead=${lead.id} brokerage=${brokerage.id}`);
    return twimlResponse(twiml);
  } catch (err) {
    console.error("[voice-webhook] Error:", err);
    return twimlResponse(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Say>We're experiencing a technical issue. Please try again later.</Say><Hangup/></Response>`
    );
  }
}
