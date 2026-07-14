import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "@/lib/auth";
import { Skeleton } from "@/components/ui/skeleton";
import { AuditPageContent } from "./AuditPageContent";

export const dynamic = "force-dynamic";

async function AuditGate() {
  const session = await getSession();
  if (!session || session.platformRole !== "super_admin") {
    redirect("/app/dashboard");
  }
  return <AuditPageContent />;
}

export default function AuditPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-8 max-w-6xl mx-auto">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      }
    >
      <AuditGate />
    </Suspense>
  );
}
