/**
 * Outbound voice calls via Retell.
 *
 * This is the inverse of the inbound `/llm-websocket/{call_id}` flow:
 * we ask Retell to dial a number, and Retell will then connect back to
 * our Custom LLM WebSocket using the same handler in `retell-llm-ws.ts`.
 *
 * The lead/brokerage context is passed via Retell's `metadata` field,
 * which lands in the `call_details` event we receive on the WebSocket.
 * That metadata is what `initCallState()` reads to wire the call up to
 * the correct lead in our DB.
 */
import { getRetellClient, getRetellAgentId } from "@/lib/retell";
import { getLeadById } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export interface PlaceOutboundVoiceCallInput {
  leadId: string;
  brokerageId: string;
  /** E.164 number to dial. Defaults to the lead's stored phone. */
  toNumber?: string;
  /** E.164 number to call from. Defaults to the brokerage's Twilio number. */
  fromNumber?: string;
  /** Optional Retell agent override (otherwise uses RETELL_AGENT_ID). */
  agentId?: string;
  /** Free-form metadata merged into the Retell call (callId/runId/etc). */
  extraMetadata?: Record<string, unknown>;
}

export interface PlaceOutboundVoiceCallResult {
  callId: string;
  agentId: string;
  toNumber: string;
  fromNumber: string;
}

export async function placeOutboundVoiceCall(
  input: PlaceOutboundVoiceCallInput,
): Promise<PlaceOutboundVoiceCallResult> {
  const lead = await getLeadById(input.leadId);
  if (!lead) throw new Error(`Lead ${input.leadId} not found`);
  if (lead.brokerageId !== input.brokerageId) {
    throw new Error(`Lead ${input.leadId} does not belong to brokerage ${input.brokerageId}`);
  }
  if (lead.optedOut) throw new Error(`Lead ${input.leadId} is opted out`);

  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, input.brokerageId))
    .limit(1);
  if (!brokerage) throw new Error(`Brokerage ${input.brokerageId} not found`);

  const toNumber = input.toNumber ?? lead.phone;
  const fromNumber = input.fromNumber ?? brokerage.twilioFromNumber;
  if (!toNumber) throw new Error("No destination phone number for outbound call");
  if (!fromNumber) throw new Error("No origin phone number configured for brokerage");

  const agentId = input.agentId ?? getRetellAgentId();

  const retell = getRetellClient();
  const call = await retell.call.createPhoneCall({
    from_number: fromNumber,
    to_number: toNumber,
    override_agent_id: agentId,
    // This metadata flows into the WebSocket's `call_details` event.
    // `initCallState()` in retell-llm-ws.ts reads leadId + brokerageId
    // from here to attach the call to the right lead.
    metadata: {
      leadId: input.leadId,
      brokerageId: input.brokerageId,
      direction: "outbound",
      ...(input.extraMetadata ?? {}),
    },
  });

  return {
    callId: call.call_id,
    agentId,
    toNumber,
    fromNumber,
  };
}
