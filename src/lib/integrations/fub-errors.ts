const SECRET_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi,
  /\bBasic\s+[A-Za-z0-9+/]+=*/gi,
  /([?&](?:secret|token|api[_-]?key|access[_-]?token)=)[^&\s]+/gi,
  /("?(?:secret|token|apiKey|accessToken|refreshToken)"?\s*[:=]\s*["']?)[^\s,"'}]+/gi,
];

/** Remove credentials and query secrets before an error reaches logs or storage. */
export function redactFubError(value: unknown, maxLength = 500): string {
  let text = value instanceof Error ? value.message : String(value ?? "Unknown Follow Up Boss error");
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, (_match, prefix?: string) => `${prefix ?? ""}[REDACTED]`);
  }
  return text.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, maxLength);
}

/** Provider response bodies can contain customer data, so only retain status-class diagnostics. */
export function describeFubHttpFailure(action: string, status: number, retryAfter?: string | null): string {
  if (status === 401 || status === 403) return `${action} failed: Follow Up Boss credentials need attention (${status})`;
  if (status === 429) {
    const suffix = retryAfter ? `; retry after ${retryAfter}` : "";
    return `${action} was rate limited by Follow Up Boss (429${suffix})`;
  }
  if (status >= 500) return `${action} is temporarily unavailable in Follow Up Boss (${status})`;
  return `${action} failed in Follow Up Boss (${status})`;
}

export function brokerSafeFubError(value: unknown): string {
  const text = redactFubError(value, 240);
  if (/credentials need attention|\b401\b|\b403\b/i.test(text)) {
    return "Follow Up Boss needs to be reconnected. Your queued updates are preserved.";
  }
  if (/rate limit|\b429\b/i.test(text)) {
    return "Follow Up Boss is temporarily rate limiting updates. LeadHandler will retry automatically.";
  }
  if (/temporarily unavailable|\b5\d\d\b/i.test(text)) {
    return "Follow Up Boss is temporarily unavailable. LeadHandler will retry automatically.";
  }
  return "A Follow Up Boss update needs attention. LeadHandler preserved the work for retry.";
}
