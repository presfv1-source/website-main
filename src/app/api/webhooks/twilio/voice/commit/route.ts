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
import { routeLead } from "@/lib/pipeline/routing";
import {
  verifyTwilioWebhook,
  claimCallEvent,
  twimlResponse,
  twimlSay,
} from "@/lib/twilio-webhook-helpers";
import { parseSchedulingIntent } from "@/lib/commitment/scheduling-parser";
import { formatSlotForSms } from "@/lib/commitment/business-hours";
import { resolveBrokerageForTwilioInbound, summarizeTwilioRouteFailure } from "@/lib/twilio-inbound-routing";

const WEBHOOK_PATH = "/api/webhooks/twilio/voice/commit";

interface VoiceIntent {
  /** True when the lead said something that means "yes, schedule me." */
  committed: boolean;
  /** True when the lead has clearly declined / wants out. */
  declined: boolean;
  /** ISO of the resolved slot if we got one, else undefined. */
  slotIso?: string;
  /** Human-readable preferred time for the spoken response. */
  preferredTime: string;
  /** True when we couldn't decide ("can they call my mom?", silence). */
  unknown: boolean;
}

/**
 * Voice-side wrapper around `parseSchedulingIntent`. Maps the parser's
 * structured output onto the booleans the existing TwiML flow already
 * understands, while preserving honest "callback_window" language.
 */
