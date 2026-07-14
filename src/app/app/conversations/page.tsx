"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { leadFullPageHref, shouldUseFullPage } from "@/lib/ui/lead-route";

/**
 * /app/conversations was a legacy alias for the messages inbox. It now
 * forwards into the unified Leads view, preserving the `leadId` deep
 * link and any `filter` / `status` query params so existing bookmarks
 * and notification clicks keep working — mirrors `/app/messages`.
 *
 * On small / touch screens the redirect lands on `/app/leads/[id]`
 * (full page); on desktop it lands on `/app/leads?id=...` (drawer).
 * The viewport decision lives in `useOpenLead` / `shouldUseFullPage`
 * so every entry point uses the same rule.
 *
 * This page must be a client component because the viewport check
 * relies on `window.matchMedia`, which is not available during SSR.
 */
export default function ConversationsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const leadId = searchParams.get("leadId") ?? undefined;
    const filter = searchParams.get("filter") ?? undefined;
    const status = searchParams.get("status") ?? undefined;

    const filters = new URLSearchParams();
    filters.set("view", "isa_inbox");
    if (filter) filters.set("filter", filter);
    if (status) filters.set("status", status);
    const filterSuffix = filters.toString();

    if (leadId && shouldUseFullPage()) {
      const url = filterSuffix
        ? `${leadFullPageHref(leadId)}?${filterSuffix}`
        : leadFullPageHref(leadId);
      router.replace(url);
      return;
    }

    const qs = new URLSearchParams(filters);
    if (leadId) qs.set("id", leadId);
    const suffix = qs.toString();
    router.replace(suffix ? `/app/leads?${suffix}` : "/app/leads");
  }, [router, searchParams]);

  return null;
}
