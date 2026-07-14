import { notFound, redirect } from "next/navigation";
import { RoutedLeadWorkspace } from "@/components/app/RoutedLeadWorkspace";
import { getDemoEnabled, getSession } from "@/lib/auth";
import { getBrokerageById, getLeadById } from "@/lib/db/queries";
import { DEFAULT_BROKERAGE_POLICY, getEffectivePolicy } from "@/lib/db/schema";
import { requireAgentLeadAccess } from "@/lib/guards";
import { normalizeLeadReturnTo } from "@/lib/ui/lead-route-paths";

export default async function LeadDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ action?: string; tab?: string; returnTo?: string }>;
}) {
  const [{ id }, query, session] = await Promise.all([
    params,
    searchParams,
    getSession(),
  ]);

  if (!session) redirect("/login");

  const demoEnabled = await getDemoEnabled(session);
  let callbackSlaMins = DEFAULT_BROKERAGE_POLICY.callbackSlaMins;

  if (!demoEnabled) {
    const lead = await getLeadById(id);
    if (!lead) notFound();

    // The browser-facing state endpoint repeats this guard. Keeping a server
    // guard here prevents an unauthorized route from ever mounting or leaking
    // whether another brokerage's lead exists.
    if (requireAgentLeadAccess(lead, session)) notFound();

    const brokerage = await getBrokerageById(lead.brokerageId).catch(() => null);
    if (brokerage) {
      callbackSlaMins = getEffectivePolicy(brokerage).callbackSlaMins;
    }
  }

  return (
    <RoutedLeadWorkspace
      leadId={id}
      callbackSlaMins={callbackSlaMins}
      focusAssign={query.action === "assign"}
      initialTab={query.tab === "messages" ? "messages" : "overview"}
      returnTo={normalizeLeadReturnTo(query.returnTo)}
    />
  );
}
