import { randomBytes } from "node:crypto";

const BASE62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function generateLeadShortId(length = 8): string {
  const bytes = randomBytes(length);
  let out = "";
  for (const b of bytes) out += BASE62[b % BASE62.length];
  return out;
}

export function isShortIdCollisionError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /leads_short_id_unique|short_id|unique|duplicate/i.test(message);
}
