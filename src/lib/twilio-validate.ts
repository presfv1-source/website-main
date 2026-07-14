import { env } from "./env.mjs";
import { hasTwilio } from "./config";

export async function validateTwilioSignature(
  url: string,
  params: Record<string, string>,
  signature: string | null
): Promise<boolean> {
  if (!hasTwilio || !signature) return false;

  const authToken = env.server.TWILIO_AUTH_TOKEN;
  if (!authToken) return false;

  const sortedKeys = Object.keys(params).sort();
  let data = url;
  for (const key of sortedKeys) {
    data += key + params[key];
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(authToken),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  const expected = btoa(String.fromCharCode(...new Uint8Array(sig)));

  return expected === signature;
}
