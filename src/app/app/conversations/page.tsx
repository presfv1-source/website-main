import { redirect } from "next/navigation";
import { leadFullPageHref } from "@/lib/ui/lead-route-paths";

/** Compatibility route for retired conversation bookmarks. */
export default async function ConversationsPage({
  searchParams,
}: {
  searchParams: Promise<{ leadId?: string; filter?: string; status?: string }>;
}) {
  const params = await searchParams;
  if (params.leadId) {
    redirect(leadFullPageHref(params.leadId, { tab: "messages" }));
  }

  const filters = new URLSearchParams({ view: "isa_inbox" });
  if (params.filter) filters.set("filter", params.filter);
  if (params.status) filters.set("status", params.status);
  redirect(`/app/leads?${filters.toString()}`);
}
