"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

/**
 * Single rule for "open lead" navigation across the app.
 *
 * - In-app surfaces with an in-page LeadDrawer use it at every viewport.
 *   The drawer is intentionally full-width on mobile and is the canonical
 *   lead workspace there as well as on desktop.
 * - Surfaces without an in-page drawer use the responsive fallback:
 *   small/touch devices open `/app/leads/[id]`; desktop opens
 *   `/app/leads?id=` on the leads list.
 *
 * Every entry point (dashboard panels, exception inbox, notifications,
 * `/app/conversations` redirect) routes through this helper so the
 * decision lives in exactly one place.
 *
 * Breakpoint matches Tailwind's `md` boundary (768px) — below that the
 * drawer is too cramped to be useful and the full page is the better
 * surface.
 */
export const LEAD_OPEN_BREAKPOINT_PX = 768;

/**
 * SSR-safe check: returns `true` when the current device should use
 * the full-page lead route instead of the drawer. Always returns
 * `false` on the server so initial render matches; callers that need
 * a reactive value should use `useShouldUseFullPage`.
 */
export function shouldUseFullPage(): boolean {
  if (typeof window === "undefined") return false;
  const narrow = window.matchMedia(`(max-width: ${LEAD_OPEN_BREAKPOINT_PX - 1}px)`).matches;
  if (narrow) return true;
  // A coarse pointer with no hover capability is a touch device — even
  // on a tablet wider than 768px the drawer's hover affordances don't
  // work, so the full page is the better default.
  const coarse =
    window.matchMedia("(pointer: coarse)").matches &&
    window.matchMedia("(hover: none)").matches;
  return coarse;
}

/**
 * React hook returning a reactive boolean that flips when the viewport
 * crosses the breakpoint. Hydration-safe — returns `false` on the
 * first render to avoid SSR mismatch, then updates on mount.
 */
export function useShouldUseFullPage(): boolean {
  const [value, setValue] = useState(false);
  useEffect(() => {
    const update = () => setValue(shouldUseFullPage());
    update();
    const narrow = window.matchMedia(`(max-width: ${LEAD_OPEN_BREAKPOINT_PX - 1}px)`);
    const coarse = window.matchMedia("(pointer: coarse)");
    narrow.addEventListener("change", update);
    coarse.addEventListener("change", update);
    return () => {
      narrow.removeEventListener("change", update);
      coarse.removeEventListener("change", update);
    };
  }, []);
  return value;
}

/**
 * URL builder for the full-page lead route.
 */
export function leadFullPageHref(leadId: string, opts?: OpenLeadOptions): string {
  const query = opts?.focusAssign ? "?action=assign" : "";
  return `/app/leads/${leadId}${query}`;
}

/**
 * URL builder for the drawer route on the leads list.
 */
export function leadDrawerHref(leadId: string): string {
  return `/app/leads?id=${leadId}`;
}

/**
 * URL builder for the viewport-aware redirect route used by server-
 * rendered notifications (emails, SMS, calendar invites). The recipient's
 * device determines mobile vs. desktop, so server-side code can't pick
 * the right surface directly — instead it links here and the page-level
 * client component forwards to `/app/leads/[id]` on small / touch
 * screens and `/app/leads?id=...` on desktop. Pass `path` to embed
 * URL-encoded extra params (e.g. `&action=escalate`) without colliding
 * with the redirect's own query parsing.
 */
export function leadRedirectHref(leadId: string): string {
  return `/app/lead-link?id=${encodeURIComponent(leadId)}`;
}

export interface OpenLeadOptions {
  /** Caller asked for the assign picker to be focused after opening. */
  focusAssign?: boolean;
}

export type OpenLeadTarget = "drawer" | "full-page" | "drawer-route";

/**
 * Pure navigation policy used by `useOpenLead` and covered by regression
 * tests. A mounted LeadDrawer always wins, including on phones. The legacy
 * full-page screen remains available as the fallback for surfaces that
 * cannot mount a drawer and as a directly shareable URL.
 */
export function resolveOpenLeadTarget({
  fullPage,
  hasInPageDrawer,
}: {
  fullPage: boolean;
  hasInPageDrawer: boolean;
}): OpenLeadTarget {
  if (hasInPageDrawer) return "drawer";
  return fullPage ? "full-page" : "drawer-route";
}

/**
 * Returns an `openLead(id, opts?)` callback. When the caller supplies an
 * in-page drawer opener, that canonical workspace is used at every viewport.
 * Otherwise the hook chooses a fallback route based on the current viewport.
 *
 * @param openDrawer - Optional in-page drawer opener. If the desktop
 *   rule resolves and no drawer opener is provided, the caller is
 *   navigated to `/app/leads?id=...` instead.
 */
export function useOpenLead(
  openDrawer?: (id: string, opts?: OpenLeadOptions) => void,
) {
  const router = useRouter();
  const fullPage = useShouldUseFullPage();
  return useCallback(
    (id: string, opts?: OpenLeadOptions) => {
      const target = resolveOpenLeadTarget({
        fullPage,
        hasInPageDrawer: !!openDrawer,
      });
      if (target === "drawer") {
        openDrawer!(id, opts);
        return;
      }
      if (target === "full-page") {
        router.push(leadFullPageHref(id, opts));
        return;
      }
      router.push(leadDrawerHref(id));
    },
    [fullPage, openDrawer, router],
  );
}
