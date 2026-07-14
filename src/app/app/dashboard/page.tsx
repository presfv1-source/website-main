import { Suspense } from "react";
import { getSession, getDemoEnabled } from "@/lib/auth";
import { Skeleton } from "@/components/ui/skeleton";
import { DashboardClientContent } from "./DashboardClientContent";
import { isBrokerOrAbove } from "@/lib/roles";

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

async function DashboardContent() {
  const session = await getSession();
  const demoEnabled = await getDemoEnabled(session);
  const role = session?.effectiveRole ?? session?.role ?? "agent";
  const effectiveOwner = isBrokerOrAbove(role);
  const firstName = session?.name?.split(" ")[0] ?? "there";
  const devPreviewMode = session?.userId === "dev-bypass-user";

  return (
    <DashboardClientContent
      isOwner={effectiveOwner}
      role={role}
      firstName={firstName}
      greeting={getGreeting()}
      demoEnabled={!!demoEnabled}
      devPreviewMode={devPreviewMode}
    />
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-10 w-48" />
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
            {[...Array(4)].map((_, i) => (
              <Skeleton key={i} className="h-24 rounded-2xl" />
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-[320px] rounded-2xl" />
            <Skeleton className="h-[320px] rounded-2xl" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-20 rounded-2xl" />
            <Skeleton className="h-20 rounded-2xl" />
          </div>
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