function parseVoiceIntent(speech: string, tz: string): VoiceIntent {
  const text = (speech ?? "").trim();
  if (!text) {
    return { committed: false, declined: false, preferredTime: "", unknown: true };
  }
  const lower = text.toLowerCase();

  // Hard decline first — keep behavior compatible with the previous handler.
  if (/\b(no|not interested|don't|do not|maybe later|stop calling|leave me alone)\b/i.test(lower) && !/\bnot\s+(today|tomorrow|wed|thu|fri|mon|tue|sat|sun)\b/i.test(lower)) {
    return { committed: false, declined: true, preferredTime: "", unknown: false };
  }

  const intent = parseSchedulingIntent(text, { tz });

  // Contradiction → never auto-commit. Park for human review immediately.
  if (intent.kind === "contradiction") {
    return { committed: false, declined: false, preferredTime: text.slice(0, 80), unknown: true };
  }

  if (intent.kind === "specific" || (intent.kind === "third_party" && intent.at)) {
    const at = (intent as { at: string }).at;
    return {
      committed: true,
      declined: false,
      slotIso: at,
      preferredTime: formatSlotForSms(new Date(at), tz),
      unknown: false,
    };
  }
  if (intent.kind === "vague") {
    const label = intent.day
      ? `${intent.hint.replace("_", " ")} on ${formatSlotForSms(new Date(intent.day), tz).split(" at ")[0]}`
      : intent.hint.replace("_", " ");
    return { committed: true, declined: false, preferredTime: label, unknown: false };
  }
  if (/\b(sure|yes|yeah|yep|ok|okay|sounds good|that works|works for me)\b/i.test(lower)) {
    return { committed: true, declined: false, preferredTime: "", unknown: false };
  }

  // Negative window or third-party-without-time → still a soft "yes, schedule"
  // signal but with no concrete slot. Treat as committed-but-vague; downstream
  // will create a callback_window task.
  if (intent.kind === "negative_window" || intent.kind === "third_party") {
    return { committed: true, declined: false, preferredTime: text.slice(0, 80), unknown: false };
  }

  // Truly unknown → escalate to human review.
  return { committed: false, declined: false, preferredTime: text.slice(0, 80), unknown: true };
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

    console.log(`[voice-commit] from=${from} speech="${speechResult}" confidence=${confidence}`);

    const isValid = await verifyTwilioWebhook(req, WEBHOOK_PATH, params);
    if (!isValid) {
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>Call cannot be verified.</Say><Hangup/></Response>`);
    }

    const claimed = await claimCallEvent(callSid, "commit");
    if (!claimed) {
      console.warn(`[voice-commit] Duplicate commit event sid=${callSid}`);
      return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>Your response has already been recorded. Thank you!</Say><Hangup/></Response>`);
    }

    const event = await logWebhookEvent({
      source: "twilio",
      eventType: "voice.commit",
      payload: params as unknown as Record<string, unknown>,
    });

    const route = await resolveBrokerageForTwilioInbound({
      to,
      from,
      requireConfiguredNumber: true,
      allowLeadPhoneFallback: false,
    });
    if (!route.ok || !route.brokerage) {
      console.error(`[voice-commit] route_failed:${route.reason ?? "no_match"} for number ${to} — ${summarizeTwilioRouteFailure(route)}`);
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
      body: speechResult,
      fromNumber: from,
      toNumber: to,
      twilioSid: callSid,
      isAiGenerated: false,
      metadata: {
        type: "voice.transcript",
        callId: callSid,
        callSid,
        confidence,
        speechResult,
        stage: "commitment",
      },
    });

    const tz = brokerage.timezone ?? "America/New_York";
    const intent = parseVoiceIntent(speechResult, tz);
    const { preferredTime, committed, unknown, declined } = intent;
    const existingMeta = (lead.metadata as Record<string, unknown>) || {};

    let responseText: string;

    if (committed && preferredTime) {
      // Honest copy: until calendar verification we promise a call around the
      // time, not a confirmed appointment. The downstream confirmation flow
      // upgrades to "on the calendar" copy when the slot was verified. Say
      // "call you around <time>" — never the internal term "callback window".
      responseText = `Got it — your specialist will call you around ${preferredTime}. Thank you for calling ${brokerage.name || "us"} — we look forward to helping you!`;

      // Task #93: do NOT set committed status/conversationState/appointmentBookedAt
      // here. The downstream runPostCommitmentFlow → ensureCommittedLeadAccountability
      // is the single source of truth for committed state transitions. Stamp only
      // the voice-specific scratch metadata so enforcement has context.
      await updateLead(lead.id, {
        metadata: {
          ...existingMeta,
          commitmentType: "callback_window",
          preferredTime,
          commitmentSlotIso: intent.slotIso ?? null,
          commitmentLanguage: "callback_window",
          commitmentSpeech: speechResult,
          commitmentConfidence: confidence,
        },
      });

      const { notifyAppointmentBooked } = await import("@/lib/notifications/appointment-booked");
      notifyAppointmentBooked({ leadId: lead.id, preferredTime }).catch((err) =>
        console.error("[voice-commit] notifyAppointmentBooked failed:", err)
      );
    } else if (committed) {
      responseText = `Great — I've noted your preference and an agent will be reaching out to you shortly. Thank you for calling ${brokerage.name || "us"}!`;

      // Task #93: enforcement is the single source of truth for committed state.
      await updateLead(lead.id, {
        metadata: {
          ...existingMeta,
          commitmentType: "callback_requested",
          commitmentLanguage: "callback_window",
          commitmentSpeech: speechResult,
        },
      });
    } else if (unknown) {
      // Couldn't parse a clear yes/no/time. Park for human review rather than
      // silently inferring a commit.
      responseText = `Thanks — let me have a teammate reach back out to lock that in. Talk soon!`;
      await updateLead(lead.id, {
        status: "qualified",
        conversationState: "human_review",
        conversationStateReason: "voice_commit: free-form unparseable, escalated to human review",
        metadata: {
          ...existingMeta,
          commitmentType: "human_review",
          commitmentSpeech: speechResult,
        },
      });
      try {
        const { recordLeadEvent } = await import("@/lib/events/lead-events");
        await recordLeadEvent({
          leadId: lead.id,
          brokerageId: brokerage.id,
          type: "human_review.required",
          actor: "ai",
          metadata: { reason: "voice_unparseable", speechSnippet: speechResult.slice(0, 240) },
        });
      } catch (err) {
        console.warn("[voice-commit] recordLeadEvent failed:", err);
      }
    } else {
      // Hard decline.
      void declined;
      responseText = `No problem at all. Your information has been saved and an agent will reach out when you're ready. Thank you for calling ${brokerage.name || "us"}!`;

      await updateLead(lead.id, {
        status: "qualified",
        conversationState: "qualified_not_committed",
        conversationStateReason: "voice_commit: lead qualified but declined to schedule callback",
        metadata: {
          ...existingMeta,
          commitmentType: "declined",
          commitmentSpeech: speechResult,
        },
      });
    }

    await db.insert(messages).values({
      leadId: lead.id,
      brokerageId: brokerage.id,
      direction: "outbound",
      body: responseText,
      fromNumber: to,
      toNumber: from,
      twilioSid: callSid,
      isAiGenerated: true,
      metadata: {
        type: "voice.ai_response",
        callId: callSid,
        callSid,
        stage: "commitment_confirmation",
        committed,
        preferredTime,
      },
    });

    // Task #94: when the voice intent was `unknown`, the lead has been parked
    // in `human_review`. Stop here — do not auto-route, do not run any
    // commitment / non-committal flow. A teammate takes over from here.
    if (unknown) {
      const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${twimlSay(responseText)}
  <Pause length="1"/>
  ${twimlSay("Goodbye!")}
  <Hangup/>
</Response>`;
      await markWebhookProcessed(event.id);
      console.log(`[voice-commit] Parked lead=${lead.id} for human review (unknown intent), no downstream automation`);
      return twimlResponse(twiml);
    }

    let routedAgentId: string | null = null;
    if (!brokerage.routingPaused) {
      try {
        const routeResult = await routeLead(brokerage.id, lead.id);
        routedAgentId = routeResult.agentId;
        console.log(`[voice-commit] Routed lead=${lead.id} agent=${routedAgentId ?? "none"}`);
      } catch (routeErr) {
        console.error(`[voice-commit] Routing failed for lead=${lead.id}:`, routeErr);
      }
    } else {
      console.log(`[voice-commit] Routing paused for brokerage=${brokerage.id}, skipping auto-route`);
    }

    if (committed && preferredTime && !unknown) {
      try {
        const { runPostCommitmentFlow } = await import("@/lib/commitment/confirmation");
        // Honest default: voice commits are "callback windows" until calendar
        // verification upgrades them to "confirmed consult" downstream.
        const detail = `callback_window: ${preferredTime}`;
        await runPostCommitmentFlow({
          leadId: lead.id,
          brokerageId: brokerage.id,
          agentId: routedAgentId,
          commitmentDetail: detail,
          commitmentSource: "voice",
          commitmentType: "callback_window",
        });
        console.log(`[voice-commit] Post-commitment flow completed for lead=${lead.id}`);
      } catch (commitErr) {
        console.error(`[voice-commit] Post-commitment flow failed:`, commitErr);
      }
    } else if (committed && !unknown) {
      try {
        const { runPostCommitmentFlow } = await import("@/lib/commitment/confirmation");
        await runPostCommitmentFlow({
          leadId: lead.id,
          brokerageId: brokerage.id,
          agentId: routedAgentId,
          commitmentDetail: "Callback requested (no specific time given)",
          commitmentSource: "voice",
          commitmentType: "callback_requested",
        });
        console.log(`[voice-commit] Post-commitment flow (no time) completed for lead=${lead.id}`);
      } catch (commitErr) {
        console.error(`[voice-commit] Post-commitment flow failed:`, commitErr);
      }
    } else if (routedAgentId) {
      try {
        const { runNonCommittalFallbackFlow } = await import("@/lib/commitment/confirmation");
        await runNonCommittalFallbackFlow({
          leadId: lead.id,
          brokerageId: brokerage.id,
          agentId: routedAgentId,
          fallbackType: "general",
        });
        console.log(`[voice-commit] Non-committal fallback flow for lead=${lead.id}`);
      } catch (fallbackErr) {
        console.error(`[voice-commit] Fallback flow failed:`, fallbackErr);
      }
    }

    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${twimlSay(responseText)}
  <Pause length="1"/>
  ${twimlSay("Goodbye!")}
  <Hangup/>
</Response>`;

    await markWebhookProcessed(event.id);

    console.log(`[voice-commit] Completed call lead=${lead.id} committed=${committed} preferredTime=${preferredTime}`);
    return twimlResponse(twiml);
  } catch (err) {
    console.error("[voice-commit] Error:", err);
    return twimlResponse(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Say>We're experiencing a technical issue. An agent will follow up with you shortly. Thank you.</Say><Hangup/></Response>`
    );
  }
}
