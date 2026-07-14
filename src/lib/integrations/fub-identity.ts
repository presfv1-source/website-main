function scalarId(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const normalized = String(value).trim();
  return normalized || null;
}

/** Normalize known FUB identity shapes without ever persisting `[object Object]`. */
export function extractFubAccountId(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const identity = value as Record<string, unknown>;
  const account = identity.account && typeof identity.account === "object"
    ? identity.account as Record<string, unknown>
    : null;
  return scalarId(account?.id)
    ?? scalarId(account?.anchorId)
    ?? scalarId(identity.accountId)
    ?? scalarId(identity.account);
}
