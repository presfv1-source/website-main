import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";
import { getSession } from "@/lib/auth";
import { hasAtLeastRole } from "@/lib/roles";
import { loadTrustCenterReport } from "@/lib/trust-center/signals";
import { loadPilotReadinessReport } from "@/lib/pilot-readiness";
import { canRunSimulator } from "@/lib/simulator/test-lead-access";
import { TrustCenterClient } from "./TrustCenterClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function TrustCenterPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const role = session.effectiveRole ?? session.role;
  if (!hasAtLeastRole(role, "broker")) {
    redirect("/app/dashboard");
  }
  if (!session.brokerageId) {
    redirect("/app/settings");
  }

  const [brokerage, report] = await Promise.all([
    db.query.brokerages.findFirst({
      where: eq(brokerages.id, session.brokerageId),
      columns: { plan: true, sendTestTrafficToRealNumbers: true },
    }),
    loadTrustCenterReport(session.brokerageId),
  ]);
  const pilotReport = await loadPilotReadinessReport(session.brokerageId, report);

  return (
    <TrustCenterClient
      initialReport={report}
      initialPilotReport={pilotReport}
      canRunSimulator={canRunSimulator({ role }, brokerage)}
      canControlPilot={hasAtLeastRole(role, "broker")}
      initialSendTestTrafficToRealNumbers={brokerage?.sendTestTrafficToRealNumbers ?? false}
    />
  );
}
