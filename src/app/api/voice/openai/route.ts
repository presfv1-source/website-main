import { NextRequest, NextResponse } from "next/server";
import { realtimeEnabled, realtimeModel } from "@/lib/voice/realtime-session";
import {
  handleIncomingRealtimeCall,
  verifyRealtimeWebhook,
} from "@/lib/voice/realtime-call";

/**
 * OpenAI Realtime SIP webhook — EXPERIMENTAL, behind OPENAI_REALTIME_ENABLED.
 *
 * Wiring: a Twilio Elastic SIP trunk points at OpenAI's SIP connector;
 * OpenAI POSTs `realtime.call.incoming` here; we resolve the brokerage +
 * lead, accept the call with the orchestrator-gated session config, and
 * service the model's tool calls over the sideband websocket
 * (`lib/voice/realtime-call.ts`). Retell stays on production numbers — this
 * endpoint only ever sees the test trunk until the A/B says otherwise.
 */
export async function POST(request: NextRequest) {
  if (!realtimeEnabled()) {
    return NextResponse.json(
      { success: false, error: { code: "DISABLED", message: "Realtime voice is not enabled." } },
      { status: 503 },
    );
  }

  const rawBody = await request.text();
  if (!verifyRealtimeWebhook(rawBody, request.headers)) {
    return NextResponse.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Bad webhook signature." } },
      { status: 401 },
    );
  }

  let event: { type?: string } | null = null;
  try {
    event = JSON.parse(rawBody);
  } catch {
    /* fall through */
  }
  if (!event || typeof event !== "object") {
    return NextResponse.json(
      { success: false, error: { code: "BAD_EVENT", message: "Unparseable event." } },
      { status: 400 },
    );
  }

  const type = event.type ?? "unknown";
  console.log(`[realtime-voice] webhook event=${type} model=${realtimeModel()}`);

  if (type === "realtime.call.incoming") {
    // Accept must happen quickly or the call rings out — do the work now,
    // but never let a handler error turn into a webhook retry storm.
    try {
      await handleIncomingRealtimeCall(event);
    } catch (err) {
      console.error("[realtime-voice] incoming-call handler failed:", err);
    }
  }

  return NextResponse.json({ success: true, received: type });
}
