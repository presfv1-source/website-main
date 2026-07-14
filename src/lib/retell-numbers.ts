import { env } from "./env.mjs";

const RETELL_API = "https://api.retellai.com";

interface ImportResult {
  ok: boolean;
  retellPhoneNumber?: string;
  agentId?: string;
  error?: string;
}

/**
 * Import a Twilio number into Retell and bind it to the Custom LLM agent.
 *
 * Retell takes over voice routing for the number (rewrites Twilio's Voice
 * webhook). SMS routing is left untouched, so LeadHandler keeps handling
 * texts at /api/webhooks/twilio/sms.
 *
 * Idempotent: if the number is already imported in Retell, this updates the
 * agent binding instead of erroring.
 */
export async function importTwilioNumberToRetell(phoneNumber: string, nickname?: string): Promise<ImportResult> {
  const apiKey = env.server.RETELL_API_KEY;
  const agentId = env.server.RETELL_CUSTOM_LLM_AGENT_ID || env.server.RETELL_AGENT_ID;
  const twilioSid = env.server.TWILIO_ACCOUNT_SID;
  const twilioToken = env.server.TWILIO_AUTH_TOKEN;

  if (!apiKey || !agentId) {
    console.warn("[retell-numbers] RETELL_API_KEY or RETELL_CUSTOM_LLM_AGENT_ID not set — skipping import");
    return { ok: false, error: "retell_not_configured" };
  }
  if (!twilioSid || !twilioToken) {
    console.warn("[retell-numbers] Twilio credentials missing — cannot import to Retell");
    return { ok: false, error: "twilio_not_configured" };
  }

  const importBody = {
    phone_number: phoneNumber,
    twilio_account_sid: twilioSid,
    twilio_auth_token: twilioToken,
    inbound_agent_id: agentId,
    outbound_agent_id: agentId,
    nickname: nickname ?? phoneNumber,
  };

  const importRes = await fetch(`${RETELL_API}/import-phone-number`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(importBody),
  });

  if (importRes.ok) {
    const data = (await importRes.json()) as { phone_number?: string };
    console.info(`[retell-numbers] Imported ${phoneNumber} into Retell, bound to agent ${agentId}`);
    return { ok: true, retellPhoneNumber: data.phone_number ?? phoneNumber, agentId };
  }

  // If number is already imported, fall through to update agent binding.
  const errText = await importRes.text();
  const alreadyImported =
    importRes.status === 409 ||
    /already.*exist|already.*imported|duplicate/i.test(errText);

  if (!alreadyImported) {
    console.error(`[retell-numbers] Import failed (${importRes.status}):`, errText);
    return { ok: false, error: `import_failed_${importRes.status}` };
  }

  // Update binding for an already-imported number.
  const updateRes = await fetch(
    `${RETELL_API}/update-phone-number/${encodeURIComponent(phoneNumber)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        inbound_agent_id: agentId,
        outbound_agent_id: agentId,
        nickname: nickname ?? phoneNumber,
      }),
    },
  );

  if (!updateRes.ok) {
    const updateErr = await updateRes.text();
    console.error(`[retell-numbers] Update failed (${updateRes.status}):`, updateErr);
    return { ok: false, error: `update_failed_${updateRes.status}` };
  }

  console.info(`[retell-numbers] Re-bound existing ${phoneNumber} to agent ${agentId}`);
  return { ok: true, retellPhoneNumber: phoneNumber, agentId };
}

/**
 * Release a number from Retell (called before releasing it from Twilio).
 * Safe to call even if the number isn't in Retell.
 */
export async function releaseRetellNumber(phoneNumber: string): Promise<boolean> {
  const apiKey = env.server.RETELL_API_KEY;
  if (!apiKey) return true;

  const res = await fetch(`${RETELL_API}/delete-phone-number/${encodeURIComponent(phoneNumber)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (!res.ok && res.status !== 404) {
    const err = await res.text();
    console.warn(`[retell-numbers] Release failed (${res.status}):`, err);
    return false;
  }
  return true;
}
