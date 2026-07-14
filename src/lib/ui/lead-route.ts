"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import {
  appReturnTo,
  leadFullPageHref,
  type OpenLeadOptions,
} from "@/lib/ui/lead-route-paths";
export {
  appReturnTo,
  leadDrawerHref,
  leadFullPageHref,
  leadQueueReturnToHref,
  leadRedirectHref,
  normalizeLeadReturnTo,
  type OpenLeadOptions,
} from "@/lib/ui/lead-route-paths";

/**
 * Canonical lead navigation contract.
 *
 * Every interactive and externally-linked lead entry point resolves to the
 * shareable `/app/leads/[id]` route. That route mounts the same responsive
 * LeadDrawer workspace at every viewport, so route choice can no longer drift
 * between an old page on phones and a different drawer on desktop.
 */

export type OpenLeadTarget = "canonical-route";

/** Pure policy kept exported so navigation behavior stays regression-tested. */
export function resolveOpenLeadTarget(): OpenLeadTarget {
  return "canonical-route";
}

/**
 * Returns the one app-wide open-lead action. Browser history records the
 * originating surface; queue callers also serialize their filter state into
 * `returnTo` so Close and Back can restore the same working set.
 */
export function useOpenLead() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const returnTo = appReturnTo(pathname, search);

  return useCallback(
    (id: string, opts?: OpenLeadOptions) => {
      router.push(
        leadFullPageHref(id, {
          ...opts,
          returnTo: opts?.returnTo ?? returnTo,
        }),
      );
    },
    [returnTo, router],
  );
}
