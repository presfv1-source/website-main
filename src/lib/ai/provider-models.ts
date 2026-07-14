/**
 * Single source of truth for the AI providers/models the orchestrator
 * supports. The admin UIs (orchestrator settings, brokerage control room)
 * render their selects from this map, and the owner brokerage PATCH API
 * validates writes against it — so a typo'd model can never be persisted
 * and silently brick a brokerage's AI at runtime.
 *
 * Adding support for a new model = add it here (and make sure the
 * provider SDK path in the SMS/voice brain actually accepts it).
 */
export const PROVIDER_MODELS: Record<string, string[]> = {
  openai: ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini"],
  groq: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
};

export const SUPPORTED_AI_PROVIDERS = Object.keys(PROVIDER_MODELS);

export function isSupportedProvider(provider: string): boolean {
  return Object.prototype.hasOwnProperty.call(PROVIDER_MODELS, provider);
}

export function isSupportedModel(provider: string, model: string): boolean {
  return (PROVIDER_MODELS[provider] ?? []).includes(model);
}
