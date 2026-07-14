import { redirect } from "next/navigation";
import { leadFullPageHref } from "@/lib/ui/lead-route-paths";

/** Retained URL compatibility for old transcript links. */
export default async function TranscriptPage({
  params,
}: {
  params: Promise<{ leadId: string }>;
}) {
  const { leadId } = await params;
  redirect(leadFullPageHref(leadId, { tab: "messages" }));
}
