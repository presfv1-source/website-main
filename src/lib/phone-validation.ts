export function validatePhoneNumber(phone: string): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  const stripped = phone.replace(/[\s\-\(\)\.]/g, "");

  let normalized = stripped;
  if (!normalized.startsWith("+")) {
    if (normalized.length === 10) {
      normalized = "+1" + normalized;
    } else if (normalized.length === 11 && normalized.startsWith("1")) {
      normalized = "+" + normalized;
    } else {
      normalized = "+" + normalized;
    }
  }

  const e164Regex = /^\+[1-9]\d{9,14}$/;
  if (!e164Regex.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: `Invalid E.164 format: ${normalized}`,
    };
  }

  return { valid: true, normalized };
}
