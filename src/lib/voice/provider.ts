import type { ConversationTurnResult } from "@/lib/conversation-orchestrator";
import type { Message } from "@/lib/types";

export type VoiceProviderName = "retell" | "openai_realtime";

export interface VoiceProviderTurnInput {
  provider: VoiceProviderName;
  callId: string;
  leadId: string;
  brokerageId: string;
  callDirection: "inbound" | "outbound";
  transcript: Message[];
  sourceEventId?: string;
}

export interface VoiceProviderTurnOutput {
  provider: VoiceProviderName;
  callId: string;
  turn: ConversationTurnResult;
  spokenText: string;
  endCall: boolean;
}

/**
 * Voice providers own transport only: audio, STT/TTS, websocket/SIP plumbing,
 * and latency behavior. Conversation decisions stay in ConversationOrchestrator.
 */
export interface VoiceProviderAdapter {
  name: VoiceProviderName;
  handleTurn(input: VoiceProviderTurnInput): Promise<VoiceProviderTurnOutput>;
}
