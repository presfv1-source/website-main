"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  leadDrawerHref,
  leadFullPageHref,
  shouldUseFullPage,
} from "@/lib/ui/lead-route";

/**
 * Viewport-aware redirect surface for server-rendered lead links.
 *
 * Assignment emails, SMS notifications, ICS calendar descriptions, and
 * agent claim links can't run `shouldUseFullPage` on the server — the
 * recipient's device decides whether the drawer or the full page is the
 * right surface. They all point at `/app/lead-link?id=<leadId>` (built
 * via `leadRedirectHref`) and this page forwards to:
 *
 *   - `/app/leads/[id]` on small / touch screens
 *   - `/app/leads?id=…` on desktop
 *
 * Any extra query params on the incoming URL (e.g. `&action=escalate`)
 * are preserved on the destination so legacy deep links keep working.
 */
function LeadLinkRedirect() {
  const router = useRouter();
  const params = useSearchParams();

  useEffect(() => {
    const id = params.get("id");
    if (!id) {
      router.replace("/app/leads");
      return;
    }

    const extras = new URLSearchParams();
    for (const [k, v] of params.entries()) {
      if (k === "id") continue;
      extras.append(k, v);
    }
    const extrasSuffix = extras.toString();

    if (shouldUseFullPage()) {
      const url = extrasSuffix
        ? `${leadFullPageHref(id)}?${extrasSuffix}`
        : leadFullPageHref(id);
      router.replace(url);
      return;
    }

    const url = extrasSuffix
      ? `${leadDrawerHref(id)}&${extrasSuffix}`
      : leadDrawerHref(id);
    router.replace(url);
  }, [router, params]);

  return null;
}

export default function LeadLinkPage() {
  return (
    <Suspense fallback={null}>
      <LeadLinkRedirect />
    </Suspense>
  );
}
