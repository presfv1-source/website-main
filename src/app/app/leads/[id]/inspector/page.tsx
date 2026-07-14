import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "@/lib/auth";
import { InspectorClient } from "./InspectorClient";
import { Loader2 } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function InspectorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const effectiveRole = session.effectiveRole ?? session.role;
  if (effectiveRole === "agent") redirect("/app/dashboard");

  const { id } = await params;

  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-screen">
          <Loader2 className="h-6 w-6 animate-spin text-[#ccc]" />
        </div>
      }
    >
      <InspectorClient leadId={id} role={effectiveRole ?? "broker"} />
    </Suspense>
  );
}
