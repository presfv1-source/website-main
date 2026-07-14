import { redirect } from "next/navigation";

/**
 * /app/messages was the legacy "messages inbox" surface. It now
 * forwards into the unified Leads view, preserving the `leadId` deep
 * link (mapped to the Leads page's `?id=` param) and any `filter` /
 * `status` query params so existing bookmarks and notification clicks
 * keep working.
 */
export default function MessagesPage({
  searchParams,
}: {
  searchParams: { leadId?: string; filter?: string; status?: string };
}) {
  const qs = new URLSearchParams();
  qs.set("view", "isa_inbox");
  if (searchParams.leadId) qs.set("id", searchParams.leadId);
  if (searchParams.filter) qs.set("filter", searchParams.filter);
  if (searchParams.status) qs.set("status", searchParams.status);
  const suffix = qs.toString();
  redirect(suffix ? `/app/leads?${suffix}` : "/app/leads");
}
