/** Options understood by the canonical lead workspace route. */
export interface OpenLeadOptions {
  focusAssign?: boolean;
  tab?: "overview" | "messages";
  /** In-app surface to restore when the routed workspace is closed. */
  returnTo?: string;
}

/**
 * Accept only local app destinations before handing a value to the router.
 * This is used for both generated links and externally supplied query params,
 * so a copied/tampered lead URL cannot turn Close into an open redirect.
 */
export function normalizeLeadReturnTo(value?: string | null): string | undefined {
  if (!value || value.includes("\\") || value.includes("\0")) return undefined;
  if (value !== "/app" && !value.startsWith("/app/")) return undefined;

  try {
    const base = new URL("https://leadhandler.local");
    const parsed = new URL(value, base);
    if (parsed.origin !== base.origin) return undefined;
    if (parsed.pathname !== "/app" && !parsed.pathname.startsWith("/app/")) {
      return undefined;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return undefined;
  }
}

export function appReturnTo(pathname: string, search = ""): string | undefined {
  const query = search.replace(/^\?/, "");
  return normalizeLeadReturnTo(`${pathname}${query ? `?${query}` : ""}`);
}

export function leadWorkspaceCloseDestination(returnTo?: string | null): string {
  return normalizeLeadReturnTo(returnTo) ?? "/app/leads";
}

export function leadFullPageHref(leadId: string, opts?: OpenLeadOptions): string {
  const params = new URLSearchParams();
  if (opts?.focusAssign) params.set("action", "assign");
  if (opts?.tab === "messages") params.set("tab", "messages");
  const returnTo = normalizeLeadReturnTo(opts?.returnTo);
  if (returnTo) params.set("returnTo", returnTo);
  const query = params.toString();
  return `/app/leads/${encodeURIComponent(leadId)}${query ? `?${query}` : ""}`;
}

/** Compatibility alias; both names now resolve to the canonical route. */
export function leadDrawerHref(leadId: string): string {
  return leadFullPageHref(leadId);
}

export function leadRedirectHref(leadId: string): string {
  return `/app/lead-link?id=${encodeURIComponent(leadId)}`;
}
