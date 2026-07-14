/**
 * Compliance suffix appended to the FIRST outbound SMS to any lead.
 *
 * Why this lives outside the LLM:
 *   The conversation prompt explicitly tells the model NOT to include
 *   "reply STOP" because the model occasionally duplicated, paraphrased, or
 *   omitted it. We append the canonical suffix in code AFTER generation so
 *   it is always present, always identical, and never doubled.
 *
 * Required by A2P 10DLC and the spirit of TCPA: identify the sender and give
 * a clear opt-out instruction on first contact.
 */
export function buildFirstMessageSuffix(brokerageName: string): string {
  const name = brokerageName?.trim() || "our team";
  // Concise compliance footer — NOT a second greeting. The LLM opener already
  // greets the lead and names the brokerage; a suffix that also opened with
  // "Hi, this is the AI assistant for {name}..." made the first text read like
  // two stacked intros ("double" greeting). This keeps only the compliance
  // essentials: AI-sender identification + brokerage name + literal STOP.
  return `\n\nAI assistant for ${name}. Reply STOP anytime to opt out.`;
}

/**
 * Always append the canonical compliance suffix to the body when this is
 * the FIRST outbound message to the lead (`firstMessageSentAt` is null).
 *
 * Compliance invariant: the canonical identity + literal "Reply STOP"
 * suffix MUST be present on every first outbound message. We do not trust
 * the LLM (or any other body source) to format the disclosure correctly,
 * so if the body already contains a "reply stop" phrase we strip those
 * sentences before appending the canonical suffix. This guarantees the
 * suffix is always present, always identical, and never doubled.
 *
 * Returns the original body unchanged when the lead has already received
 * a first message.
 */
export function appendFirstMessageSuffix(
  body: string,
  brokerageName: string,
  firstMessageSentAt: Date | null | undefined,
): string {
  if (firstMessageSentAt) return body;
  // Strip any sentence containing "reply stop" so the canonical suffix is
  // the single source of truth for the disclosure on the first message.
  const stripped = body
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !/reply\s+stop/i.test(sentence))
    .join(" ")
    .trimEnd();
  const base = stripped.length > 0 ? stripped : body.replace(/reply\s+stop[^.!?]*[.!?]?/gi, "").trim();
  return `${base}${buildFirstMessageSuffix(brokerageName)}`;
}
