/** Options understood by the canonical lead workspace route. */
export interface OpenLeadOptions {
  focusAssign?: boolean;
  tab?: "overview" | "messages";
  /** In-app surface to restore when the routed workspace is closed. */
  returnTo?: string;
}

// Only routes that are safe to visit with a GET belong here. Some app pages
// (notably /app/claim) intentionally perform a mutation after mounting, so a
// broad `/app/*` return target would let a tampered lead URL turn the Close
// button into an unintended action.
const PASSIVE_LEAD_RETURN_PATHS = [
  "/app",
  "/app/analytics",
  "/app/conversations",
  "/app/dashboard",
  "/app/leads",
  "/app/messages",
  "/app/rescue",
  "/app/transcript",
] as const;

function isPassiveLeadReturnPath(pathname: string): boolean {
  return PASSIVE_LEAD_RETURN_PATHS.some(
    (allowed) => pathname === allowed || (allowed !== "/app" && pathname.startsWith(`${allowed}/`)),
  );
}

/**
 * Accept only local app destinations before handing a value to the router.
 * This is used for both generated links and externally supplied query params,
 * so a copied/tampered lead URL cannot turn Close into an open redirect.
 */
export function normalizeLeadReturnTo(value?: string | null): string | undefined {
  if (!value || value.length > 2_048 || value.includes("\\") || value.includes("\0")) {
    return undefined;
  }

  try {
    const base = new URL("https://leadhandler.local");
    const parsed = new URL(value, base);
    if (parsed.origin !== base.origin) return undefined;
    if (!isPassiveLeadReturnPath(parsed.pathname)) return undefined;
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

export interface LeadQueueReturnState {
  baseSearch?: string;
  search?: string;
  queue?: string;
  status?: string;
  source?: string;
  financing?: string;
  unreadOnly?: boolean;
}

/** Serialize the queue controls that otherwise live only in React state. */
export function leadQueueReturnToHref(state: LeadQueueReturnState): string {
  const params = new URLSearchParams(state.baseSearch?.replace(/^\?/, "") ?? "");
  for (const key of ["id", "action", "returnTo"]) params.delete(key);

  const setOrDelete = (key: string, value: string | undefined, defaultValue?: string) => {
    if (!value || value === defaultValue) params.delete(key);
    else params.set(key, value);
  };

  setOrDelete("q", state.search?.trim());
  setOrDelete("tab", state.queue, "now");
  setOrDelete("status", state.status, "all");
  setOrDelete("source", state.source, "all");
  setOrDelete("financing", state.financing, "all");
  if (state.unreadOnly) params.set("filter", "unread");
  else if (params.get("filter") === "unread") params.delete("filter");

  const query = params.toString();
  return `/app/leads${query ? `?${query}` : ""}`;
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
