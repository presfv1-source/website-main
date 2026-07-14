import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession, getDemoEnabled } from "@/lib/auth";
import { Skeleton } from "@/components/ui/skeleton";
import { AnalyticsPageContent, type DateRange, type PerformanceData } from "./AnalyticsPageContent";
import { getPerformanceData, resolveBrokerage } from "@/lib/db/queries";
import { requireAppRouteAccess } from "@/lib/guards";

export const dynamic = "force-dynamic";

function dateRangeFromParam(range?: string): DateRange {
  if (range === "today" || range === "week" || range === "month") return range;
  return "month";
}

function getDateBounds(range: DateRange): { start: Date; end: Date } {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  let start: Date;

  switch (range) {
    case "today":
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      break;
    case "month":
      start = new Date(now.getFullYear(), now.getMonth(), 1);
      break;
    case "week":
    default: {
      const day = now.getDay();
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day);
      break;
    }
  }

  return { start, end };
}

async function AnalyticsData({ range }: { range: DateRange }) {
  const session = await getSession();
  const target = requireAppRouteAccess("/app/analytics", session);
  if (target) redirect(target);

  const demoEnabled = await getDemoEnabled(session);

  if (demoEnabled) {
    const demoData: PerformanceData = {
      totalLeads: 47,
      qualifiedLeads: 18,
      medianResponseSeconds: 12,
      avgTimeToQualificationMinutes: 14,
      leadReplyRate: 72,
      autoAssignedPct: 89,
      aiQualificationRate: 51,
      aiInfluencedPipeline: 6,
      funnel: { new: 8, aiContacted: 35, replied: 29, qualified: 18, assigned: 14, handedOff: 10, appointment: 7, closed: 3, dead: 4 },
      byDay: [
        { date: "2025-02-24", count: 5 },
        { date: "2025-02-25", count: 8 },
        { date: "2025-02-26", count: 7 },
        { date: "2025-02-27", count: 11 },
        { date: "2025-02-28", count: 6 },
        { date: "2025-03-01", count: 10 },
      ],
      bySource: [
        { source: "Zillow", count: 19, qualified: 10, qualificationRate: 53 },
        { source: "Realtor.com", count: 12, qualified: 5, qualificationRate: 42 },
        { source: "Website", count: 9, qualified: 2, qualificationRate: 22 },
        { source: "Referral", count: 7, qualified: 1, qualificationRate: 14 },
      ],
      agentStats: [
        { agentId: "d1", agentName: "Sarah Chen", assignedLeads: 14, qualifiedLeads: 6, closedLeads: 2, staleLeads: 0, avgResponseSeconds: 180 },
        { agentId: "d2", agentName: "Marcus Rivera", assignedLeads: 11, qualifiedLeads: 5, closedLeads: 1, staleLeads: 1, avgResponseSeconds: 420 },
        { agentId: "d3", agentName: "James Wu", assignedLeads: 8, qualifiedLeads: 3, closedLeads: 0, staleLeads: 0, avgResponseSeconds: 300 },
      ],
    };

    return <AnalyticsPageContent data={demoData} dateRange={range} demoEnabled />;
  }

  const brokerage = await resolveBrokerage(session!.userId);
  const { start, end } = getDateBounds(range);

  let data: PerformanceData;
  try {
    data = await getPerformanceData(brokerage.id, start, end);
  } catch (err) {
    console.error("[analytics] getPerformanceData failed:", err instanceof Error ? err.message : err);
    data = {
      totalLeads: 0, qualifiedLeads: 0, medianResponseSeconds: 0,
      leadReplyRate: 0, autoAssignedPct: 0, aiQualificationRate: 0, aiInfluencedPipeline: 0,
      funnel: { new: 0, aiContacted: 0, replied: 0, qualified: 0, assigned: 0, handedOff: 0, appointment: 0, closed: 0, dead: 0 },
      byDay: [], bySource: [], agentStats: [],
    };
  }

  return <AnalyticsPageContent data={data} dateRange={range} />;
}

export default async function AnalyticsPage(props: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const searchParams = props.searchParams ? await props.searchParams : {};
  const range = dateRangeFromParam(searchParams?.range as string | undefined);

  return (
    <Suspense
      fallback={
        <div className="space-y-8">
          <Skeleton className="h-10 w-48" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-24 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-72 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      }
    >
      <AnalyticsData range={range} />
    </Suspense>
  );
}
