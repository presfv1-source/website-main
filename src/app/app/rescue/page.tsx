import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { Skeleton } from "@/components/ui/skeleton";
import { RescuePageClient } from "./RescuePageClient";
import { getAgentsForBrokerage, resolveBrokerage } from "@/lib/db/queries";
import { requireAppRouteAccess } from "@/lib/guards";
import type { Agent } from "@/lib/types";

async function RescueContent() {
  const session = await getSession();
  const target = requireAppRouteAccess("/app/rescue", session);
  if (target) redirect(target);

  let agents: Agent[] = [];

  try {
    const brokerage = await resolveBrokerage(session!.userId);
    const dbAgents = await getAgentsForBrokerage(brokerage.id);
    agents = (dbAgents ?? []).map((a: any) => ({
      id: a.id,
      name: a.name ?? a.email,
      email: a.email,
      phone: a.phone ?? "",
      active: a.isActive,
    }));
  } catch (err) {
    console.error("[rescue] DB error:", err);
  }

  return <RescuePageClient agents={agents} />;
}

export default function RescuePage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-8">
          <Skeleton className="h-10 w-48" />
          <div className="grid grid-cols-3 gap-4">
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
          </div>
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      }
    >
      <RescueContent />
    </Suspense>
  );
}
