import { notFound } from "next/navigation";
import { timingSafeEqual } from "node:crypto";

/**
 * AI Audit Preview gate.
 *
 * The preview is OFF by default. Both env vars must be set:
 *   - AI_AUDIT_ENABLED  must be exactly "true"
 *   - AI_AUDIT_TOKEN    must be a non-empty secret
 *
 * Any failure → 404 (Next.js notFound). The 404 is intentional: it does not
 * leak whether the feature exists, the token format, or the env state.
 *
 * Constant-time comparison prevents timing-based token guessing.
 *
 * Removal: delete the `src/app/audit-preview` directory after the audit; no
 * other files reference it.
 */
export function assertAuditAccess(token: unknown): void {
  const enabled = process.env.AI_AUDIT_ENABLED === "true";
  const expected = process.env.AI_AUDIT_TOKEN ?? "";

  if (!enabled || expected.length === 0) {
    notFound();
  }

  if (typeof token !== "string" || token.length === 0) {
    notFound();
  }

  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    notFound();
  }
}

export function buildPreviewHref(params: {
  token: string;
  role?: "broker" | "agent";
  page?: string;
  state?: string;
}): string {
  const sp = new URLSearchParams();
  sp.set("token", params.token);
  if (params.role) sp.set("role", params.role);
  if (params.page) sp.set("page", params.page);
  if (params.state) sp.set("state", params.state);
  return `/audit-preview?${sp.toString()}`;
}
