export interface ResolvedSender {
  from?: string;
  messagingServiceSid?: string;
}

/**
 * Resolve the Twilio sender params for a single outbound message.
 *
 * Pinning rule (the reason this exists): when a caller supplies BOTH an
 * explicit `from` number and a Messaging Service SID — the brokerage-
 * conversation case — we pass BOTH to Twilio. This makes the brokerage's own
 * number the visible sender (pinned) while still associating the message with
 * the A2P-registered Messaging Service. Passing the Messaging Service alone
 * lets Twilio's sender pool pick ANY number in the pool (e.g. the shared demo
 * number), which is the cross-wiring bug this prevents.
 *
 * The platform-level env Messaging Service / From number are used ONLY as a
 * standalone fallback when the caller supplies no sender at all. They are never
 * force-combined with an explicit `from`, so a from-number that isn't in the
 * env service's sender pool can't trigger a Twilio 21712 mismatch.
 *
 * Returns null when no usable sender can be resolved.
 */
export function resolveSender(input: {
  from?: string | null;
  messagingServiceSid?: string | null;
}): ResolvedSender | null {
  const explicitFrom = input.from?.trim() || null;
  const explicitService = input.messagingServiceSid?.trim() || null;

  if (explicitFrom && explicitService) {
    return { from: explicitFrom, messagingServiceSid: explicitService };
  }
  if (explicitFrom) {
    return { from: explicitFrom };
  }
  if (explicitService) {
    return { messagingServiceSid: explicitService };
  }

  const envService = process.env.TWILIO_MESSAGING_SERVICE_SID?.trim() || null;
  if (envService) {
    return { messagingServiceSid: envService };
  }
  const envFrom = process.env.TWILIO_FROM_NUMBER?.trim() || null;
  if (envFrom) {
    return { from: envFrom };
  }
  return null;
}
